package com.walkiecodie.mobile

import android.content.Intent
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val METHOD_CHANNEL = "com.walkiecodie.mobile/whatsapp_listener"
        private const val EVENT_CHANNEL = "com.walkiecodie.mobile/whatsapp_events"
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            METHOD_CHANNEL
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "isPermissionGranted" -> {
                    result.success(
                        WhatsAppNotificationListenerService.isPermissionGranted(applicationContext)
                    )
                }
                "openNotificationAccessSettings" -> {
                    val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(intent)
                    result.success(true)
                }
                "drainPendingMessages" -> {
                    val drained =
                        WhatsAppNotificationListenerService.drainPendingPayloads(applicationContext)
                    result.success(drained)
                }
                "syncBridgeConfig" -> {
                    val baseUrl = call.argument<String>("baseUrl")
                    val authToken = call.argument<String>("authToken")
                    val autoReplyEnabled = call.argument<Boolean>("autoReplyEnabled")
                    WhatsAppNotificationListenerService.saveBridgeConfig(
                        applicationContext,
                        baseUrl,
                        authToken,
                        autoReplyEnabled
                    )
                    result.success(true)
                }
                "canDirectReply" -> {
                    val externalId = call.argument<String>("externalId")
                    val sender = call.argument<String>("sender")
                    result.success(
                        WhatsAppNotificationListenerService.canDirectReply(externalId, sender)
                    )
                }
                "sendDirectReply" -> {
                    val externalId = call.argument<String>("externalId")
                    val sender = call.argument<String>("sender")
                    val replyText = call.argument<String>("replyText") ?: ""
                    result.success(
                        WhatsAppNotificationListenerService.sendDirectReply(
                            applicationContext,
                            externalId,
                            sender,
                            replyText
                        )
                    )
                }
                else -> result.notImplemented()
            }
        }

        EventChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            EVENT_CHANNEL
        ).setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                WhatsAppNotificationListenerService.setEventSink(events)
            }

            override fun onCancel(arguments: Any?) {
                WhatsAppNotificationListenerService.setEventSink(null)
            }
        })
    }
}
