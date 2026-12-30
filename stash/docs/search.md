# Search: what we could add

Explored 2026-12-30. Full text is built; the rest is not.

The page matches every typed word against the address, title, tags, note and the page's own title and description, in the browser, over the items already loaded. It also asks the hub (`GET /v1/search?q=`), which looks in the same fields and in the page text that `pnpm unpack` stored. Matching there is by the start of each word and ignores accents.

## Options

| Kind | What it finds | What it takes | Where it would run |
| --- | --- | --- | --- |
| Full text (SQLite FTS5) | Words in titles, descriptions, notes and, once stored, the article text. Ranked, ignores accents, matches parts of addresses | Built | In the hub, no network |
| In image (OCR) | Words that appear in screenshots, such as a slide or a post's text | An OCR step that writes the words into the same index | In the enricher |
| In image (colour, objects, look-alike) | "The green landing page", "something like this one" | A vision model, or colour sampling for colour alone | In the enricher |
| Meaning (embeddings) | "That post about making agents remember things" when none of those words are in it | An embedding model, stored vectors and a way to compare them | Enricher for saved items; the query needs the model too, at search time |

FTS5 was tried on 2026-12-30 with scriptc 0.6.0 on macOS: both the `unicode61` and `trigram` tokenizers work in a compiled binary. Linux was not tried.

## Next

1. Full text is in. It holds what `pnpm unpack` can read without signing in: up to 20,000 characters of visible text a page, and nothing for Instagram, YouTube and LinkedIn posts beyond their title and description. X posts are searchable by their words. The enricher could fill that gap.
2. OCR into the same index, so there is still one search box and one ranking.
3. Meaning, only if real searches keep missing. It needs a model at search time, so the hub alone could no longer answer, and the provider and model must be configurable. A few thousand vectors can be compared one by one, without a vector extension (none was tried under scriptc).

To know when step 3 is worth it, the audit log could record searches that found nothing. It does not yet.

## What others say they do

Read from their public pages on 2026-12-30. None of them publishes query operators on those pages.

- [Karakeep](https://karakeep.com/): full text over titles, notes and article text; keyword, hybrid and semantic modes; OCR in images. Self-hostable, with AI tagging through OpenAI-compatible providers or Ollama.
- [mymind](https://mymind.com/): search by colour, keyword, brand and date; text recognition; "associative search".
- [Recollect](https://recollect.so/): text in images, colour and visual similarity.
- [Fabric](https://fabric.so/): search by meaning and in file contents, colour search and visual similarity.
