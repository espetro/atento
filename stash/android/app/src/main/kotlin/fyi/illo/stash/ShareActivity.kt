package fyi.illo.stash

import android.app.Activity
import android.os.Bundle
import android.widget.Toast

/** Invisible share target: takes the link, queues it on disk, kicks the sender, gets out of the way. */
class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val text = intent.getStringExtra(android.content.Intent.EXTRA_TEXT)
            ?: intent.getStringExtra(android.content.Intent.EXTRA_SUBJECT)
        val urls = Links.extract(text)
        if (urls.isEmpty()) {
            Toast.makeText(this, "Stash: no link in what was shared", Toast.LENGTH_SHORT).show()
        } else {
            QueueStore(this).add(urls)
            Hub.schedule(this)
            Toast.makeText(
                this,
                if (urls.size == 1) "Stash: saved on phone" else "Stash: ${urls.size} links saved on phone",
                Toast.LENGTH_SHORT,
            ).show()
        }
        finish()
    }
}
