/**
 * X refuses a headless browser, but publishes what a post says through its oEmbed endpoint, which
 * needs no login. Only the post's address is sent.
 */
import * as v from "valibot";

const Reply = v.object({ author_name: v.string(), html: v.string() });
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&mdash;": "—",
};

export const isXPost = (link: string): boolean => {
  const url = new URL(link);
  const host = url.hostname.replace(/^(www|mobile)\./, "");
  return (host === "x.com" || host === "twitter.com") && /\/status\/\d+/.test(url.pathname);
};

/** The author and words of a post, out of the HTML that would embed it. */
export const readXPost = (reply: unknown): { title: string; words: string } => {
  const { author_name, html } = v.parse(Reply, reply);
  const words = (/<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "")
    .replaceAll(/<br\s*\/?>/g, " ")
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll(/&(amp|lt|gt|quot|#39|mdash);/g, (entity) => ENTITIES[entity] ?? entity)
    .replaceAll(/\s+/g, " ")
    .trim();
  return { title: `${author_name} on X`, words };
};

export const fetchXPost = async (link: string): Promise<{ title: string; words: string }> => {
  const query = new URLSearchParams({ omit_script: "1", dnt: "true", url: link });
  const reply = await fetch(`https://publish.x.com/oembed?${query.toString()}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!reply.ok) throw new Error(`X answered ${reply.status}.`);
  return readXPost(await reply.json());
};
