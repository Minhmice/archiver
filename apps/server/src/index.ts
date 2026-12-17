import { serve } from "@hono/node-server";
import { startMetrics } from './resources.js';
import { createApp, createDatabase } from "./app.js";
import { createRealtimeServer } from "./realtime.js";
const database = createDatabase();
const app = createApp(database, { startWorkerLoop: true, autoDevLogin: true });
const realtime = createRealtimeServer(database.sqlite);
const port = Number(process.env.PORT ?? 8787);
void realtime.listen();
const server = serve({ fetch: app.fetch, port });
console.log(`Archiver API listening on http://localhost:${port}`);

const stopMetrics = process.env.ARCHIVER_METRICS === '1' ? startMetrics() : undefined;
let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  console.log('Shutting down Archiver server...');
  stopMetrics?.();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await app.close();
  await realtime.close();
  database.close();
};
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
