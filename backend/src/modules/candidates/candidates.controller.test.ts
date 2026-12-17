import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../app.js';
import { generateSessionToken, hashSessionToken } from '../../common/auth.js';
import { setupDecisionTests, NOW, LATER, clock, db, userId, otherUser, service, selections, catalog, dish, row, openApi } from '../../../test/support/decision.fixture.js';

setupDecisionTests();

test('candidate API accepts custom catalog while selection uses the real default record adapter', async () => {
  const token = generateSessionToken();
  await db.session.create({ data: { id: randomUUID(), userId, tokenHash: hashSessionToken(token), createdAt: NOW, expiresAt: LATER } });
  const app = buildApp({ prisma: db, now: () => clock.now,
    candidates: { catalog: { getDish: catalog.getDish, getOfferDishId: catalog.getOfferDishId } },
  });
  const headers = { cookie: `wte_session=${token}`, origin: 'http://localhost:5173' };
  try {
    const added = await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}`, headers, payload: {} });
    expect(added.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.total).toBe(1);
    const selection = await app.inject({ method: 'POST', url: '/api/v1/selections', headers,
      payload: { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] } });
    expect(selection.statusCode).toBe(201);
    expect(await db.record.count()).toBe(1);
  } finally { await app.close(); }
});

test('HTTP candidate flow authenticates and uses authoritative database state', async () => {
  const { app, headers } = await openApi();
  try {
    expect((await app.inject({ url: '/api/v1/candidates' })).statusCode).toBe(401);
    const added = await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}`, headers, payload: {} });
    expect(added.statusCode).toBe(200);
    expect(added.json().data).toMatchObject({ dishId: dish(0).id, chosenListingId: null });
    const picked = await app.inject({ method: 'PATCH', url: `/api/v1/candidates/${dish(0).id}`, headers,
      payload: { chosenListingId: dish(0).offers[0]!.id } });
    expect(picked.statusCode).toBe(200);
    expect(picked.json().data.chosenListingState).toBe('AVAILABLE');
    expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.total).toBe(1);
    expect((await app.inject({ url: '/api/v1/candidates/random', headers })).json().data.item.id).toBe(dish(0).id);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/candidates/${dish(0).id}`, headers })).statusCode).toBe(204);
    const restored = await app.inject({ method: 'POST', url: `/api/v1/candidates/${dish(0).id}/restore`, headers, payload: {} });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().data).toMatchObject({ dishId: dish(0).id, status: 'ACTIVE', chosenListingState: 'AVAILABLE' });
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/candidates', headers })).statusCode).toBe(204);
    const cleared = await app.inject({ method: 'POST', url: `/api/v1/candidates/${dish(0).id}/restore`, headers, payload: {} });
    expect(cleared.statusCode).toBe(409);
    expect(cleared.json().error.code).toBe('CANDIDATE_STATE_CONFLICT');
  } finally { await app.close(); }
});

test('HTTP rejects identity overrides, unknown fields, invalid pagination, malformed UUIDs and missing Origin', async () => {
  const { app, headers } = await openApi();
  try {
    for (const url of ['/api/v1/candidates?userId=other', '/api/v1/candidates?page=0', '/api/v1/candidates?pageSize=101',
      '/api/v1/candidates?status=ALL', '/api/v1/candidates?status=ACTIVE&status=DELETED', '/api/v1/candidates/random?conditions=x']) {
      const response = await app.inject({ url, headers });
      expect(response.statusCode, url).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    for (const payload of [{ userId: otherUser }, { chosenListingId: null }, null, []]) {
      expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}`, payload: JSON.stringify(payload),
        headers: { ...headers, 'content-type': 'application/json' } })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'PUT', url: '/api/v1/candidates/not-a-uuid', headers, payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}`, headers: { cookie: headers.cookie }, payload: {} })).statusCode).toBe(403);
    expect(await db.candidate.count()).toBe(0);
  } finally { await app.close(); }
});

test('D setting updates normalize expiry in the same transaction without deleting over-limit rows', async () => {
  const { app, headers } = await openApi();
  try {
    await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
    const response = await app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers, payload: { settings: { candidateLimit: 1 } } });
    expect(response.statusCode).toBe(200);
    expect((await service.list(userId)).total).toBe(2);
    await expect(service.add(userId, dish(2).id)).rejects.toMatchObject({ code: 'CANDIDATE_LIMIT_REACHED' });
  } finally { await app.close(); }
});

test('two real Cookie sessions cannot read or mutate each other’s candidates', async () => {
  const { app, headers } = await openApi();
  try {
    const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin: headers.origin }, payload: {} });
    expect(session.statusCode).toBe(200);
    const cookie = String(session.headers['set-cookie']).split(';')[0]!;
    const second = { cookie, origin: headers.origin };
    await service.add(userId, dish(0).id);
    expect((await app.inject({ url: '/api/v1/candidates', headers: second })).json().data.total).toBe(0);
    expect((await app.inject({ url: '/api/v1/candidates/random', headers: second })).json().data.item).toBeNull();
    for (const method of ['PATCH', 'DELETE', 'POST'] as const) {
      const response = await app.inject({ method, headers: second,
        url: `/api/v1/candidates/${dish(0).id}${method === 'POST' ? '/restore' : ''}`,
        ...(method === 'PATCH' ? { payload: { chosenListingId: null } } : method === 'POST' ? { payload: {} } : {}),
      });
      expect(response.statusCode).toBe(404);
    }
    expect((await row(0)).status).toBe('ACTIVE');
  } finally { await app.close(); }
});

test('PATCH changes the portion count on its own and rejects out-of-range or empty bodies', async () => {
  const { app, headers } = await openApi();
  try {
    await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}`, headers, payload: {} });
    const url = `/api/v1/candidates/${dish(0).id}`;
    const changed = await app.inject({ method: 'PATCH', url, headers, payload: { quantity: 3 } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().data).toMatchObject({ dishId: dish(0).id, quantity: 3, chosenListingId: null });
    for (const payload of [{}, { quantity: 0 }, { quantity: 10 }, { quantity: '2' }, { quantity: 2, extra: true }]) {
      expect((await app.inject({ method: 'PATCH', url, headers, payload })).statusCode).toBe(400);
    }
    expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.items[0]).toMatchObject({ quantity: 3 });
  } finally { await app.close(); }
});
