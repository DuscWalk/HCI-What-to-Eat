import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../app.js';
import { generateSessionToken, hashSessionToken } from '../../common/auth.js';
import { setupDecisionTests, NOW, LATER, clock, db, userId, selections, catalog, records, dish, openApi } from '../../../test/support/decision.fixture.js';

setupDecisionTests();

test('selection API can be registered without candidate catalog or candidate routes', async () => {
  const token = generateSessionToken();
  await db.session.create({ data: { id: randomUUID(), userId, tokenHash: hashSessionToken(token), createdAt: NOW, expiresAt: LATER } });
  const app = buildApp({ prisma: db, now: () => clock.now,
    candidates: false,
    selections: { catalog: { getShop: catalog.getShop, getShopListing: catalog.getShopListing }, records },
  });
  const headers = { cookie: `wte_session=${token}`, origin: 'http://localhost:5173' };
  try {
    const selected = await app.inject({ method: 'POST', url: '/api/v1/selections', headers,
      payload: { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] } });
    expect(selected.statusCode).toBe(201);
    expect((await app.inject({ url: '/api/v1/candidates', headers })).statusCode).toBe(404);
    expect(await db.candidate.count()).toBe(0);
  } finally { await app.close(); }
});

test('HTTP selection returns 201 then 200 and rejects payload reuse', async () => {
  const { app, headers } = await openApi();
  try {
    const payload = { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] };
    const first = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload });
    expect(first.statusCode).toBe(201);
    const retry = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload });
    expect(retry.statusCode).toBe(200); expect(retry.json()).toEqual(first.json());
    const conflict = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...payload, shopId: dish(1).shopId } });
    expect(conflict.statusCode).toBe(409); expect(conflict.json().error.code).toBe('REQUEST_ID_REUSED');
  } finally { await app.close(); }
});
