import { serve } from "@hono/node-server";
import { createApp, createDatabase } from "./app.js";
import { createRealtimeServer } from "./realtime.js";

const database = createDatabase();
const app = createApp(database);
const realtime = createRealtimeServer(database.sqlite);
const port = Number(process.env.PORT ?? 8787);
void realtime.listen();
serve({ fetch: app.fetch, port });
console.log(`Archiver API listening on http://localhost:${port}`);
