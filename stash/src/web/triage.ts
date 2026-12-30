/**
 * The triage page. It runs in the browser; scripts/page.ts strips the types and puts it in
 * src/http/assets.ts. One file, type imports only. Links are untrusted: they reach the page only
 * through textContent and a checked href, and only addresses the hub vouched for are framed.
 */
import type { Item, State } from "../domain/item.ts";

type Entry = Item & { readonly lookup: boolean; readonly embed: string | null };
type Field = "title" | "tags" | "note";

const BATCH = 12;
const FIELDS: readonly Field[] = ["title", "tags", "note"];
const VIEWS: readonly (readonly [State, string])[] = [
  ["inbox", "Triage"],
  ["kept", "Kept"],
  ["discarded", "Trash"],
];

const find = <T extends Element>(selector: string, kind: new () => T): T => {
  const found = document.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`The page has no ${selector}.`);
  return found;
};
const login = find("#login", HTMLFormElement);
const app = find("#app", HTMLElement);
const status = find("#status", HTMLElement);
const views = find("#views", HTMLElement);
const sources = find("#sources", HTMLElement);
const list = find("#list", HTMLOListElement);
const card = find("#card", HTMLElement);
const preview = find("#preview", HTMLElement);
const editor = find("#editor", HTMLFormElement);
const inputs: Record<Field, HTMLInputElement | HTMLTextAreaElement> = {
  title: find("#title", HTMLInputElement),
  tags: find("#tags", HTMLInputElement),
  note: find("#note", HTMLTextAreaElement),
};

const items = new Map<string, Entry>();
const offered = new Set<string>();
const undo: { id: string; state: State }[] = [];
let since = 0;
let view: State = "inbox";
let source = "all";
let cursor = 0;
let currentId = "";
let dirty = false;

/** What the hub has not yet been told. Kept while it cannot be reached. */
const unsent: { at: number; kind: string; itemId: string | undefined; detail: string }[] = [];
const session = Date.now().toString(36);
let sending = false;

const flush = async (): Promise<void> => {
  const token = localStorage.getItem("stash-token");
  if (sending || unsent.length === 0 || token === null) return;
  sending = true;
  const events = unsent.slice(0, 100);
  try {
    const reply = await fetch("/v1/log", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ session, events }),
    });
    // A refused batch would be refused again, so it goes too.
    if (reply.status < 500) unsent.splice(0, events.length);
  } catch {
    // The next poll tries again.
  }
  sending = false;
};
/** Tells the hub what was pressed or what broke, so that a fault can be followed afterwards. */
const record = (kind: "action" | "error", detail: string, itemId = currentId): void => {
  unsent.push({ at: Date.now(), kind, itemId: itemId || undefined, detail: detail.slice(0, 1900) });
  if (unsent.length > 500) unsent.shift();
  void flush();
};

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
  className = "",
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.textContent = text;
  made.className = className;
  return made;
};
const button = (text: string, pressed: boolean, act: () => void): HTMLButtonElement => {
  const made = element("button", text);
  made.type = "button";
  made.setAttribute("aria-pressed", String(pressed));
  made.addEventListener("click", act);
  return made;
};

const hostOf = (link: string): string => new URL(link).hostname.replace(/^(www|m)\./, "");
/** The readable part of an address: a search shows its words, a video its id, anything else its path. */
const about = (link: string): string => {
  const url = new URL(link);
  const words = url.searchParams.get("q") ?? url.searchParams.get("search_query");
  if (words !== null) return words;
  const video = url.searchParams.get("v");
  if (video !== null) return `video ${video}`;
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Some addresses are not valid UTF-8. Show them as they are.
  }
  return path === "/" ? url.hostname : path.slice(1);
};
const nameOf = (item: Entry): string => item.title || about(item.url);

const inView = (): Entry[] => Array.from(items.values()).filter((item) => item.state === view);
/** Newest first, lookups after everything else. */
const queue = (): Entry[] =>
  inView()
    .filter((item) => {
      if (source === "all") return true;
      if (source === "lookups") return item.lookup;
      return !item.lookup && hostOf(item.url) === source;
    })
    .toSorted((a, b) => Number(a.lookup) - Number(b.lookup) || (a.id < b.id ? 1 : -1));
const current = (): Entry | undefined => items.get(currentId);

const call = async (path: string, body?: object): Promise<string> => {
  const headers = { authorization: `Bearer ${localStorage.getItem("stash-token") ?? ""}` };
  const reply = await fetch(
    path,
    body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) },
  );
  if (reply.status === 401) {
    localStorage.removeItem("stash-token");
    login.hidden = false;
    app.hidden = true;
    throw new Error("That token was refused.");
  }
  if (!reply.ok) throw new Error(`The hub answered ${reply.status}.`);
  return reply.text();
};

const say = (text: string): void => {
  status.textContent = text;
};

/** Sends a change and takes the hub's answer as the truth. */
const change = async (id: string, edit: Partial<Record<Field, string>> & { state?: State }) => {
  const item: Entry = JSON.parse(await call("/v1/edit", { id, ...edit }));
  items.set(item.id, item);
};

