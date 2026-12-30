/**
 * The triage page. It runs in the browser; scripts/page.ts strips the types and puts it in
 * src/http/assets.ts. One file, type imports only. Links are untrusted: they reach the page only
 * through textContent and a checked href, and only addresses the hub vouched for are framed.
 */
import type { Item, State } from "../domain/item.ts";

type Entry = Item & { readonly lookup: boolean; readonly embed: string | null };
type Field = "title" | "tags" | "note";

const BATCH = 60;
/** Offered while fewer tags than these are in use, so that the first press is possible. */
const STARTERS = ["read", "try", "inspiration"];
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
const search = find("#search", HTMLInputElement);
const progressText = find("#progress-text", HTMLElement);
const progressBar = find("#progress-bar", HTMLProgressElement);
const bar = find("#bar", HTMLElement);
const toast = find("#toast", HTMLElement);
const toastText = find("#toast-text", HTMLElement);
const toastUndo = find("#toast-undo", HTMLButtonElement);
const inputs: Record<Field, HTMLInputElement | HTMLTextAreaElement> = {
  title: find("#title", HTMLInputElement),
  tags: find("#tags", HTMLInputElement),
  note: find("#note", HTMLTextAreaElement),
};

const items = new Map<string, Entry>();
const offered = new Set<string>();
/** What to send to take a change back. Kept across reloads; the audit log has the full story. */
type Step = { readonly id: string; readonly back: { state: State } | { tags: string } };
const undo: Step[] = JSON.parse(localStorage.getItem("stash-undo") ?? "[]");
const keepUndo = (): void => {
  localStorage.setItem("stash-undo", JSON.stringify(undo.slice(-100)));
};
let toastTimer = 0;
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
const nameOf = (item: Entry): string => item.title || item.pageTitle || about(item.url);

