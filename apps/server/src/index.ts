import { serve } from "@hono/node-server";
import { createApp, createDatabase } from "./app.js";
import { createRealtimeServer } from "./realtime.js";
const database = createDatabase();
const app = createApp(database, { startWorkerLoop: true, autoDevLogin: true });
const realtime = createRealtimeServer(database.sqlite);
const port = Number(process.env.PORT ?? 8787);
void realtime.listen();
const server = serve({ fetch: app.fetch, port });
console.log(`Archiver API listening on http://localhost:${port}`);

const shutdown = async () => {
  console.log('Shutting down Archiver server...');
  if (app.close) await app.close();
  await realtime.close();
  server.close();
  process.exit(0);
};
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
