import { createHash } from "node:crypto";

const STYLE = `body{font:16px/1.5 system-ui;margin:2rem auto;max-width:48rem;padding:0 1rem;color-scheme:light dark}li{margin:.5rem 0;overflow-wrap:anywhere}small{opacity:.7;display:block}.lookup{opacity:.5}`;

// Links are untrusted: they only ever reach the page through textContent and a checked href.
const SCRIPT = `
const list = document.querySelector("ol"), form = document.querySelector("form"), status = document.querySelector("p");
let since = 0;
const show = (item) => {
  const row = document.createElement("li"), link = document.createElement("a"), when = document.createElement("small");
  link.textContent = item.url;
  if (/^https?:/i.test(item.url)) link.href = item.url;
  link.rel = "noreferrer";
  const wait = Math.max(0, Math.round((item.receivedAt - Date.parse(item.savedAt)) / 1000));
  when.textContent = (item.lookup ? "Lookup · " : "") + "Saved " + new Date(item.savedAt).toLocaleString() + ", arrived " + wait + " s later";
  if (item.lookup) row.className = "lookup";
  row.append(link, when);
  list.prepend(row);
};
const load = async () => {
  const token = localStorage.getItem("stash-token");
  form.hidden = Boolean(token);
  if (!token) return;
  try {
    for (let more = true; more; ) {
      const reply = await fetch("/v1/changes?since=" + since, { headers: { authorization: "Bearer " + token } });
      if (reply.status === 401) { localStorage.removeItem("stash-token"); form.hidden = false; status.textContent = "That token was refused."; return; }
      if (!reply.ok) throw new Error(String(reply.status));
      const page = await reply.json();
      page.items.forEach(show);
      since = page.next; more = page.more;
    }
    status.textContent = list.children.length + " saved";
  } catch { status.textContent = "The hub did not answer. Retrying."; }
};
form.addEventListener("submit", (event) => { event.preventDefault(); localStorage.setItem("stash-token", new FormData(form).get("token").trim()); load(); });
const loop = async () => { await load(); setTimeout(loop, 3000); };
loop();
`;

const hash = (text: string): string =>
  `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export const PAGE_POLICY = `default-src 'none'; connect-src 'self'; script-src ${hash(SCRIPT)}; style-src ${hash(STYLE)}; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

export const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stash</title><style>${STYLE}</style><h1>Stash</h1><p role="status"></p><form hidden><label>Access token <input name="token" type="password" autocomplete="off" required></label> <button>Open</button></form><ol reversed></ol><script>${SCRIPT}</script></html>`;
