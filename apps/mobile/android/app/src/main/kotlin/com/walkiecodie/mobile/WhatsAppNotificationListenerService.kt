package com.walkiecodie.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import io.flutter.plugin.common.EventChannel
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Collections
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class WhatsAppNotificationListenerService : NotificationListenerService() {

    private data class ReplyActionHandle(
        val pendingIntent: PendingIntent,
        val remoteInputs: Array<RemoteInput>,
        val sender: String,
        val externalId: String,
        val postTime: Long
    )

    companion object {
        private const val PREFS_NAME = "walkiecodie_whatsapp_queue"
        private const val KEY_QUEUE = "pending_notifications"
        private const val PREFS_BRIDGE = "walkiecodie_native_bridge"
        private const val KEY_BASE_URL = "base_url"
        private const val KEY_AUTH_TOKEN = "auth_token"
        private const val KEY_AUTO_REPLY = "auto_reply_enabled"
        private const val CHANNEL_ID = "walkiecodie_codie_alerts"
        private const val MAX_QUEUED = 50
        private val SUPPORTED_PACKAGES = setOf("com.whatsapp", "com.whatsapp.w4b")

        @Volatile
        private var liveEventSink: EventChannel.EventSink? = null
        private val mainHandler = Handler(Looper.getMainLooper())
        private val replyHandlesById = ConcurrentHashMap<String, ReplyActionHandle>()
        private val replyHandlesBySender = ConcurrentHashMap<String, ReplyActionHandle>()
        private val backgroundExecutor = Executors.newSingleThreadExecutor()
        private val seenNotificationIds =
            Collections.synchronizedSet(linkedSetOf<String>())

        fun setEventSink(sink: EventChannel.EventSink?) {
            liveEventSink = sink
        }

        fun saveBridgeConfig(
            context: Context,
            baseUrl: String?,
            authToken: String?,
            autoReplyEnabled: Boolean?
        ) {
            val prefs = context.getSharedPreferences(PREFS_BRIDGE, Context.MODE_PRIVATE)
            val editor = prefs.edit()
            if (baseUrl != null) {
                editor.putString(KEY_BASE_URL, baseUrl.trim().trimEnd('/'))
            }
            if (authToken != null) {
                if (authToken.isBlank()) {
                    editor.remove(KEY_AUTH_TOKEN)
                } else {
                    editor.putString(KEY_AUTH_TOKEN, authToken.trim())
                }
            }
            if (autoReplyEnabled != null) {
                editor.putBoolean(KEY_AUTO_REPLY, autoReplyEnabled)
            }
            editor.apply()
        }

        fun isPermissionGranted(context: Context): Boolean {
            val flat = Settings.Secure.getString(
                context.contentResolver,
                "enabled_notification_listeners"
            ) ?: return false
            val component = ComponentName(context, WhatsAppNotificationListenerService::class.java)
            return flat.split(":").any {
                it.equals(component.flattenToString(), ignoreCase = true) ||
                    it.equals(component.flattenToShortString(), ignoreCase = true)
            }
        }

        fun canDirectReply(externalId: String?, sender: String?): Boolean {
            if (!externalId.isNullOrBlank() && replyHandlesById.containsKey(externalId)) {
                return true
            }
            val normSender = sender?.trim()?.lowercase(Locale.US).orEmpty()
            return normSender.isNotEmpty() && replyHandlesBySender.containsKey(normSender)
        }

        fun sendDirectReply(
            context: Context,
            externalId: String?,
            sender: String?,
            replyText: String
        ): Map<String, Any?> {
            val trimmedReply = replyText.trim()
            if (trimmedReply.isEmpty()) {
                return mapOf("sent" to false, "reason" to "EMPTY_REPLY")
            }

            val normSender = sender?.trim()?.lowercase(Locale.US).orEmpty()
            val handle = (!externalId.isNullOrBlank()).let { hasId ->
                if (hasId) replyHandlesById[externalId] else null
            } ?: if (normSender.isNotEmpty()) replyHandlesBySender[normSender] else null

            if (handle == null) {
                return mapOf("sent" to false, "reason" to "NO_ACTIVE_NOTIFICATION")
            }

            return try {
                val fillInIntent = Intent()
                val bundle = Bundle()
                for (remoteInput in handle.remoteInputs) {
                    bundle.putCharSequence(remoteInput.resultKey, trimmedReply)
                }
                RemoteInput.addResultsToIntent(handle.remoteInputs, fillInIntent, bundle)
                handle.pendingIntent.send(context, 0, fillInIntent)
                mapOf("sent" to true)
            } catch (err: Exception) {
                replyHandlesById.remove(handle.externalId)
                replyHandlesBySender.remove(handle.sender.trim().lowercase(Locale.US))
                mapOf(
                    "sent" to false,
                    "reason" to "SEND_FAILED",
                    "error" to (err.message ?: "Failed to fire RemoteInput reply")
                )
            }
        }

        @Synchronized
        fun enqueuePayload(context: Context, payload: Map<String, Any?>) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val existingRaw = prefs.getString(KEY_QUEUE, "[]") ?: "[]"
            val arr = try {
                JSONArray(existingRaw)
            } catch (_: Exception) {
                JSONArray()
            }

            val obj = JSONObject()
            for ((k, v) in payload) {
                if (v != null) obj.put(k, v)
            }
            arr.put(obj)

            val trimmed = JSONArray()
            val start = (arr.length() - MAX_QUEUED).coerceAtLeast(0)
            for (i in start until arr.length()) {
                trimmed.put(arr.getJSONObject(i))
            }
            prefs.edit().putString(KEY_QUEUE, trimmed.toString()).apply()
        }

        @Synchronized
        fun drainPendingPayloads(context: Context): List<Map<String, Any?>> {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_QUEUE, "[]") ?: "[]"
            prefs.edit().remove(KEY_QUEUE).apply()

            val arr = try {
                JSONArray(raw)
            } catch (_: Exception) {
                return emptyList()
            }

            val result = mutableListOf<Map<String, Any?>>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val map = mutableMapOf<String, Any?>()
                val keys = obj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    map[key] = obj.opt(key)
                }
                result.add(map)
            }
            return result
        }
    }

    private fun showStatusNotification(title: String, body: String, notificationId: Int) {
        try {
            val manager =
                getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Codie Assistant Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
                )
                manager.createNotificationChannel(channel)
            }

            val launchIntent = Intent(applicationContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            val contentIntent = PendingIntent.getActivity(
                applicationContext,
                notificationId,
                launchIntent,
                pendingFlags
            )

            val notif = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(contentIntent)
                .build()

            manager.notify(notificationId, notif)
        } catch (_: Exception) {
            // Safe no-op if notification permission was revoked
        }
    }

    private fun postJson(urlStr: String, authToken: String, body: JSONObject): JSONObject? {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 25_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $authToken")
        }
        return try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(body.toString())
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            if (stream == null) return null
            val text = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            if (code in 200..299 && text.isNotBlank()) JSONObject(text) else null
        } catch (_: Exception) {
            null
        } finally {
            conn.disconnect()
        }
    }

    private fun emitToFlutter(payload: Map<String, Any?>) {
        val sink = liveEventSink ?: return
        mainHandler.post {
            try {
                sink.success(payload)
            } catch (_: Exception) {
                // Ignore if engine detached
            }
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!SUPPORTED_PACKAGES.contains(sbn.packageName)) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if ((notification.flags and Notification.FLAG_ONGOING_EVENT) != 0) return

        val extras = notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val conversationTitle =
            extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
        val plainText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim()
        val messageText = (if (!bigText.isNullOrEmpty()) bigText else plainText).orEmpty()

        if (sender.isEmpty() || messageText.isEmpty() || sender.equals("You", ignoreCase = true)) {
            return
        }

        val dedupeKey = "${sbn.packageName}|${sbn.key}|${sbn.postTime}|${messageText.hashCode()}"
        synchronized(seenNotificationIds) {
            if (!seenNotificationIds.add(dedupeKey)) return
            if (seenNotificationIds.size > 100) {
                val it = seenNotificationIds.iterator()
                if (it.hasNext()) {
                    it.next()
                    it.remove()
                }
            }
        }

        val externalId = "wa-${sbn.key}-${sbn.postTime}"

        val replyAction = notification.actions?.firstOrNull { action ->
            action.actionIntent != null &&
                action.remoteInputs != null &&
                action.remoteInputs.isNotEmpty()
        }
        if (replyAction != null) {
            val handle = ReplyActionHandle(
                pendingIntent = replyAction.actionIntent,
                remoteInputs = replyAction.remoteInputs,
                sender = sender,
                externalId = externalId,
                postTime = sbn.postTime
            )
            replyHandlesById[externalId] = handle
            replyHandlesBySender[sender.lowercase(Locale.US)] = handle
            val convKey = conversationTitle?.trim()?.lowercase(Locale.US)
            if (!convKey.isNullOrEmpty()) {
                replyHandlesBySender[convKey] = handle
            }
        }

        val isoFormatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        isoFormatter.timeZone = TimeZone.getTimeZone("UTC")
        val receivedIso = isoFormatter.format(Date(sbn.postTime))

        val payload = hashMapOf<String, Any?>(
            "packageName" to sbn.packageName,
            "externalId" to externalId,
            "sender" to sender,
            "conversationTitle" to (conversationTitle?.takeIf { it.isNotEmpty() } ?: sender),
            "messageText" to messageText,
            "receivedAt" to receivedIso,
            "canDirectReply" to (replyAction != null)
        )

        val bridgePrefs = getSharedPreferences(PREFS_BRIDGE, Context.MODE_PRIVATE)
        val baseUrl = bridgePrefs.getString(KEY_BASE_URL, "")?.trim().orEmpty()
        val authToken = bridgePrefs.getString(KEY_AUTH_TOKEN, "")?.trim().orEmpty()
        val autoReplyEnabled = bridgePrefs.getBoolean(KEY_AUTO_REPLY, false)

        if (autoReplyEnabled && baseUrl.isNotEmpty() && authToken.isNotEmpty()) {
            backgroundExecutor.execute {
                val reqJson = JSONObject().apply {
                    put("packageName", sbn.packageName)
                    put("externalId", externalId)
                    put("sender", sender)
                    put("conversationTitle", conversationTitle?.takeIf { it.isNotEmpty() } ?: sender)
                    put("messageText", messageText)
                    put("receivedAt", receivedIso)
                }

                val resJson = postJson("$baseUrl/inbox/ingest/notification", authToken, reqJson)
                if (resJson == null) {
                    enqueuePayload(applicationContext, payload)
                    emitToFlutter(payload)
                    return@execute
                }

                val itemId = resJson.optString("id", "")
                val decision = resJson.optString("decision", "manual_only")
                val draftReply = resJson.optString("draftReply", "").trim()
                val question = resJson.optString("questionForUser", "").trim()

                if (decision == "auto_reply" && draftReply.isNotEmpty() && replyAction != null) {
                    val sendResult = sendDirectReply(applicationContext, externalId, sender, draftReply)
                    if (sendResult["sent"] == true && itemId.isNotEmpty()) {
                        postJson(
                            "$baseUrl/inbox/$itemId/mark-sent",
                            authToken,
                            JSONObject().apply {
                                put("confirmed", true)
                                put("draftReply", draftReply)
                            }
                        )
                        showStatusNotification(
                            "Codie auto-replied to $sender",
                            draftReply,
                            (externalId.hashCode() and 0x7fffffff)
                        )
                    } else if (itemId.isNotEmpty()) {
                        showStatusNotification(
                            "Codie drafted reply for $sender",
                            "Open WalkieCodie Inbox to approve and send.",
                            (externalId.hashCode() and 0x7fffffff)
                        )
                    }
                } else if (decision == "ask_user") {
                    val alertText = if (question.isNotEmpty()) question else "Tap to review & reply."
                    showStatusNotification(
                        "Codie needs your input: $sender",
                        alertText,
                        (externalId.hashCode() and 0x7fffffff)
                    )
                }

                val notifyPayload = HashMap(payload)
                notifyPayload["alreadyIngested"] = true
                emitToFlutter(notifyPayload)
            }
            return
        }

        enqueuePayload(applicationContext, payload)
        emitToFlutter(payload)
    }
}