const inView = (): Entry[] => Array.from(items.values()).filter((item) => item.state === view);
const tagsOf = (tags: string): string[] =>
  tags
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
/** The tags offered as chips: the most used first. Keys 1 to 9 follow this order. */
const chips = (): string[] => {
  const counts = new Map<string, number>();
  for (const item of items.values()) {
    for (const tag of tagsOf(item.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const used = Array.from(counts)
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
  return [...new Set([...used, ...STARTERS])].slice(0, 9);
};
/** What the hub's index found for the search box: the words of the page are only there. */
let hits = new Map<string, string>();
let asked = 0;
const lookFurther = async (): Promise<void> => {
  const words = search.value;
  const turn = ++asked;
  const reply: { hits: { id: string; snippet: string }[] } =
    words.trim() === ""
      ? { hits: [] }
      : JSON.parse(await call(`/v1/search?q=${encodeURIComponent(words.slice(0, 200))}`));
  // A slow answer to an earlier search must not replace a newer one.
  if (turn !== asked) return;
  hits = new Map(reply.hits.map((hit) => [hit.id, hit.snippet]));
  render();
};

const wordsOf = (typed: string): string[] => typed.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (item: Entry, words: readonly string[]): boolean => {
  if (words.length === 0) return true;
  const text = [
    item.title,
    item.pageTitle,
    item.pageDescription,
    about(item.url),
    item.url,
    item.tags,
    item.note,
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
};
/** Newest first, lookups after everything else. */
const queue = (): Entry[] => {
  const words = wordsOf(search.value);
  return inView()
    .filter((item) => {
      if (!matches(item, words) && !hits.has(item.id)) return false;
      if (source === "all") return true;
      if (source === "lookups") return item.lookup;
      return !item.lookup && hostOf(item.url) === source;
    })
    .toSorted((a, b) => Number(a.lookup) - Number(b.lookup) || (a.id < b.id ? 1 : -1));
};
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
  status.className = "";
};
/** Says what just happened where the thumb is, with a way back. */
const offerUndo = (text: string): void => {
  say(text);
  // Screen readers hear it from the status line; the eye gets the toast.
  status.className = "unseen";
  toastText.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 6000);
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

const frame = (item: Entry, address: string, permissions: string[]): HTMLIFrameElement => {
  const made = element("iframe");
  made.title = `Preview from ${hostOf(item.url)}`;
  made.sandbox.add(...permissions);
  // YouTube refuses to play without knowing the site that frames it. The others get nothing.
  made.referrerPolicy = address.startsWith("https://www.youtube-nocookie.com/")
    ? "strict-origin-when-cross-origin"
    : "no-referrer";
  made.src = address;
  return made;
};

/** The screenshots, or the address in large letters when there are none. */
const still = (item: Entry, body: HTMLElement): void => {
  body.replaceChildren(
    element("p", hostOf(item.url), "host"),
    element("p", about(item.url), "about"),
    element("p", "No screenshots of this one.", "hint"),
  );
  if (item.shots === 0) return;
  void (async () => {
    try {
      const reply: { shots: string[] } = JSON.parse(await call(`/v1/shots?id=${item.id}`));
      // The person may have moved on, or opened the live page, while these were on the way.
      if (!body.isConnected || body.querySelector("iframe") !== null) return;
      body.replaceChildren(
        ...reply.shots.map((shot, n) => {
          const image = element("img");
          image.alt = `Screenshot ${n + 1} of ${hostOf(item.url)}`;
          image.src = `data:image/jpeg;base64,${shot}`;
          return image;
        }),
      );
    } catch (error) {
      record("error", `screenshots not loaded: ${String(error)}`, item.id);
    }
  })();
};

const showPreview = (item: Entry | undefined): void => {
  // Rebuilding a frame reloads it, so leave it alone while there is nothing new to show.
  const key = item === undefined ? "" : `${item.id} ${item.unpackedAt}`;
  if (preview.dataset["key"] === key) return;
  preview.dataset["key"] = key;
  preview.replaceChildren();
  if (item === undefined) return;
  const tools = element("div", "", "preview-bar");
  const body = element("div", "", "preview-body");
  body.tabIndex = 0;
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "Preview");
  const outside = button("Open in browser ↗", false, openPost);
  outside.removeAttribute("aria-pressed");
  preview.append(tools, body);
  if (item.embed !== null) {
    tools.append(outside);
    body.append(frame(item, item.embed, ["allow-scripts", "allow-same-origin", "allow-popups"]));
    return;
  }
  // A saved link is never framed if it is this hub's own, which could read the token.
  if (item.frames && new URL(item.url).origin !== location.origin) {
    let live = false;
    const toggle = button("Open preview", false, () => {
      live = !live;
      toggle.textContent = live ? "Close preview" : "Open preview";
      toggle.setAttribute("aria-pressed", String(live));
      if (!live) return still(item, body);
      record("action", "open preview", item.id);
      body.replaceChildren(frame(item, item.url, ["allow-scripts", "allow-same-origin"]));
    });
    tools.append(toggle);
  }
  tools.append(outside);
  still(item, body);
};

const round = (
  icon: string,
  name: string,
  className: string,
  act: () => void,
): HTMLButtonElement => {
  const made = element("button", "", `round ${className}`);
  made.type = "button";
  const sign = element("span", icon, "icon");
  sign.setAttribute("aria-hidden", "true");
  made.append(sign, element("span", name, "name"));
  made.addEventListener("click", act);
  return made;
};

const openPost = (): void => {
  const item = current();
  if (item === undefined || !/^https?:/i.test(item.url)) return;
  record("action", "open", item.id);
  window.open(item.url, "_blank", "noopener,noreferrer");
};

const showBar = (item: Entry | undefined): void => {
  const undoButton = round("↺", "Undo", "small", () => void revert());
  if (item === undefined) {
    bar.replaceChildren(undoButton);
    return;
  }
  const choices =
    view === "inbox"
      ? [
          round("✕", "Discard", "discard", () => void decide("discarded")),
          round("↓", "Later", "small", () => void move(1)),
          round("✓", "Keep", "keep", () => void decide("kept")),
        ]
      : [round("⤺", "Back to triage", "keep", () => void decide("inbox"))];
  bar.replaceChildren(undoButton, ...choices, round("↗", "Open", "small", openPost));
};

const showCard = (item: Entry | undefined, total: number): void => {
  card.replaceChildren();
  editor.hidden = item === undefined;
  showBar(item);
  if (item === undefined) {
    const nothing =
      search.value !== ""
        ? "Nothing here matches the search."
        : view === "inbox"
          ? "Nothing left to triage here."
          : "Nothing here.";
    card.append(element("p", nothing));
    return;
  }
  const link = element("a", item.url, "url");
  if (/^https?:/i.test(item.url)) link.href = item.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const tags = element("div", "", "tags");
  tags.setAttribute("role", "group");
  tags.setAttribute("aria-label", "Tags");
  const own = tagsOf(item.tags);
  tags.append(...chips().map((tag) => button(tag, own.includes(tag), () => void toggleTag(tag))));
  card.append(
    element("p", `${cursor + 1} of ${total}`, "count"),
    element("p", item.lookup ? `${hostOf(item.url)} · lookup` : hostOf(item.url), "host"),
    element("h2", nameOf(item)),
    element("p", item.pageDescription, "description"),
    link,
    element("p", `Saved ${new Date(item.savedAt).toLocaleString()}`, "count"),
    tags,
  );
};

const showProgress = (): void => {
  const total = items.size;
  const left = Array.from(items.values()).filter((item) => item.state === "inbox").length;
  progressText.textContent = `${total - left} of ${total} decided`;
  progressBar.max = Math.max(1, total);
  progressBar.value = total - left;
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
  const filters: [string, string][] = [["all", `All ${all.length}`]];
  for (const [host, count] of top) filters.push([host, `${host} ${count}`]);
  if (lookups > 0) filters.push(["lookups", `Lookups ${lookups}`]);
  sources.replaceChildren(
    ...filters.map(([key, label]) => button(label, key === source, () => void choose(view, key))),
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
  showProgress();

  // Keep some rows above the current one, so that the list can be read back.
  const first = Math.max(0, cursor - 20);
  const batch = all.slice(first, first + BATCH);
  list.replaceChildren(
    ...batch.map((other, n) => {
      const row = element("li", "", other.lookup ? "lookup" : "");
      const pick = button("", other.id === currentId, () => void move(first + n - cursor));
      const day = new Date(other.savedAt).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      });
      const where = [hostOf(other.url), day, ...tagsOf(other.tags)].join(" · ");
      pick.append(element("span", nameOf(other)), element("small", where));
      // Say why it is listed when nothing visible on the row or card holds the words.
      const snippet = hits.get(other.id);
      if (snippet !== undefined && snippet !== "" && !matches(other, wordsOf(search.value))) {
        pick.append(element("small", snippet, "found"));
      }
      row.append(pick);
      return row;
    }),
  );
  // Scroll the rail only: scrolling the row into view would also move the page on a phone.
  const row = list.children[cursor - first];
  if (row instanceof HTMLElement) {
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top - list.clientHeight / 3;
    }
  }
  // Only what has been on screen counts as offered.
  if (view === "inbox") offer(all.slice(Math.max(0, cursor - 1), cursor + 11));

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
    undo.push({ id: item.id, back: { state: before } });
    keepUndo();
    offerUndo(
      state === "kept" ? "Kept." : state === "discarded" ? "Discarded." : "Back in triage.",
    );
  } catch (error) {
    record("error", `decision not saved: ${String(error)}`, item.id);
    items.set(item.id, item);
    say(`Not saved. ${String(error)}`);
  }
  render();
};