const saveForm = async (): Promise<void> => {
  const item = current();
  if (!dirty || item === undefined) return;
  dirty = false;
  const edit: Partial<Record<Field, string>> = {};
  for (const field of FIELDS) edit[field] = inputs[field].value;
  try {
    await change(item.id, edit);
    say("Saved.");
  } catch (error) {
    record("error", `save failed: ${String(error)}`, item.id);
    dirty = currentId === item.id;
    say(`Not saved. ${String(error)}`);
  }
};

const offer = (batch: readonly Entry[]): void => {
  const ids = batch.map((item) => item.id).filter((id) => !offered.has(id));
  if (ids.length === 0) return;
  for (const id of ids) offered.add(id);
  call("/v1/shown", { ids }).catch(() => {
    for (const id of ids) offered.delete(id);
  });
};

const showPreview = (item: Entry | undefined): void => {
  // Rebuilding a frame reloads it, so leave it alone while the item is the same.
  if (preview.dataset["id"] === (item?.id ?? "")) return;
  preview.dataset["id"] = item?.id ?? "";
  preview.replaceChildren();
  if (item === undefined) return;
  if (item.embed === null) {
    preview.append(
      element("p", hostOf(item.url), "host"),
      element("p", about(item.url), "about"),
      element("p", "This site has no view that can be shown here. Press O to open it.", "hint"),
    );
    return;
  }
  const frame = element("iframe");
  frame.title = `Preview from ${hostOf(item.url)}`;
  frame.sandbox.add("allow-scripts", "allow-same-origin", "allow-popups");
  // YouTube refuses to play without knowing the site that frames it. The others get nothing.
  frame.referrerPolicy = item.embed.startsWith("https://www.youtube-nocookie.com/")
    ? "strict-origin-when-cross-origin"
    : "no-referrer";
  frame.src = item.embed;
  preview.append(frame);
};

const showCard = (item: Entry | undefined, total: number): void => {
  card.replaceChildren();
  editor.hidden = item === undefined;
  if (item === undefined) {
    card.append(element("p", view === "inbox" ? "Nothing left to triage here." : "Nothing here."));
    return;
  }
  const link = element("a", item.url, "url");
  if (/^https?:/i.test(item.url)) link.href = item.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const actions = element("div", "", "actions");
  if (view === "inbox") {
    actions.append(
      button("← Discard", false, () => void decide("discarded")),
      button("Keep →", false, () => void decide("kept")),
      button("Later ↓", false, () => void move(1)),
    );
  } else {
    actions.append(button("Back to triage", false, () => void decide("inbox")));
  }
  actions.append(button("Undo (U)", false, () => void revert()));
  card.append(
    element("p", `${cursor + 1} of ${total}`, "count"),
    element("p", item.lookup ? `${hostOf(item.url)} · lookup` : hostOf(item.url), "host"),
    element("h2", nameOf(item)),
    link,
    element("p", `Saved ${new Date(item.savedAt).toLocaleString()}`, "count"),
    actions,
  );
};

const showSources = (): void => {
  const all = inView();
  const counts = new Map<string, number>();
  let lookups = 0;
  for (const item of all) {
    if (item.lookup) lookups += 1;
    else counts.set(hostOf(item.url), (counts.get(hostOf(item.url)) ?? 0) + 1);
  }
  const top = Array.from(counts)
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 8);
  const chips: [string, string][] = [["all", `All ${all.length}`]];
  for (const [host, count] of top) chips.push([host, `${host} ${count}`]);
  if (lookups > 0) chips.push(["lookups", `Lookups ${lookups}`]);
  sources.replaceChildren(
    ...chips.map(([key, label]) => button(label, key === source, () => void choose(view, key))),
  );
};

const render = (): void => {
  const all = queue();
  // Follow the current item if the list changed around it; otherwise stay at the same place.
  const at = all.findIndex((item) => item.id === currentId);
  cursor = at >= 0 ? at : Math.max(0, Math.min(cursor, all.length - 1));
  const item = all[cursor];
  const moved = currentId !== (item?.id ?? "");
  currentId = item?.id ?? "";

  views.replaceChildren(
    ...VIEWS.map(([state, label]) => {
      const count = Array.from(items.values()).filter((other) => other.state === state).length;
      return button(`${label} ${count}`, state === view, () => void choose(state, "all"));
    }),
  );
  showSources();

  const first = Math.max(0, cursor - 1);
  const batch = all.slice(first, first + BATCH);
  list.replaceChildren(
    ...batch.map((other, n) => {
      const row = element("li", "", other.lookup ? "lookup" : "");
      const pick = button("", other.id === currentId, () => void move(first + n - cursor));
      pick.append(element("small", hostOf(other.url)), element("span", nameOf(other)));
      row.append(pick);
      return row;
    }),
  );
  if (view === "inbox") offer(batch);

  showCard(item, all.length);
  showPreview(item);
  if (item !== undefined && (moved || !dirty)) {
    for (const field of FIELDS) {
      if (moved || document.activeElement !== inputs[field]) inputs[field].value = item[field];
    }
    if (moved) dirty = false;
  }
};

