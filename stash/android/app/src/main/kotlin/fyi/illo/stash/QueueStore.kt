package fyi.illo.stash

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import kotlin.random.Random

/** One queued save. Mirrors what the iPhone Shortcut sends to /v1/queue. */
data class QueuedSave(
    val url: String,
    val savedAt: String,
    val suffix: String,
    var tries: Int = 0,
) {
    /** The 16-digit id the hub computes: epoch millis of savedAt plus the suffix. */
    val id: String
        get() = "${Instant.parse(savedAt).toEpochMilli()}$suffix"

    fun toJson(): JSONObject = JSONObject()
        .put("url", url)
        .put("savedAt", savedAt)
        .put("suffix", suffix)
}

/**
 * The phone's outbox, one JSON object per line in filesDir/queue.json.
 * A line leaves only when the hub lists its id in "saved".
 */
class QueueStore(context: Context) {
    private val file = File(context.filesDir, "queue.json")

    @Synchronized
    fun all(): List<QueuedSave> {
        if (!file.exists()) return emptyList()
        val array = JSONArray(file.readText())
        return (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            QueuedSave(
                url = o.getString("url"),
                savedAt = o.getString("savedAt"),
                suffix = o.getString("suffix"),
                tries = o.optInt("tries"),
            )
        }
    }

    /** Adds links not already waiting. Returns how many were added. */
    @Synchronized
    fun add(urls: List<String>): Int {
        val pending = all().map { it.url }.toMutableSet()
        val fresh = urls.filter { it !in pending }
        if (fresh.isEmpty()) return 0
        val array = JSONArray()
        all().forEach { array.put(it.toJson().put("tries", it.tries)) }
        val now = Instant.now()
        fresh.forEach { url ->
            array.put(
                JSONObject()
                    .put("url", url)
                    .put("savedAt", now.toString())
                    .put("suffix", "%03d".format(Random.nextInt(1000)))
                    .put("tries", 0),
            )
        }
        file.writeText(array.toString())
        return fresh.size
    }

    /** Drops the lines the hub confirmed, bumps tries on the rest. */
    @Synchronized
    fun settle(savedIds: Set<String>) {
        val kept = JSONArray()
        all().forEach { save ->
            if (save.id in savedIds) return@forEach
            kept.put(save.toJson().put("tries", save.tries + 1))
        }
        file.writeText(kept.toString())
    }

    @Synchronized
    fun count(): Int = all().size
}