const fill = (): void => {
  const item = current();
  for (const field of FIELDS) inputs[field].value = item?.[field] ?? "";
};

const toggleTag = async (tag: string): Promise<void> => {
  await saveForm();
  const item = current();
  if (item === undefined) return;
  const own = tagsOf(item.tags);
  const had = own.includes(tag);
  const tags = (had ? own.filter((other) => other !== tag) : [...own, tag]).join(", ");
  if (tags.length > 500) return say("Too many tags.");
  record("action", `${had ? "remove" : "add"} tag ${tag}`, item.id);
  try {
    await change(item.id, { tags });
    undo.push({ id: item.id, back: { tags: item.tags } });
    keepUndo();
    render();
    fill();
    offerUndo(had ? `Removed ${tag}.` : `Tagged ${tag}.`);
  } catch (error) {
    record("error", `tag not saved: ${String(error)}`, item.id);
    say(`Not saved. ${String(error)}`);
  }
};

const revert = async (): Promise<void> => {
  const last = undo.pop();
  if (last === undefined) return say("Nothing to undo.");
  toast.hidden = true;
  record("action", `undo, back to ${JSON.stringify(last.back)}`, last.id);
  try {
    await saveForm();
    await change(last.id, last.back);
    keepUndo();
    view = items.get(last.id)?.state ?? view;
    source = "all";
    search.value = "";
    currentId = last.id;
    render();
    fill();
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

toastUndo.addEventListener("click", () => void revert());
search.addEventListener("input", () => {
  hits = new Map();
  void (async () => {
    await saveForm();
    cursor = 0;
    currentId = "";
    render();
    try {
      await lookFurther();
    } catch (error) {
      say(`Page text was not searched. ${String(error)}`);
    }
  })();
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
    if (event.key !== "Escape") return;
    if (target === search && search.value !== "") {
      event.preventDefault();
      search.value = "";
      search.dispatchEvent(new Event("input"));
    }
    target.blur();
    return;
  }
  const keys: Record<string, () => void> = {
    ArrowLeft: () => void (view === "inbox" && decide("discarded")),
    ArrowRight: () => void (view === "inbox" && decide("kept")),
    ArrowDown: () => void move(1),
    ArrowUp: () => void move(-1),
    u: () => void revert(),
    o: openPost,
    "/": () => search.focus(),
    e: () => inputs.title.focus(),
  };
  const tag = /^[1-9]$/.test(event.key) ? chips()[Number(event.key) - 1] : undefined;
  const act = tag === undefined ? keys[event.key] : (): void => void toggleTag(tag);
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
