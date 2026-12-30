/**
 * An HTTP proxy that only reaches public addresses. A saved link is untrusted, and so is everything
 * its page loads: through this, none of it can reach this machine or the networks it is on. It
 * resolves the name itself and connects to the address it checked, so a name cannot change between.
 */
import { lookup } from "node:dns/promises";
import { createServer, request } from "node:http";
import type { Server } from "node:http";
import { BlockList, connect, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  // Carrier-grade NAT, which is also what Tailscale uses.
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
// Only global unicast is allowed over IPv6, so loopback, link-local and mapped IPv4 are all out.
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

export const isPublic = (address: string): boolean => {
  if (isIP(address) === 4) return !blocked.check(address, "ipv4");
  return isIP(address) === 6 && global6.check(address, "ipv6");
};

const resolve = async (host: string): Promise<string> => {
  const name = host.replace(/^\[|\]$/g, "");
  const found = isIP(name) === 0 ? await lookup(name, { all: true }) : [{ address: name }];
  const address = found[0]?.address;
  if (address === undefined || !found.every((one) => isPublic(one.address))) {
    throw new Error(`${name} is not a public address.`);
  }
  return address;
};

export const publicProxy = (allow: (host: string) => Promise<string> = resolve): Server => {
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      try {
        const url = new URL(incoming.url ?? "");
        if (url.protocol !== "http:") throw new Error("Not an HTTP address.");
        const address = await allow(url.hostname);
        const forward = request(
          {
            host: address,
            port: url.port || 80,
            method: incoming.method,
            path: `${url.pathname}${url.search}`,
            headers: incoming.headers,
          },
          (reply) => {
            outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
            reply.pipe(outgoing);
          },
        );
        forward.on("error", () => outgoing.destroy());
        incoming.pipe(forward);
      } catch {
        outgoing.writeHead(403).end();
      }
    })();
  });
  server.on("connect", (incoming, socket, head) => {
    socket.on("error", () => socket.destroy());
    void (async () => {
      try {
        const url = new URL(`https://${incoming.url}`);
        const address = await allow(url.hostname);
        const upstream = connect(Number(url.port || 443), address, () => {
          socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          upstream.write(head);
          upstream.pipe(socket);
          socket.pipe(upstream);
        });
        upstream.on("error", () => socket.destroy());
        socket.on("close", () => upstream.destroy());
      } catch {
        socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      }
    })();
  });
  return server;
};
