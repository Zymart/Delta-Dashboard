package com.relife.mobile

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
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
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

class MainActivity : AppCompatActivity() {

    companion object {
        private const val HOME_URL = "https://relife-app-seven.vercel.app/products"
        private const val APP_HOST = "relife-app-seven.vercel.app"
    }

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var splashOverlay: LinearLayout
    private lateinit var offlineOverlay: LinearLayout
    private lateinit var offlineDetail: TextView

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var lastBackPressMs = 0L
    private var initialLoadDone = false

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
        swipeRefresh.setOnRefreshListener {
            webView.reload()
        }
        // Only enable pull-to-refresh when scrolled to the very top of the page
        swipeRefresh.setOnChildScrollUpCallback { _, _ -> webView.scrollY > 0 }

        configureWebView()
        setupBackNavigation()

        val launchUrl = extractDeepLink(intent) ?: HOME_URL
        webView.loadUrl(launchUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLink = extractDeepLink(intent)
        if (deepLink != null) {
            offlineOverlay.visibility = View.GONE
            webView.loadUrl(deepLink)
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    private fun extractDeepLink(intent: Intent?): String? {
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
            userAgentString = "$userAgentString ReLifeMobileApp/1.0"
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url ?: return false
                val host = (uri.host ?: "").lowercase()
                val path = (uri.path ?: "").lowercase()

                // Keep ReLife app pages and Discord OAuth flow inside the app
                if (host == APP_HOST) return false
                if (
                    (host == "discord.com" || host == "ptb.discord.com" || host == "canary.discord.com") &&
                    (path.startsWith("/oauth2") || path.startsWith("/login") || path.startsWith("/api/oauth2"))
                ) {
                    return false
                }

                // Open external sites (Discord server invites, APK links, Delta key links, etc.) outside
                openExternal(uri)
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                swipeRefresh.isRefreshing = false
                CookieManager.getInstance().flush()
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
