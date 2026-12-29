import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { App } from "@chttp/router";

/** A phone sends its whole queue at once, so this has to fit thousands of links. */
const MAX_BODY_BYTES = 1024 * 1024;

const reply = (res: ServerResponse, status: number, headers: string[], body: string): void => {
  res.statusCode = status;
  for (let i = 0; i + 1 < headers.length; i += 2) {
    res.setHeader(headers[i] ?? "", headers[i + 1] ?? "");
  }
  res.setHeader("x-content-type-options", "nosniff");
  res.end(body);
};

/**
 * Reads the body here rather than through app.handler(): that path (0.6.0) has no size limit and
 * decodes each chunk on its own, which corrupts a character split across two chunks.
 */
const handle = (app: App, req: IncomingMessage, res: ServerResponse): void => {
  const chunks: Buffer[] = [];
  let size = 0;
  let refused = false;
  req.on("data", (chunk: Buffer) => {
    if (refused) return;
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) {
      chunks.push(chunk);
      return;
    }
    refused = true;
    res.setHeader("connection", "close");
    reply(res, 413, ["content-type", "application/json"], '{"error":"too large"}');
  });
  req.on("end", () => {
    if (refused) return;
    const headers: Record<string, string> = {
      authorization: req.headers.authorization ?? "",
      "content-type": req.headers["content-type"] ?? "",
    };
    app.fetchShim(
      req.method ?? "GET",
      req.url ?? "/",
      headers,
      Buffer.concat(chunks).toString("utf8"),
      (status: number, list: string[], body: string) => reply(res, status, list, body),
    );
  });
};

export class HubServer {
  readonly #server: Server;
  readonly port: number;

  private constructor(server: Server, port: number) {
    this.#server = server;
    this.port = port;
  }

  static listen(app: App, host: string, port: number): Promise<HubServer> {
    const server = createServer((req: IncomingMessage, res: ServerResponse) =>
      handle(app, req, res),
    );
    server.requestTimeout = 30_000;
    return new Promise<HubServer>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const address = server.address();
        const bound = address !== null && typeof address === "object" ? address.port : port;
        resolve(new HubServer(server, bound));
      });
    });
  }

  /** Lets requests in progress finish. */
  async [Symbol.asyncDispose](): Promise<void> {
    await new Promise<void>((resolve) => {
      this.#server.close(() => resolve());
      this.#server.closeIdleConnections();
    });
  }
}
