package fyi.illo.stash

/** Pulls every http(s) link out of whatever an app put in the share sheet. */
object Links {
    private val urlPattern = Regex("""https?://[^\s<>"'()\[\]{}|\\^`]+""")
    private val trailing = charArrayOf('.', ',', ';', ':', '!', '?', ')', ']', '}', '\'', '"')

    fun extract(text: String?): List<String> {
        if (text.isNullOrBlank()) return emptyList()
        return urlPattern.findAll(text)
            .map { it.value.trimEnd(*trailing) }
            .filter { it.isNotEmpty() }
            .distinct()
            .toList()
    }
}
