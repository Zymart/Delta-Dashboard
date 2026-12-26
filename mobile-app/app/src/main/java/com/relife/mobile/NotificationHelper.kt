package com.relife.mobile

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object NotificationHelper {
    private const val PREFS = "relife_mobile_prefs"
    private const val KEY_COOKIE = "session_cookie"
    private const val KEY_SEEN = "seen_event_keys"
    private const val KEY_SEEDED = "seeded_initial_events"
    private const val BASE_URL = "https://relife-app-seven.vercel.app"

    const val CHANNEL_ALERTS = "relife_alerts"
    const val CHANNEL_CHATS = "relife_chats"
    const val EXTRA_TARGET_URL = "target_url"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ALERTS,
                "ReLife Alerts & Orders",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Delta key alerts, login codes, approved orders, and tandem invites."
                enableVibration(true)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(
                CHANNEL_CHATS,
                "Midman & Deal Chats",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "New transaction messages, midman claims, and vouch reminders."
                enableVibration(true)
            },
        )
    }

    fun saveSessionCookie(context: Context, cookie: String?) {
        if (cookie.isNullOrBlank() || !cookie.contains("delta_session=")) return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_COOKIE, cookie)
            .apply()
    }

    fun clearSessionCookie(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_COOKIE)
            .remove(KEY_SEEDED)
            .remove(KEY_SEEN)
            .apply()
    }

    fun syncAndNotify(context: Context) {
        ensureChannels(context)
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val cookie = prefs.getString(KEY_COOKIE, null)
        if (cookie.isNullOrBlank() || !cookie.contains("delta_session=")) return

        val meJson = fetchJson("$BASE_URL/api/me", cookie) ?: return
        if (!meJson.optBoolean("authenticated", false)) {
            clearSessionCookie(context)
            return
        }

        val dealsJson = fetchJson("$BASE_URL/api/deals", cookie)
        val seen = prefs.getStringSet(KEY_SEEN, emptySet())?.toMutableSet() ?: mutableSetOf()
        val alreadySeeded = prefs.getBoolean(KEY_SEEDED, false)
        val freshEvents = mutableListOf<PushEvent>()

        // 1. Account notifications (/api/me)
        val notifications = meJson.optJSONArray("notifications") ?: JSONArray()
        for (i in 0 until notifications.length()) {
            val item = notifications.optJSONObject(i) ?: continue
            if (item.optBoolean("resolved", false)) continue
            val id = item.optString("id")
            if (id.isBlank()) continue
            val type = item.optString("type")
            val eventKey = "notif:$id"
            if (!seen.add(eventKey)) continue

            val title = item.optString("title").ifBlank {
                when (type) {
                    "delta_key_needed" -> "Cloud Phone Needs Delta Key"
                    "app_login_code" -> "ReLife App Login Code"
                    "tandem_invite" -> "Tandem Store Invitation"
                    "order_approved" -> "Order Approved"
                    "order_rejected" -> "Order Update"
                    else -> "ReLife Notification"
                }
            }
            val body = item.optString("message").ifBlank { "Tap to view details in ReLife." }
            val targetPath = when (type) {
                "order_approved", "order_rejected" -> "/orders"
                else -> "/notifications"
            }
            freshEvents.add(PushEvent(eventKey, CHANNEL_ALERTS, title, body, BASE_URL + targetPath))
        }

        // 2. Active transactions & Midman chats (/api/deals)
        val deals = dealsJson?.optJSONArray("deals") ?: JSONArray()
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            val dealId = d.optString("id")
            if (dealId.isBlank()) continue
            val status = d.optString("status")
            val updatedAt = d.optString("updatedAt")
            val itemName = d.optString("name", "Transaction")
            val role = d.optString("role")
            val actions = d.optJSONArray("actions") ?: JSONArray()
            val canVouch = (0 until actions.length()).any { actions.optString(it) == "vouch" }
            val canClose = (0 until actions.length()).any { actions.optString(it) == "close" }

            if (status == "closed" || status == "cancelled") continue

            val eventKey = "deal:$dealId:$status:$updatedAt"
            if (!seen.add(eventKey)) continue

            val (title, body) = when {
                status == "waiting" && (role == "staff" || role == "owner") ->
                    "Midman Needed" to "New deal waiting for a midman: $itemName"
                status == "completed" && canVouch ->
                    "Ready to Vouch" to "$itemName is complete — tap to leave your vouch."
                status == "vouched" && canClose ->
                    "Vouches Submitted" to "Both parties vouched for $itemName — tap to close."
                status == "active" ->
                    "Chat · $itemName" to "New message or update in $itemName — tap to open chat."
                else ->
                    "Transaction Update" to "$itemName ($status)"
            }
            freshEvents.add(
                PushEvent(
                    key = eventKey,
                    channel = CHANNEL_CHATS,
                    title = title,
                    body = body,
                    url = "$BASE_URL/transactions?id=$dealId",
                ),
            )
        }

        // Keep seen set bounded so SharedPreferences never bloats
        val trimmedSeen = if (seen.size > 180) seen.toList().takeLast(150).toSet() else seen
        prefs.edit()
            .putStringSet(KEY_SEEN, trimmedSeen)
            .putBoolean(KEY_SEEDED, true)
            .apply()

        // On first run, seed existing alerts silently so we don't spam old history
        if (!alreadySeeded || freshEvents.isEmpty()) return

        if (Build.VERSION.SDK_INT >= 33) {
            val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val nm = NotificationManagerCompat.from(context)
        for (ev in freshEvents.take(4)) {
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(EXTRA_TARGET_URL, ev.url)
            }
            val pending = PendingIntent.getActivity(
                context,
                ev.key.hashCode(),
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = NotificationCompat.Builder(context, ev.channel)
                .setSmallIcon(R.drawable.relife_splash_logo)
                .setContentTitle(ev.title)
                .setContentText(ev.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(ev.body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pending)
                .build()
            try {
                nm.notify(ev.key.hashCode(), notification)
            } catch (_: SecurityException) {
                // Permission revoked between check and notify
            }
        }
    }

    private fun fetchJson(urlStr: String, cookie: String): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Cookie", cookie)
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "ReLifeMobileApp/1.1")
            }
            if (conn.responseCode != 200) return null
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            JSONObject(text)
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private data class PushEvent(
        val key: String,
        val channel: String,
        val title: String,
        val body: String,
        val url: String,
    )
}
