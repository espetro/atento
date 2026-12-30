/**
 * Fetches what is behind each untriaged link: its title, description, whether it can be framed and
 * a few screenshots, and hands them to the hub. `pnpm unpack` does the ones not done yet;
 * `--limit <n>` stops early and `--retry` tries again the ones that gave nothing. It uses the Chrome on this machine with an empty profile, so no
 * logins, and lets it reach public addresses only.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import * as v from "valibot";
import { embedOf, isLookup, isPrivateLink } from "../src/domain/item.ts";
import { publicProxy } from "./public-proxy.ts";
import { fetchXPost, isXPost } from "./x-post.ts";

const { values } = parseArgs({
  options: { limit: { type: "string" }, retry: { type: "boolean" } },
});
const hub = process.env["STASH_HUB_URL"] ?? "http://127.0.0.1:4780";
const directory = process.env["STASH_DATA_DIR"] ?? join(homedir(), ".local", "share", "stash");
const authorization = `Bearer ${readFileSync(join(directory, "token"), "utf8").trim()}`;
const chrome =
  process.env["STASH_CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const Changes = v.object({
  items: v.array(
    v.object({
      id: v.string(),
      url: v.string(),
      state: v.string(),
      unpackedAt: v.number(),
      pageTitle: v.string(),
      shots: v.number(),
    }),
  ),
  next: v.number(),
  more: v.boolean(),
});

const waiting = async (): Promise<{ id: string; url: string }[]> => {
  const found = new Map<string, { id: string; url: string }>();
  let since = 0;
  for (let more = true; more;) {
    // oxlint-disable-next-line no-await-in-loop -- each page says where the next one starts
    const reply = await fetch(`${hub}/v1/changes?since=${since}`, { headers: { authorization } });
    if (!reply.ok) throw new Error(`The hub answered ${reply.status}.`);
    // oxlint-disable-next-line no-await-in-loop
    const page = v.parse(Changes, await reply.json());
    for (const item of page.items) {
      found.delete(item.id);
      const empty = item.pageTitle === "" && item.shots === 0;
      const done = item.unpackedAt !== 0 && !(values.retry === true && empty);
      const wanted = item.state === "inbox" && !done;
      // Opening a sign-in or unsubscribe link could act on it, so those are left alone.
      if (wanted && !isLookup(item.url) && !isPrivateLink(item.url)) found.set(item.id, item);
    }
    ({ next: since, more } = page);
  }
  return [...found.values()].toSorted((a, b) => (a.id < b.id ? 1 : -1));
};

/** Just enough of the Chrome DevTools Protocol: send a command, wait for its answer. */
const browser = async (proxy: string) => {
  const profile = mkdtempSync(join(tmpdir(), "stash-chrome-"));
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      `--proxy-server=${proxy}`,
      // Without this, Chrome goes to loopback addresses directly, past the proxy.
      "--proxy-bypass-list=<-loopback>",
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--no-first-run",
      "--mute-audio",
      "--hide-scrollbars",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const address = await new Promise<string>((resolve, reject) => {
    let text = "";
    child.stderr.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(text)?.[1];
      if (found !== undefined) resolve(found);
    });
    child.on("error", reject);
    child.on("exit", () => reject(new Error("Chrome did not start.")));
  });
  const socket = new WebSocket(address);
  await once(socket, "open");
  let count = 0;
  const pending = new Map<number, (message: Message) => void>();
  const listeners = new Set<(message: Message) => void>();
  socket.addEventListener("message", (event) => {
    const message: Message = JSON.parse(String(event.data));
    if (message.id === undefined) for (const listen of listeners) listen(message);
    else pending.get(message.id)?.(message);
  });
  const send = (method: string, params: object = {}, sessionId?: string): Promise<Result> =>
    new Promise((resolve, reject) => {
      const id = ++count;
      const timer = setTimeout(() => reject(new Error(`${method} took too long.`)), 15_000);
      pending.set(id, (message) => {
        clearTimeout(timer);
        pending.delete(id);
        if (message.error === undefined) resolve(message.result ?? {});
        else reject(new Error(`${method}: ${message.error.message}`));
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const close = async (): Promise<void> => {
    socket.close();
    child.kill();
    if (child.exitCode === null) await once(child, "exit");
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { send, listeners, close };
};

type Headers = Record<string, string>;
type Result = {
  readonly browserContextId?: string;
  readonly targetId?: string;
  readonly sessionId?: string;
  readonly errorText?: string;
  readonly data?: string;
  readonly result?: { readonly value?: unknown };
};
type Message = {
  readonly id?: number;
  readonly result?: Result;
  readonly error?: { readonly message: string };
  readonly method?: string;
  readonly sessionId?: string;
  readonly params?: {
    readonly type?: string;
    readonly response?: { readonly status: number; readonly headers: Headers };
  };
};

const READ = `(() => {
  const meta = (name) => document.querySelector('meta[property="' + name + '"],meta[name="' + name + '"]')?.content ?? "";
  return JSON.stringify({
    title: meta("og:title") || document.title,
    description: meta("og:description") || meta("description"),
    text: (document.body?.innerText ?? "").replace(/\\s+/g, " ").slice(0, 20000),
    height: document.documentElement.scrollHeight,
  });
})()`;
const Read = v.object({
  title: v.string(),
  description: v.string(),
  text: v.string(),
  height: v.number(),
});
const WIDTH = 1000;
const HEIGHT = 750;

const mayFrame = (headers: Headers): boolean => {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value.toLowerCase()]),
  );
  if (lower["x-frame-options"] !== undefined) return false;
  const ancestors = /frame-ancestors([^;,]*)/.exec(lower["content-security-policy"] ?? "")?.[1];
  return ancestors === undefined || ancestors.trim() === "*";
};

type Browser = Awaited<ReturnType<typeof browser>>;
type Preview = {
  title: string;
  description: string;
  text: string;
  frames: boolean;
  shots: string[];
};

/** One link in its own context, so that nothing carries from one site to the next. */
const visit = async ({ send, listeners }: Browser, url: string): Promise<Preview> => {
  const { browserContextId } = await send("Target.createBrowserContext");
  try {
    await send("Browser.setDownloadBehavior", { behavior: "deny", browserContextId });
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
      browserContextId,
    });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const on = (method: string, params: object = {}) => send(method, params, sessionId);
    let frames = false;
    let status = 0;
    const load = Promise.withResolvers<void>();
    const listen = (message: Message): void => {
      if (message.sessionId !== sessionId) return;
      if (message.method === "Page.loadEventFired") load.resolve();
      const reply = message.params?.response;
      if (message.method === "Network.responseReceived" && message.params?.type === "Document") {
        // The first document is the page; later ones are frames inside it.
        if (status === 0 && reply !== undefined) {
          status = reply.status;
          frames = mayFrame(reply.headers);
        }
      }
    };
    listeners.add(listen);
    try {
      await on("Page.enable");
      await on("Network.enable");
      await on("Emulation.setDeviceMetricsOverride", {
        width: WIDTH,
        height: HEIGHT,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const { errorText } = await on("Page.navigate", { url });
      if (errorText !== undefined && errorText !== "") throw new Error(errorText);
      // A page that never finishes loading is read as it stands.
      await Promise.race([load.promise, wait(20_000)]);
      await wait(2000);
      if (status >= 400) throw new Error(`The site answered ${status}.`);
      const evaluate = async (expression: string) =>
        (await on("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
      const read = v.parse(Read, JSON.parse(String(await evaluate(READ))));
      const shots: string[] = [];
      // Sites with their own embed already have a preview, and without a login show a wall here.
      const wanted = embedOf(url) === null ? Math.min(3, Math.ceil(read.height / HEIGHT)) : 0;
      for (let n = 0; n < wanted; n++) {
        // oxlint-disable-next-line no-await-in-loop -- one screen after another
        await evaluate(`scrollTo(0, ${n * HEIGHT})`);
        // oxlint-disable-next-line no-await-in-loop
        await wait(400);
        // oxlint-disable-next-line no-await-in-loop
        const { data } = await on("Page.captureScreenshot", {
          format: "jpeg",
          quality: 50,
          clip: { x: 0, y: n * HEIGHT, width: WIDTH, height: HEIGHT, scale: 0.8 },
        });
        if (data !== undefined && data.length < 300_000) shots.push(data);
      }
      return {
        title: read.title.trim().slice(0, 500),
        description: read.description.trim().slice(0, 2000),
        // Behind the same wall, the words of an embed site are about signing in.
        text: embedOf(url) === null ? read.text.trim() : "",
        frames: frames && url.startsWith("https:"),
        shots,
      };
    } finally {
      listeners.delete(listen);
    }
  } finally {
    await send("Target.disposeBrowserContext", { browserContextId });
  }
};

const xPreview = async (url: string): Promise<Preview> => {
  const { title, words } = await fetchXPost(url);
  return {
    title: title.slice(0, 500),
    description: words.slice(0, 2000),
    text: words.slice(0, 20_000),
    frames: false,
    shots: [],
  };
};

const links = (await waiting()).slice(
  0,
  values.limit === undefined ? undefined : Number(values.limit),
);
console.log(`${links.length} links to unpack.`);
const proxy = publicProxy();
proxy.listen(0, "127.0.0.1");
await once(proxy, "listening");
const listening = proxy.address();
if (listening === null || typeof listening === "string") throw new Error("The proxy has no port.");
const { port } = listening;
const chromium = await browser(`http://127.0.0.1:${port}`);
let failed = 0;
try {
  for (const [n, link] of links.entries()) {
    let preview: Preview & { error?: string };
    try {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time keeps the machine usable
      preview = isXPost(link.url) ? await xPreview(link.url) : await visit(chromium, link.url);
    } catch (error) {
      failed += 1;
      const reason = String(error).slice(0, 300);
      preview = { title: "", description: "", text: "", frames: false, shots: [], error: reason };
    }
    // oxlint-disable-next-line no-await-in-loop
    const reply = await fetch(`${hub}/v1/preview`, {
      method: "POST",
      headers: { authorization },
      body: JSON.stringify({ id: link.id, ...preview }),
    });
    if (!reply.ok) throw new Error(`The hub refused a preview: ${reply.status}.`);
    console.log(
      `${n + 1}/${links.length} ${link.id} ${preview.error ?? `${preview.shots.length} shots`}`,
    );
  }
} finally {
  await chromium.close();
  proxy.close();
  proxy.closeAllConnections();
}
console.log(`Done. ${failed} could not be opened.`);
