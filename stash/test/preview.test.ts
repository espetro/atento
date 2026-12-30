import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { test } from "node:test";
import { isPublic, publicProxy } from "../scripts/public-proxy.ts";
import { isXPost, readXPost } from "../scripts/x-post.ts";
import { isPrivateLink } from "../src/domain/item.ts";
import { idOf, sentSave, startHub, TempDir, TOKEN } from "./hub.ts";

const authorization = `Bearer ${TOKEN}`;
const found = {
  title: "A page",
  description: "About it",
  frames: true,
  shots: ["AAAA", "BBBB="],
};

test("what unpacking found reaches the other devices, with its screenshots", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  await hub.post(sentSave(1));
  const send = (body: object) =>
    fetch(`${hub.url}/v1/preview`, {
      method: "POST",
      headers: { authorization },
      body: JSON.stringify(body),
    });
  const get = async (path: string): Promise<unknown> =>
    (await fetch(`${hub.url}${path}`, { headers: { authorization } })).json();

  assert.equal((await send({ id: idOf(1), ...found })).status, 200);
  const changes = (await get("/v1/changes?since=1")) as { items: Record<string, unknown>[] };
  const [item] = changes.items;
  assert.deepEqual(
    [item?.["pageTitle"], item?.["pageDescription"], item?.["frames"], item?.["shots"]],
    ["A page", "About it", true, 2],
  );
  assert.notEqual(item?.["unpackedAt"], 0);
  assert.deepEqual(await get(`/v1/shots?id=${idOf(1)}`), { shots: found.shots });

  assert.equal((await send({ id: idOf(2), ...found })).status, 404);
  assert.equal((await send({ id: idOf(1), ...found, shots: ["<script>"] })).status, 400);
  assert.equal((await send({ id: "../../etc", ...found })).status, 400);
  assert.equal((await fetch(`${hub.url}/v1/shots?id=${idOf(1)}`)).status, 401);
  assert.equal((await fetch(`${hub.url}/v1/preview`, { method: "POST" })).status, 401);
});

test("links that act when opened are told apart", () => {
  for (const link of [
    "https://a.example/unsubscribe/123",
    "https://a.example/account/reset-password",
    "https://a.example/verify?u=1",
    "https://a.example/page?token=abc",
    "https://user:pass@a.example/",
  ]) {
    assert.equal(isPrivateLink(link), true, link);
  }
  assert.equal(isPrivateLink("https://a.example/blog/post?page=2"), false);
});

test("only public addresses count as public", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "100.100.1.1",
    "169.254.169.254",
    "172.20.0.1",
    "192.168.1.1",
    "0.0.0.0",
    "::1",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(isPublic(address), false, address);
  }
  assert.equal(isPublic("93.184.215.14"), true);
  assert.equal(isPublic("2606:2800:21f:cb07::1"), true);
});

test("the proxy does not lead back to this machine", async () => {
  using directory = new TempDir();
  await using hub = await startHub(directory.path);
  const proxy = publicProxy();
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const { port } = proxy.address() as AddressInfo;
  try {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: `${hub.url}/health` }, (reply) => {
        reply.resume();
        resolve(reply.statusCode);
      })
        .on("error", reject)
        .end();
    });
    assert.equal(status, 403);
    const socket = connect(port, "127.0.0.1");
    socket.write("CONNECT localhost:443 HTTP/1.1\r\nhost: localhost:443\r\n\r\n");
    const [answer] = (await once(socket, "data")) as [Buffer];
    socket.destroy();
    assert.match(answer.toString(), /^HTTP\/1\.1 403/);
  } finally {
    proxy.close();
    proxy.closeAllConnections();
  }
});

test("an X post is read from the HTML that would embed it", () => {
  assert.equal(isXPost("https://x.com/a/status/20?s=1"), true);
  assert.equal(isXPost("https://mobile.twitter.com/a/status/20"), true);
  assert.equal(isXPost("https://x.com/a"), false);
  assert.equal(isXPost("https://notx.com/a/status/20"), false);
  const html =
    '<blockquote><p lang="en">Ship &amp; tell<br>&quot;now&quot; <a href="x">t.co/1</a></p>&mdash; A</blockquote>';
  assert.deepEqual(readXPost({ author_name: "Ana", html }), {
    title: "Ana on X",
    words: 'Ship & tell "now" t.co/1',
  });
});
