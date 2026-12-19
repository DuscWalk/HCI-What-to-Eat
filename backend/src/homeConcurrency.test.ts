import { expect, test } from 'vitest';
import { buildApp } from './app.js';
import { seedDemo } from './demo/seed.js';
import { createTestDatabase } from './testing/database.js';

test('parallel home requests keep saved shortcuts available without waiting for SQLite locks', async () => {
  const db = await createTestDatabase();
  // No SQLite busy wait: only requests sharing the same connection can queue safely.
  const app = buildApp({ databaseUrl: `${db.databaseUrl}?socket_timeout=0` });
  try {
    await seedDemo(db.prisma);
    const json = { origin: 'http://localhost:5173', 'content-type': 'application/json' };
    const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers: json, payload: {} });
    const headers = { cookie: session.cookies.map(c => `${c.name}=${c.value}`).join('; ') };
    const tasteWeights = { 芝士: 75, 海鲜: 50, 麻辣: 65 };
    const saved = await app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers: { ...headers, ...json },
      payload: { preferences: { tasteWeights }, consents: { taste: true, history: false } } });
    expect(saved.statusCode).toBe(200);
    for (let visit = 0; visit < 3; visit++) {
      const replies = await Promise.all(['candidate-groups', 'me/settings', 'discovery', 'candidates'].map(path =>
        app.inject({ method: 'GET', url: `/api/v1/${path}`, headers })));
      expect(replies.map(reply => reply.statusCode)).toEqual([200, 200, 200, 200]);
      expect(replies[1]!.json().data.preferences.tasteWeights).toEqual(tasteWeights);
    }
  } finally {
    await app.close();
    await db.close();
  }
}, 30_000);
