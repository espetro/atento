package fyi.illo.stash

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Space
import android.widget.TextView
import android.widget.Toast

/** Settings plus the outbox: hub address, token, what's still waiting to send. */
class MainActivity : Activity() {

    private lateinit var status: TextView
    private lateinit var queueBox: LinearLayout
    private lateinit var hubField: EditText
    private lateinit var tokenField: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val pad = dp(16)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
        }

        root.addView(TextView(this).apply {
            text = "Stash"
            textSize = 24f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        root.addView(spacer(12))

        hubField = EditText(this).apply {
            hint = "Hub address, e.g. https://mypc.tail1234.ts.net:8444"
            setText(Hub.hubUrl(this@MainActivity))
            inputType = android.text.InputType.TYPE_TEXT_VARIATION_URI
        }
        root.addView(hubField)
        root.addView(spacer(8))

        tokenField = EditText(this).apply {
            hint = "Access token"
            setText(Hub.token(this@MainActivity))
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        root.addView(tokenField)
        root.addView(spacer(8))

        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row.addView(Button(this).apply {
            text = "Save"
            setOnClickListener { saveSettings() }
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(spacer(8, horizontal = true))
        row.addView(Button(this).apply {
            text = "Send now"
            setOnClickListener {
                Hub.schedule(this@MainActivity)
                Toast.makeText(this@MainActivity, "Sending…", Toast.LENGTH_SHORT).show()
            }
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(row)
        root.addView(spacer(16))

        status = TextView(this).apply { textSize = 14f }
        root.addView(status)
        root.addView(spacer(8))

        root.addView(TextView(this).apply {
            text = "Waiting to send"
            textSize = 16f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        queueBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(queueBox)

        setContentView(ScrollView(this).apply { addView(root) })
        refresh()
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun saveSettings() {
        getSharedPreferences(Hub.PREFS, MODE_PRIVATE).edit()
            .putString(Hub.KEY_HUB, hubField.text.toString().trim())
            .putString(Hub.KEY_TOKEN, tokenField.text.toString().trim())
            .apply()
        Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show()
        Hub.schedule(this)
        refresh()
    }

    private fun refresh() {
        val pending = QueueStore(this).all()
        status.text = when {
            !Hub.configured(this) -> "Set your hub address and token first."
            pending.isEmpty() -> "All caught up."
            else -> "${pending.size} link(s) waiting."
        }
        queueBox.removeAllViews()
        pending.forEach { save ->
            queueBox.addView(TextView(this).apply {
                text = "• ${save.url}" + if (save.tries > 0) "  (try ${save.tries + 1})" else ""
                textSize = 13f
                setTextColor(Color.DKGRAY)
                setPadding(0, dp(4), 0, dp(4))
            })
        }
    }

    private fun spacer(heightDp: Int, horizontal: Boolean = false): Space {
        val w = if (horizontal) dp(heightDp) else ViewGroup.LayoutParams.MATCH_PARENT
        val h = if (horizontal) ViewGroup.LayoutParams.MATCH_PARENT else dp(heightDp)
        return Space(this).apply { layoutParams = LinearLayout.LayoutParams(w, h) }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
