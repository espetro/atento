package fyi.illo.stash

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

object Hub {
    const val PREFS = "settings"
    const val KEY_HUB = "hub"
    const val KEY_TOKEN = "token"
    const val SEND_NOW = "stash-send-now"
    const val SEND_PERIODIC = "stash-send-periodic"

    fun hubUrl(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_HUB, "")
            .orEmpty()
            .trim()
            .trimEnd('/')
            .removeSuffix("/v1/queue")

    fun token(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_TOKEN, "")
            .orEmpty()
            .trim()

    fun configured(context: Context): Boolean =
        hubUrl(context).isNotEmpty() && token(context).isNotEmpty()

    /** Runs a send as soon as there is a network, and keeps a slow drip going for when the hub wakes up. */
    fun schedule(context: Context) {
        val wm = WorkManager.getInstance(context)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        wm.enqueueUniqueWork(
            SEND_NOW,
            ExistingWorkPolicy.APPEND_OR_REPLACE,
            OneTimeWorkRequestBuilder<SendWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .build(),
        )
        wm.enqueueUniquePeriodicWork(
            SEND_PERIODIC,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SendWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build(),
        )
    }
}

/** POSTs the whole outbox to /v1/queue and drops only the ids the hub confirms. */
class SendWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val hub = Hub.hubUrl(applicationContext)
        val token = Hub.token(applicationContext)
        if (hub.isEmpty() || token.isEmpty()) return Result.success()

        val store = QueueStore(applicationContext)
        val pending = store.all()
        if (pending.isEmpty()) return Result.success()

        val body = pending.joinToString("\n") { it.toJson().toString() }
        val code = try {
            post("$hub/v1/queue", body, token)
        } catch (e: IOException) {
            return Result.retry()
        }
        if (code >= 500) return Result.retry()
        if (code !in 200..299) return Result.success() // 401/400: keep the queue, try again later

        val response = lastBody ?: return Result.success()
        val saved = runCatching {
            val o = JSONObject(response)
            val arr = o.optJSONArray("saved") ?: return@runCatching emptySet()
            (0 until arr.length()).map { arr.getString(it) }.toSet()
        }.getOrDefault(emptySet())
        store.settle(saved)
        return Result.success()
    }

    private var lastBody: String? = null

    private fun post(url: String, body: String, token: String): Int {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 10_000
            conn.readTimeout = 20_000
            conn.doOutput = true
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Content-Type", "text/plain; charset=utf-8")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            lastBody = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.use { it.readText() }
            return code
        } finally {
            conn.disconnect()
        }
    }
}
