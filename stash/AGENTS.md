# Stash hub

The self-hostable program that holds the library, receives saves, serves changes and has the triage page. Plan: `../.agents/plans/2026-12-29-stash-phone-to-laptop.md`. This folder is a separate project with its own lockfile and toolchain. It shares no code with Atento.

## Commands

- `mise trust && mise install`: once, for Cherri (compiles the Shortcut) and Litestream (backup). Versions are in `mise.toml`.
- `pnpm check`: types, lint, format, queries and tests, all at once, in about a second. Run it after every edit. It prints one line per check and details only on failure.
- `pnpm fix`: lint fixes and formatting.
- `pnpm gate`: `check`, then the native build, the same HTTP tests against the compiled binary, a backup and restore, and wider random tests. Run it before saying something works. On a shared machine use `coordinate run -- pnpm gate`.
- `pnpm mutants`: plants known bugs and expects `check` to catch each one. Run it after changing tests or lint rules.
- `pnpm queries`: rewrites `src/library/queries.ts` after a change to a `.sql` file or a migration.
- `pnpm page`: rewrites `src/http/assets.ts` after a change in `src/web`.
- `pnpm shortcut`: compiles and signs the iPhone Shortcut on a Mac.
- `android/`: the Android share app, plain Kotlin. `./gradlew assembleDebug` inside it; APKs ship as artifacts of the Android workflow, never built locally for release.
- `pnpm hooks:install`: runs the gate before a push that changes this folder.

CI runs `gate` and `mutants` on Linux and macOS.

## Layout

Imports point inwards, and lint enforces it.

- `src/domain`: types, validation and the `Library` interface. Pure.
- `src/library`: storage. SQLite today. `schema.ts` has the migrations, `queries/*.sql` the queries, `queries.ts` is generated from them.
- `src/web`: the review page's browser code and styles: `ui` components, `app` screens. It imports only types from the hub; `tsconfig.web.json` checks it.
- `src/http`: routes, page and Node adapter. Knows `Library`, never SQLite.
- `src/main.ts`: puts them together.
- `shortcut`: the iPhone Shortcut, written in Cherri. See its README.

## Rules

- A reply contains `saved` only when the save is on disk. The phone deletes its copy when it sees that word. `/v1/queue` lists the saved IDs there and hands every other line back in `refused`.
- Never report a conflict as saved. Never drop a change silently.
- Parse everything that comes from outside, database rows included, with a valibot schema. Use branded types for IDs, links and revisions, not bare strings and numbers.
- Expected outcomes are discriminated unions. Throw only for bugs and broken environments.
- Anything that needs closing implements `Symbol.dispose` or `Symbol.asyncDispose` and is held with `using`.
- An ID is 16 digits: Unix milliseconds of `savedAt`, then the 3-digit `suffix` the device picked. Only `parseSave` makes one. The device sends `savedAt` and `suffix`, never an ID, and fixes both once so that a retry gets the same ID. An importer that makes many saves at once must number the suffixes instead of picking them at random.
- Write queries in `.sql` files. Reylo checks them against the migrated schema at development time only: its own run-time code needs Node and does not compile with scriptc, so `scripts/queries.ts` writes plain `node:sqlite` calls.
- `parseSave` still accepts the first Shortcut's format. Remove that once no phone uses it, and keep migration 2.
- Released migrations are never edited. Append a new one.
- When a bug gets past the checks, add a failing test first, then add the bug to `scripts/mutants.ts`.
- Do not weaken a check to make it pass. Changing `native-gaps.json`, a lint rule or a planted bug needs a reason in the commit message.

## Triage

The hub's `/` is the review page: Today, decks, detail, Library and search. The screens are described in `docs/ui/triage.md`, the components in `docs/ui/design-system.md`, with references and rubric beside them. Read them before changing `src/web`; `pnpm design` shows the components.

- The review flow lives in `src/domain/review.ts` and knows nothing about pages, so a bot or another screen can use it: `GET /v1/deck?since=<ms the day began>` deals the next links, `POST /v1/decide {id, verdict}` records `keep`, `discard`, `later` or `hand`, and returns the edit that takes it back.
- `POST /v1/edit` changes `state` (`inbox`, `kept`, `discarded`), `title`, `note` and `tags`. A change gets a new revision, so other devices see it in `/v1/changes`.
- `POST /v1/shown` records when an item was first offered for triage. The 14 days before archiving are meant to count from then, so that an imported backlog does not expire unseen. Archiving and emptying the trash are not built yet.
- Instagram, YouTube, X and LinkedIn posts show the sites' own embeds. `embedOf` in `src/domain/item.ts` builds the address.
- Other sites get screenshots, and a live view on demand when the site allows framing. The live view is sandboxed, without popups or the right to move the page, and never of the hub itself.

## Previews

`pnpm unpack` fetches the title, description, text and up to three screenshots of each untriaged link that has none, using the Chrome on this Mac with an empty profile. It runs beside the hub and hands results to `POST /v1/preview`. It takes a few seconds a link; `--limit 20` tries a few.

