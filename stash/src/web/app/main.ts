/**
 * The web page over the hub. scripts/page.ts bundles it into src/http/assets.ts. Links are
 * untrusted: they reach the page only as text nodes and checked hrefs, and only addresses the hub
 * vouched for are framed.
 */
import type { DECK_SIZE, Theme } from "../../domain/review.ts";
import { button } from "../ui/button.ts";
import { h } from "../ui/dom.ts";
import { navbar } from "../ui/navbar.ts";
import type { Tab } from "../ui/navbar.ts";
import { toaster } from "../ui/toast.ts";
import { flush, onSignedOut, record, signedIn, signIn } from "./api.ts";
import type { App, Filter, Layer } from "./context.ts";
import { detail } from "./detail.ts";
import { library, search } from "./library.ts";
import type { Screen } from "./library.ts";
import { review } from "./review.ts";
import { sync } from "./store.ts";
import { plan, today } from "./today.ts";

const size: typeof DECK_SIZE = 8;

const root = h("div");
const toast = toaster();
document.body.append(root, toast.element);

const layers: Layer[] = [];
let tab: Tab = "today";
let filter: Filter = "all";
let screen: Screen | null = null;
let turn = 0;

/** Only the top layer can be reached by keyboard or touch. */
const cover = (): void => {
  root.inert = layers.length > 0;
  layers.forEach((layer, n) => {
    layer.element.inert = n < layers.length - 1;
  });
};

const nav = (): HTMLElement =>
  navbar(tab, (next) => {
    tab = next;
    filter = "all";
    void draw();
  });

const showToday = async (): Promise<void> => {
  const mine = ++turn;
  try {
    const day = await plan(null, false);
    if (mine !== turn) return;
    screen = null;
    root.replaceChildren(today(app, day, size), nav());
  } catch (error) {
    app.say(`The hub did not answer. ${String(error)}`);
  }
};

const login = (): void => {
  const token = h("input", {
    attrs: { id: "token", name: "token", type: "password", autocomplete: "off", required: "" },
  });
  const form = h(
    "form",
    { class: "login", label: "Sign in" },
    h("h1", { class: "serif" }, "Stash"),
    h("label", { attrs: { for: "token" } }, "Access token"),
    token,
    button("Open", () => form.requestSubmit(), "primary"),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    signIn(token.value);
    void start();
  });
  for (const layer of layers.splice(0)) layer.element.remove();
  cover();
  screen = null;
  root.replaceChildren(form);
  token.focus();
};

const draw = async (): Promise<void> => {
  if (!signedIn()) return login();
  window.scrollTo(0, 0);
  if (tab === "today") return showToday();
  turn += 1;
  screen = tab === "library" ? library(app, filter) : search(app);
  root.replaceChildren(screen.element, nav());
};

const app: App = {
  say: toast.say,
  open: (layer) => {
    layers.push(layer);
    document.body.append(layer.element);
    cover();
    // The phone's back gesture closes the layer instead of leaving the page.
    history.pushState({}, "");
    layer.element.querySelector("button")?.focus({ preventScroll: true });
  },
  close: () => history.back(),
  review: (theme: Theme | null, more: boolean) => app.open(review(app, theme, more, size)),
  detail: (look) => app.open(detail(app, look)),
  library: (next) => {
    tab = "library";
    filter = next;
    void draw();
  },
};

window.addEventListener("popstate", () => {
  const top = layers.pop();
  if (top === undefined) return;
  top.element.remove();
  top.closed?.();
  cover();
  // What was decided in the layer changes the screen under it.
  if (layers.length > 0) return;
  if (tab === "today") void showToday();
  else screen?.refresh();
});

document.addEventListener("keydown", (event) => {
  if (!signedIn() || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    if (event.key === "Escape") target.blur();
    return;
  }
  const top = layers.at(-1);
  if (top !== undefined) {
    if (event.key === "Escape") app.close();
    else if (!top.key(event)) return;
  } else if (event.key === "/") {
    tab = "search";
    void draw();
  } else {
    return;
  }
  event.preventDefault();
});

window.addEventListener("error", (event) => {
  record("error", `${event.message} at ${event.lineno}:${event.colno}`);
});
window.addEventListener("unhandledrejection", (event) => {
  record("error", `unhandled: ${String(event.reason)}`);
});
onSignedOut(login);

const start = async (): Promise<void> => {
  if (!signedIn()) return login();
  try {
    await sync();
    await draw();
  } catch (error) {
    app.say(`The hub did not answer. ${String(error)}`);
  }
};

/** Saves from the phone and unpacked pages appear without a reload. */
const poll = async (): Promise<void> => {
  try {
    if (signedIn()) {
      const changed = await sync();
      if (root.childElementCount === 0) await draw();
      else if (changed && layers.length === 0) {
        // Not while someone is typing a search.
        if (tab === "today") await showToday();
        else screen?.refresh();
      }
      await flush();
    }
  } catch (error) {
    app.say(`The hub did not answer. Retrying. ${String(error)}`);
  }
  setTimeout(() => void poll(), 5000);
};

void start().then(() => setTimeout(() => void poll(), 5000));
