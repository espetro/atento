import { createHash } from "node:crypto";
import { SCRIPT, STYLE } from "./assets.ts";

const hash = (text: string): string =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

/** The only other sites the page may show, each in a frame. Keep in step with `embedOf`. */
const FRAMED =
  "https://www.instagram.com https://www.youtube-nocookie.com https://platform.twitter.com https://www.linkedin.com";

export const PAGE_POLICY = `default-src 'none'; connect-src 'self'; script-src ${hash(SCRIPT)}; style-src ${hash(STYLE)}; img-src data:; frame-src ${FRAMED}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

const MARKUP = `<header><h1>Stash</h1><nav id="views" aria-label="Views"></nav><p id="status" role="status"></p></header>
<form id="login" aria-label="Sign in" hidden><label for="token">Access token</label><input id="token" name="token" type="password" autocomplete="off" required><button>Open</button></form>
<div id="app" hidden>
<nav id="rail" aria-label="Queue">
<input id="search" type="search" aria-label="Search this view" placeholder="Search ( / )" autocomplete="off">
<div id="sources" role="group" aria-label="Filter by site"></div>
<div id="progress"><span id="progress-text"></span><progress id="progress-bar" aria-labelledby="progress-text"></progress></div>
<ol id="list" aria-label="Current list"></ol>
</nav>
<main>
<div id="stage">
<section id="card" aria-label="Current item"></section>
<section id="preview" aria-label="Content preview"></section>
<div id="bar" role="group" aria-label="Actions"></div>
</div>
<form id="editor" aria-label="Details">
<label>Title<input id="title" maxlength="500" autocomplete="off"></label>
<label>Tags<input id="tags" maxlength="500" autocomplete="off" placeholder="comma separated"></label>
<label>Note<textarea id="note" maxlength="20000"></textarea></label>
<button>Save</button>
<p class="hint">← discard · → keep · ↓ ↑ move · O open · E edit · U undo · 1-9 tag · / search · Esc leave a field</p>
</form>
</main>
<div id="toast" hidden><span id="toast-text"></span><button id="toast-undo" type="button">Undo</button></div>
</div>`;

export const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Stash</title><style>${STYLE}</style></head><body>${MARKUP}<script>${SCRIPT}</script></body></html>`;