- Lookups and links that could act when opened (unsubscribe, verify, reset, sign in, or a token in the address) are never opened. See `isPrivateLink`.
- Chrome reaches the network only through `scripts/public-proxy.ts`, which refuses every address that is not public. Do not give it another route.
- The page's visible text goes into the search index and nowhere else: not the audit log, not `/v1/changes`. A replayed library has none; unpack again.
- X refuses a headless browser, so a post's author and words come from X's oEmbed endpoint instead (`scripts/x-post.ts`).
- `--retry` tries again the links that gave neither a title nor a screenshot.
- A failed link is marked done, with the reason in the log (`pnpm history --errors`).
- Screenshots are in `previews/` in the data folder and are not backed up: unpack again to remake them.

## When something went wrong

Read the audit log first. Every change to an item is in it with the row before and after, written by database triggers in the same transaction, so a change cannot happen without its event. It also holds what was pressed on the page, page errors, refused requests and crashes in the hub. Events are never edited or deleted.

- `pnpm history` shows the last 50 events, `--item <id>` everything about one item, `--errors` refusals and errors.
- `pnpm history --replay /tmp/then.db --until <seq>` rebuilds the library as it was after that event. To reproduce a fault, take the number before it, point a hub at the result (`STASH_DATA_DIR`) and repeat the action.
- A running hub answers `GET /v1/events?since=<seq>` with the same events, 200 at a time.
- Library events from before the log existed are one `item.baseline` per item.
- A migration that adds a column to `items` must recreate the three `events_` triggers, or the column is missing from the log and from replays. A column worth searching also goes into the `search` table and its triggers.

## Native build (scriptc 0.6.0)

A program can build and still throw at runtime, so only the tests against the binary count.

- Hono 5.0.6 builds, then fails on its first request with every router tried. Use `@chttp/router`.
- valibot 1.6.0 works, except `minValue`, which throws at startup. Use `v.check`.
- effect 4.2.2 throws on import. effect 4.1.5 works with the patch in `coordinate/patches`. The hub does not need it. Revisit for the enricher, where retries and concurrency would pay for it.
- `node:sqlite`, `node:http`, `using` and `await using` compile natively.
- `@chttp/router` 0.6.0 reads bodies in `app.handler()` without a size limit and corrupts characters split across chunks, so `src/http/server.ts` reads them itself.

## Running copy on this Mac

oxmgr runs `~/.local/share/stash/bin/stash-hub` as `stash-hub` on `127.0.0.1:4780`, and `tailscale serve` publishes it to the tailnet on port 8444. To update it: `pnpm gate`, `install -m 755 bin/stash-hub ~/.local/share/stash/bin/stash-hub`, `oxmgr restart stash-hub`. After `oxmgr stop`, bring it back with `restart` too: `start` registers a new process and fails.

## Adding many links

`pnpm add-links <file>...` finds the links in any text file and shows what it would add; `--write` adds them through the running hub. It leaves out links already there (ignoring tracking parameters). Imported links are dated the moment of the import, because a list of links carries no dates.

## Lookups

`isLookup` in `src/domain/item.ts` picks out search results, sign-in and account pages, and the owner's mail and files. `/v1/changes` marks them `lookup: true`. They are kept, ranked below everything else and never enriched. Every other stashed link is meant to be unpacked by the enricher.

## Backup

Litestream runs next to the hub and copies each change to `STASH_BACKUP` within about a second. It keeps 30 days, so a mistake can be undone too. `litestream.yml` works for a folder, S3 or SFTP.

- Run: `STASH_DATA_DIR=... STASH_BACKUP=file:///... litestream replicate -config litestream.yml`
- Restore: stop the hub and Litestream, then run `litestream restore -config litestream.yml -o /new/place/library.db $STASH_DATA_DIR/library.db` with the same variables. Add `-timestamp 2026-12-29T12:00:00Z` for an earlier moment. Check the result before moving it into place, and never copy it over a library that is in use.
- The token is not in the backup.

A copy on the same disk does not survive losing it, so `scripts/offsite.ts` also puts a gzipped snapshot in Google Drive, through an MCP gateway that serves the Google Workspace tools. It looks every hour, uploads when the library changed and the last copy is at least 6 hours old, and reads each upload back before counting it. So losing the disk can lose the last 6 hours or so. Nothing deletes old snapshots. The snapshot is not encrypted.

- Set `STASH_DATA_DIR`, `STASH_MCP_URL` (the gateway's Google endpoint), `STASH_DRIVE_FOLDER_ID` and either `STASH_MCP_KEY` or `STASH_MCP_KEYCHAIN`. Then `node scripts/offsite.ts`, or add `--once` for a single round. On the laptop, oxmgr runs a copy from `~/.local/share/stash/offsite.ts` as `stash-offsite`; after changing the script, copy it there and `oxmgr restart stash-offsite`.
- Restore: download the newest file from the Drive folder, `gunzip` it, and use it as `library.db` with the hub stopped.
