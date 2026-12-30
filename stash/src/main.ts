import { loadConfig } from "./config.ts";
import { createApp } from "./http/app.ts";
import { HubServer } from "./http/server.ts";
import { ShotFiles } from "./library/shots.ts";
import { SqliteLibrary } from "./library/sqlite.ts";

const stopRequested = (): Promise<void> =>
  new Promise<void>((resolve) => {
    process.once("SIGINT", () => resolve());
    process.once("SIGTERM", () => resolve());
  });

const main = async (): Promise<void> => {
  const config = loadConfig(process.env);
  // Disposed in reverse: the server drains before the library closes.
  using library = new SqliteLibrary(config.databasePath);
  const shots = new ShotFiles(config.shotsPath);
  const app = createApp({
    library,
    shots,
    token: config.token,
    quota: config.quota,
    now: () => Date.now(),
  });
  await using server = await HubServer.listen(app, config.host, config.port);
  console.log(`Stash hub listening on http://${config.host}:${server.port}`);
  await stopRequested();
};

await main();
