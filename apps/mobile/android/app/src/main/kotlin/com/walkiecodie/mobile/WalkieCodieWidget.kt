package com.walkiecodie.mobile

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.app.PendingIntent
import es.antonborri.home_widget.HomeWidgetPlugin

class WalkieCodieWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        fun updateAppWidget(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int) {
            val widgetData = HomeWidgetPlugin.getData(context)
            val views = RemoteViews(context.packageName, R.layout.walkie_codie_widget)

            val queued = widgetData.getInt("queued_count", 0)
            val running = widgetData.getInt("running_count", 0)
            val done = widgetData.getInt("done_count", 0)
            val dominantState = widgetData.getString("dominant_state", "idle") ?: "idle"

            // Set counts
            views.setTextViewText(R.id.widget_queued_count, "$queued queued")
            views.setTextViewText(R.id.widget_running_count, "$running running")
            views.setTextViewText(R.id.widget_done_count, "$done done")

            // Set status text and bot image
            val (statusText, botDrawable) = when {
                running > 0 -> Pair("Agent working...", R.drawable.codie_working)
                queued > 0 -> Pair("Tasks queued", R.drawable.codie_idle)
                dominantState == "awaiting_review" -> Pair("Awaiting review", R.drawable.codie_review)
                dominantState == "completed" -> Pair("All done!", R.drawable.codie_done)
                dominantState == "failed" -> Pair("Task failed", R.drawable.codie_failed)
                dominantState == "stopped" -> Pair("Agent stopped", R.drawable.codie_failed)
                else -> Pair("No active tasks", R.drawable.codie_idle)
            }

            views.setTextViewText(R.id.widget_status_text, statusText)
            views.setImageViewResource(R.id.widget_bot_image, botDrawable)

            // Tap to open app
            val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (intent != null) {
                val pendingIntent = PendingIntent.getActivity(
                    context, 0, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_bot_image, pendingIntent)
                views.setOnClickPendingIntent(R.id.widget_status_text, pendingIntent)
            }

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
