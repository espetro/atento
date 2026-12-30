/** The picture of a link: its screenshot, or a cover while there is none. */
import { cover, shot } from "../ui/cover.ts";
import { h } from "../ui/dom.ts";
import { call, record } from "./api.ts";
import type { Entry } from "./api.ts";
import { faceOf, hostOf } from "./store.ts";

const known = new Map<string, Promise<readonly string[]>>();
export const shotsOf = (item: Entry): Promise<readonly string[]> => {
  if (item.shots === 0) return Promise.resolve([]);
  const key = `${item.id} ${item.unpackedAt}`;
  let found = known.get(key);
  if (found === undefined) {
    found = call(`/v1/shots?id=${item.id}`).then((text) => {
      const reply: { shots: string[] } = JSON.parse(text);
      return reply.shots;
    });
    found.catch((error: unknown) => {
      known.delete(key);
      record("error", `screenshots not loaded: ${String(error)}`, item.id);
    });
    known.set(key, found);
  }
  return found;
};

const waiting = new Map<Element, () => void>();
/** Screenshots are large, so a picture is only fetched as it nears the screen. */
const watcher = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      waiting.get(entry.target)?.();
      waiting.delete(entry.target);
      watcher.unobserve(entry.target);
    }
  },
  { rootMargin: "600px" },
);

export const picture = (item: Entry): HTMLElement => {
  const box = h("div", { class: "picture" }, cover(faceOf(item)));
  if (item.shots === 0) return box;
  const load = (): void => {
    void shotsOf(item).then(([first]) => {
      if (first !== undefined)
        box.replaceChildren(shot(first, `Screenshot of ${hostOf(item.url)}`));
      return null;
    });
  };
  waiting.set(box, load);
  watcher.observe(box);
  return box;
};
