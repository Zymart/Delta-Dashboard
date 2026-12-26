package com.relife.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    companion object {
        private const val BASE_URL = "https://relife-app-seven.vercel.app"
        private const val HOME_URL = "$BASE_URL/products"
        private const val APP_HOST = "relife-app-seven.vercel.app"
        private const val LATEST_RELEASE_API = "https://api.github.com/repos/Zymart/Delta-Dashboard/releases/latest"
        private const val CURRENT_VERSION = "1.2.0"
        private const val PREFS_UPDATE = "relife_update_prefs"
        private const val WORK_NAME = "relife_notification_sync"
    }

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var splashOverlay: LinearLayout
    private lateinit var offlineOverlay: LinearLayout
    private lateinit var offlineDetail: TextView

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var lastBackPressMs = 0L
    private var initialLoadDone = false

    private val notifPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* user choice handled */ }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return@registerForActivityResult

            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                callback.onReceiveValue(null)
                return@registerForActivityResult
            }

            val data = result.data!!
            val uris = mutableListOf<Uri>()
            val clipData = data.clipData
            if (clipData != null && clipData.itemCount > 0) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i).uri?.let { uris.add(it) }
                }
            } else {
                data.data?.let { uris.add(it) }
            }
            callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = Color.parseColor("#101115")
        window.navigationBarColor = Color.parseColor("#101115")

        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        splashOverlay = findViewById(R.id.splashOverlay)
        offlineOverlay = findViewById(R.id.offlineOverlay)
        offlineDetail = findViewById(R.id.offlineDetail)

        findViewById<Button>(R.id.retryButton).setOnClickListener {
            offlineOverlay.visibility = View.GONE
            swipeRefresh.isRefreshing = true
            webView.reload()
        }

        swipeRefresh.setColorSchemeColors(Color.parseColor("#FF545C"))
        swipeRefresh.setProgressBackgroundColorSchemeColor(Color.parseColor("#1A1C24"))
        swipeRefresh.setOnRefreshListener { webView.reload() }
        swipeRefresh.setOnChildScrollUpCallback { _, _ -> webView.scrollY > 0 }

        NotificationHelper.ensureChannels(this)
        requestNotificationPermissionIfNeeded()
        scheduleBackgroundNotifications()

        configureWebView()
        setupBackNavigation()

        val launchUrl = extractTargetUrl(intent) ?: HOME_URL
        webView.loadUrl(launchUrl)
        checkForAppUpdate()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = extractTargetUrl(intent)
        if (target != null) {
            offlineOverlay.visibility = View.GONE
            webView.loadUrl(target)
        }
    }

    override fun onPause() {
        super.onPause()
        syncSessionCookie()
    }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < 33) return
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (!granted) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun scheduleBackgroundNotifications() {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<ReLifeNotificationWorker>(45, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(applicationContext).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request,
        )
    }

    private fun syncSessionCookie() {
        val cm = CookieManager.getInstance()
        cm.flush()
        val cookie = cm.getCookie(BASE_URL)
        if (!cookie.isNullOrBlank() && cookie.contains("delta_session=")) {
            NotificationHelper.saveSessionCookie(applicationContext, cookie)
            ioExecutor.execute { NotificationHelper.syncAndNotify(applicationContext) }
        }
    }

    private fun extractTargetUrl(intent: Intent?): String? {
        val fromNotif = intent?.getStringExtra(NotificationHelper.EXTRA_TARGET_URL)
        if (!fromNotif.isNullOrBlank() && fromNotif.startsWith(BASE_URL)) return fromNotif
        val uri = intent?.data ?: return null
        return if (uri.scheme == "https" && uri.host == APP_HOST) uri.toString() else null
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookies = CookieManager.getInstance()
        cookies.setAcceptCookie(true)
        cookies.setAcceptThirdPartyCookies(webView, true)

        webView.setBackgroundColor(Color.parseColor("#101115"))
        webView.overScrollMode = View.OVER_SCROLL_NEVER

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            userAgentString = "$userAgentString ReLifeMobileApp/$CURRENT_VERSION"
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url ?: return false
                val host = (uri.host ?: "").lowercase()
                val path = (uri.path ?: "").lowercase()

                if (host == APP_HOST) return false
                if (
                    (host == "discord.com" || host == "ptb.discord.com" || host == "canary.discord.com") &&
                    (path.startsWith("/oauth2") || path.startsWith("/login") || path.startsWith("/api/oauth2"))
                ) {
                    return false
                }

                openExternal(uri)
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                swipeRefresh.isRefreshing = false
                syncSessionCookie()
                if (!initialLoadDone) {
                    initialLoadDone = true
                    splashOverlay.animate()
                        .alpha(0f)
                        .setDuration(220)
                        .withEndAction { splashOverlay.visibility = View.GONE }
                        .start()
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (!request.isForMainFrame) return
                swipeRefresh.isRefreshing = false
                splashOverlay.visibility = View.GONE
                offlineDetail.text = error.description?.toString()?.takeIf { it.isNotBlank() }
                    ?: "Check your internet connection and try again."
                offlineOverlay.visibility = View.VISIBLE
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val acceptTypes = fileChooserParams.acceptTypes
                    ?.filter { it.isNotBlank() }
                    ?.toTypedArray()
                    ?: emptyArray()

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = if (acceptTypes.size == 1) acceptTypes[0] else "*/*"
                    if (acceptTypes.size > 1) {
                        putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes)
                    }
                    if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }

                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Select file"))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    Toast.makeText(this@MainActivity, "Could not open file picker.", Toast.LENGTH_SHORT).show()
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?,
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@MainActivity)
                tempWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
                        val target = req.url ?: return true
                        if ((target.host ?: "").lowercase() == APP_HOST) {
                            webView.loadUrl(target.toString())
                        } else {
                            openExternal(target)
                        }
                        v.destroy()
                        return true
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.startsWith("http://") || url.startsWith("https://")) {
                try {
                    val request = DownloadManager.Request(Uri.parse(url)).apply {
                        setMimeType(mimeType)
                        addRequestHeader("User-Agent", userAgent)
                        val cookie = CookieManager.getInstance().getCookie(url)
                        if (!cookie.isNullOrBlank()) addRequestHeader("Cookie", cookie)
                        val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                        setTitle(fileName)
                        setDescription("Downloading from ReLife")
                        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                    }
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.enqueue(request)
                    Toast.makeText(this, "Downloading file…", Toast.LENGTH_SHORT).show()
                } catch (_: Exception) {
                    openExternal(Uri.parse(url))
                }
            } else {
                openExternal(Uri.parse(url))
            }
        }
    }

    private fun checkForAppUpdate() {
        val prefs = getSharedPreferences(PREFS_UPDATE, Context.MODE_PRIVATE)
        val lastCheck = prefs.getLong("last_check_ms", 0L)
        if (System.currentTimeMillis() - lastCheck < TimeUnit.HOURS.toMillis(1)) return
        prefs.edit().putLong("last_check_ms", System.currentTimeMillis()).apply()

        ioExecutor.execute {
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(LATEST_RELEASE_API).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 6000
                    readTimeout = 6000
                    setRequestProperty("User-Agent", "ReLifeMobileApp/$CURRENT_VERSION")
                }
                if (conn.responseCode != 200) return@execute
                val json = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                val tag = json.optString("tag_name")
                val remoteVersion = tag.removePrefix("mobile-v").removePrefix("v")
                if (!isNewerVersion(remoteVersion, CURRENT_VERSION)) return@execute

                var apkUrl = ""
                val assets = json.optJSONArray("assets")
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        if (asset.optString("name").endsWith(".apk")) {
                            apkUrl = asset.optString("browser_download_url")
                            break
                        }
                    }
                }
                if (apkUrl.isBlank()) return@execute

                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    AlertDialog.Builder(this)
                        .setTitle("ReLife Update Available (v$remoteVersion)")
                        .setMessage("A newer version of ReLife Mobile is ready to install.")
                        .setNegativeButton("Later", null)
                        .setPositiveButton("Download") { _, _ -> openExternal(Uri.parse(apkUrl)) }
                        .show()
                }
            } catch (_: Exception) {
                // Silent if offline or rate-limited
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun isNewerVersion(remote: String, local: String): Boolean {
        val r = remote.split(".").mapNotNull { it.toIntOrNull() }
        val l = local.split(".").mapNotNull { it.toIntOrNull() }
        if (r.isEmpty() || l.isEmpty()) return false
        for (i in 0 until maxOf(r.size, l.size)) {
            val rv = r.getOrElse(i) { 0 }
            val lv = l.getOrElse(i) { 0 }
            if (rv != lv) return rv > lv
        }
        return false
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app found to open link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (offlineOverlay.visibility == View.VISIBLE) {
                        offlineOverlay.visibility = View.GONE
                        if (webView.canGoBack()) webView.goBack() else webView.loadUrl(HOME_URL)
                        return
                    }
                    if (webView.canGoBack()) {
                        webView.goBack()
                        return
                    }
                    val now = System.currentTimeMillis()
                    if (now - lastBackPressMs < 2000L) {
                        finish()
                    } else {
                        lastBackPressMs = now
                        Toast.makeText(this@MainActivity, "Press back again to exit ReLife", Toast.LENGTH_SHORT).show()
                    }
                }
            },
        )
    }
}
