import { createApp } from './app.js';
import { db } from './db.js';

const app = await createApp(db, process.env.APP_ORIGIN ?? 'http://localhost:5173');
app.addHook('onClose', async () => { await db.$disconnect(); });
await app.listen({ port: Number(process.env.PORT ?? 3001), host: '127.0.0.1' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}