const move = async (step: number): Promise<void> => {
  await saveForm();
  const all = queue();
  cursor = Math.max(0, Math.min(cursor + step, all.length - 1));
  currentId = all[cursor]?.id ?? "";
  dirty = false;
  render();
  // The id was set above, so render() does not see a move: fill the form here.
  const item = current();
  for (const field of FIELDS) inputs[field].value = item?.[field] ?? "";
};

const choose = async (state: State, key: string): Promise<void> => {
  await saveForm();
  view = state;
  source = key;
  cursor = 0;
  currentId = "";
  render();
};

const decide = async (state: State): Promise<void> => {
  const item = current();
  if (item === undefined || item.state === state) return;
  await saveForm();
  const before = item.state;
  record("action", `${before} to ${state}`, item.id);
  // Show the next one at once; the hub's answer follows.
  items.set(item.id, { ...(current() ?? item), state });
  currentId = "";
  render();
  try {
    await change(item.id, { state });
    undo.push({ id: item.id, state: before });
    say(state === "kept" ? "Kept." : state === "discarded" ? "Discarded." : "Back in triage.");
  } catch (error) {
    record("error", `decision not saved: ${String(error)}`, item.id);
    items.set(item.id, item);
    say(`Not saved. ${String(error)}`);
  }
  render();
};

const revert = async (): Promise<void> => {
  const last = undo.pop();
  if (last === undefined) return say("Nothing to undo.");
  record("action", `undo, back to ${last.state}`, last.id);
  try {
    await saveForm();
    await change(last.id, { state: last.state });
    view = last.state;
    source = "all";
    currentId = last.id;
    render();
    const item = current();
    for (const field of FIELDS) inputs[field].value = item?.[field] ?? "";
    say("Undone.");
  } catch (error) {
    record("error", `undo failed: ${String(error)}`, last.id);
    undo.push(last);
    say(`Not undone. ${String(error)}`);
  }
};

const load = async (): Promise<void> => {
  const signedIn = localStorage.getItem("stash-token") !== null;
  login.hidden = signedIn;
  app.hidden = !signedIn;
  if (!signedIn) return;
  let changed = false;
  for (let more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- each page says where the next one starts
    const page: { items: Entry[]; next: number; more: boolean } = JSON.parse(
      // oxlint-disable-next-line no-await-in-loop
      await call(`/v1/changes?since=${since}`),
    );
    for (const item of page.items) items.set(item.id, item);
    changed ||= page.items.length > 0;
    ({ next: since, more } = page);
  }
  if (changed || list.childElementCount === 0) render();
};

const poll = async (): Promise<void> => {
  try {
    await load();
    await flush();
  } catch (error) {
    say(`The hub did not answer. Retrying. ${String(error)}`);
  }
  setTimeout(() => void poll(), 5000);
};

window.addEventListener("error", (event) => {
  record("error", `${event.message} at ${event.lineno}:${event.colno}`);
});
window.addEventListener("unhandledrejection", (event) => {
  record("error", `unhandled: ${String(event.reason)}`);
});

login.addEventListener("submit", (event) => {
  event.preventDefault();
  const token = new FormData(login).get("token");
  if (typeof token !== "string") return;
  localStorage.setItem("stash-token", token.trim());
  login.reset();
  load().catch((error: unknown) => say(String(error)));
});

editor.addEventListener("input", () => {
  dirty = true;
});
editor.addEventListener("change", () => void saveForm());
editor.addEventListener("submit", (event) => {
  event.preventDefault();
  void saveForm();
});

document.addEventListener("keydown", (event) => {
  if (app.hidden || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    if (event.key === "Escape") target.blur();
    return;
  }
  const item = current();
  const keys: Record<string, () => void> = {
    ArrowLeft: () => void (view === "inbox" && decide("discarded")),
    ArrowRight: () => void (view === "inbox" && decide("kept")),
    ArrowDown: () => void move(1),
    ArrowUp: () => void move(-1),
    u: () => void revert(),
    o: () => {
      if (item !== undefined) window.open(item.url, "_blank", "noopener,noreferrer");
    },
    e: () => inputs.title.focus(),
  };
  const act = keys[event.key];
  if (act === undefined) return;
  event.preventDefault();
  // A held key must not throw away a row of links.
  if (!event.repeat || event.key === "ArrowDown" || event.key === "ArrowUp") act();
});

// Swiping the card does what the arrow keys do, for a phone.
let start: { x: number; y: number } | null = null;
card.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" || view !== "inbox") return;
  start = { x: event.clientX, y: event.clientY };
});
card.addEventListener("pointercancel", () => {
  start = null;
});
card.addEventListener("pointerup", (event) => {
  if (start === null) return;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  start = null;
  if (Math.abs(dx) > 80 && Math.abs(dx) > 2 * Math.abs(dy)) {
    void decide(dx > 0 ? "kept" : "discarded");
  }
});

void poll();
