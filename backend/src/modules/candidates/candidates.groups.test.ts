import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { setupDecisionTests, db, userId, otherUser, service, dish, openApi } from '../../../test/support/decision.fixture.js';
import { DEFAULT_GROUP_LIMIT } from '../profile/profile.schemas.js';

setupDecisionTests();

test('the first read creates 分组1, and dish operations without groupId use it', async () => {
  const { items } = await service.listGroups(userId);
  expect(items).toEqual([expect.objectContaining({ name: '分组1', position: 0, shops: [] })]);
  expect((await service.listGroups(userId)).items.map(group => group.id)).toEqual([items[0]!.id]);
  const added = await service.add(userId, dish(0).id);
  expect(added.groupId).toBe(items[0]!.id);
});

test('the same dish lives in several groups with its own quantity, and the limit counts per group', async () => {
  const first = (await service.listGroups(userId)).items[0]!;
  const second = await service.createGroup(userId);
  expect(second).toMatchObject({ name: '分组2', position: 1 });
  await service.add(userId, dish(0).id, first.id);
  await service.add(userId, dish(0).id, second.id);
  await service.update(userId, dish(0).id, { quantity: 3 }, second.id);
  const all = await service.list(userId);
  expect(all.items.map(item => [item.groupId, item.dishId, item.quantity]).sort())
    .toEqual([[first.id, dish(0).id, 1], [second.id, dish(0).id, 3]].sort());
  expect((await service.list(userId, { groupId: second.id })).items).toHaveLength(1);
  // 每组上限 2：第一组再加一道就满了，第二组不受影响。
  await service.add(userId, dish(1).id, first.id);
  await expect(service.add(userId, dish(2).id, first.id)).rejects.toMatchObject({ code: 'CANDIDATE_LIMIT_REACHED' });
  await service.add(userId, dish(2).id, second.id);
  // 清空只影响这一组。
  await service.clear(userId, first.id);
  expect((await service.list(userId)).items.every(item => item.groupId === second.id)).toBe(true);
  // 删除一道菜也只删这一组里的那一份。
  await service.remove(userId, dish(0).id, second.id);
  expect((await service.list(userId, { groupId: second.id })).items.map(item => item.dishId)).toEqual([dish(2).id]);
});

test('groups are named, renamed, limited, private to their owner and deleted with their candidates', async () => {
  const first = (await service.listGroups(userId)).items[0]!;
  const named = await service.createGroup(userId, '和室友');
  expect(named.name).toBe('和室友');
  expect((await service.createGroup(userId)).name).toBe('分组2');
  expect((await service.renameGroup(userId, first.id, '自己吃')).name).toBe('自己吃');
  await expect(service.renameGroup(otherUser, first.id, 'x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(service.add(otherUser, dish(0).id, first.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  while ((await service.listGroups(userId)).items.length < DEFAULT_GROUP_LIMIT) await service.createGroup(userId);
  await expect(service.createGroup(userId)).rejects.toMatchObject({ code: 'CANDIDATE_GROUP_LIMIT_REACHED' });
  await service.add(userId, dish(0).id, named.id);
  await service.chooseGroupShopListing(userId, named.id, dish(0).shopId, dish(0).shop.platformListings[0]!.id);
  await service.deleteGroup(userId, named.id);
  expect(await db.candidate.count({ where: { groupId: named.id } })).toBe(0);
  expect(await db.candidateGroupShop.count({ where: { groupId: named.id } })).toBe(0);
  // 删光以后再读又会有一个“分组1”。
  for (const group of (await service.listGroups(userId)).items) await service.deleteGroup(userId, group.id);
  expect((await service.listGroups(userId)).items.map(group => group.name)).toEqual(['分组1']);
});

test('each shop in a group can be pinned to one of its own platforms', async () => {
  const group = (await service.listGroups(userId)).items[0]!;
  const listing = dish(0).shop.platformListings[0]!;
  const pinned = await service.chooseGroupShopListing(userId, group.id, dish(0).shopId, listing.id);
  expect(pinned.shops).toEqual([{ shopId: dish(0).shopId, shopListingId: listing.id }]);
  await expect(service.chooseGroupShopListing(userId, group.id, dish(1).shopId, listing.id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(service.chooseGroupShopListing(userId, group.id, dish(0).shopId, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await db.shopListing.update({ where: { id: dish(1).shop.platformListings[0]!.id }, data: { availability: 'UNAVAILABLE' } });
  await expect(service.chooseGroupShopListing(userId, group.id, dish(1).shopId, dish(1).shop.platformListings[0]!.id)).rejects.toMatchObject({ code: 'OFFER_NOT_SELECTABLE' });
  expect((await service.chooseGroupShopListing(userId, group.id, dish(0).shopId, null)).shops).toEqual([]);
});

test('HTTP groups and a whole-group selection that writes one record per shop', async () => {
  const { app, headers } = await openApi();
  try {
    const groups = await app.inject({ url: '/api/v1/candidate-groups', headers });
    expect(groups.statusCode).toBe(200);
    expect(groups.json().data).toMatchObject({ items: [{ name: '分组1' }], limit: DEFAULT_GROUP_LIMIT });
    const created = await app.inject({ method: 'POST', url: '/api/v1/candidate-groups', headers, payload: { name: ' 和室友 ' } });
    expect(created.statusCode).toBe(201);
    const id = created.json().data.id as string;
    expect(created.json().data.name).toBe('和室友');
    for (const payload of [{ name: '' }, { name: '一二三四五六七八九十一二三' }, { name: 'x', userId }]) {
      expect((await app.inject({ method: 'PATCH', url: `/api/v1/candidate-groups/${id}`, headers, payload })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/candidate-groups/${id}`, headers, payload: { name: '宵夜' } })).json().data.name).toBe('宵夜');
    for (const index of [0, 1]) {
      expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(index).id}?groupId=${id}`, headers, payload: {} })).json().data.groupId).toBe(id);
    }
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/candidates/${dish(0).id}?groupId=${id}`, headers, payload: { quantity: 2 } })).json().data.quantity).toBe(2);
    expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish(0).id}?groupId=${randomUUID()}`, headers, payload: {} })).statusCode).toBe(404);
    const listing = dish(0).shop.platformListings[0]!.id;
    const pinned = await app.inject({ method: 'PUT', url: `/api/v1/candidate-groups/${id}/shops/${dish(0).shopId}`, headers, payload: { shopListingId: listing } });
    expect(pinned.json().data.shops).toEqual([{ shopId: dish(0).shopId, shopListingId: listing }]);
    expect((await app.inject({ url: `/api/v1/candidates?groupId=${id}`, headers })).json().data.total).toBe(2);

    const items = [
      { requestId: randomUUID(), shopId: dish(0).shopId, shopListingId: listing, dishIds: [dish(0).id] },
      { requestId: randomUUID(), shopId: dish(1).shopId, shopListingId: null, dishIds: [dish(1).id] },
    ];
    const selected = await app.inject({ method: 'POST', url: '/api/v1/selections/batch', headers, payload: { items } });
    expect(selected.statusCode).toBe(201);
    expect(selected.json().data.items.map((record: { shopId: string }) => record.shopId)).toEqual([dish(0).shopId, dish(1).shopId]);
    const retry = await app.inject({ method: 'POST', url: '/api/v1/selections/batch', headers, payload: { items } });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(selected.json());
    // 选定后分组保留。
    expect((await app.inject({ url: `/api/v1/candidates?groupId=${id}`, headers })).json().data.total).toBe(2);
    for (const payload of [{ items: [] }, { items: [items[0], { ...items[0], requestId: randomUUID() }] }, { items: [items[0], { ...items[1], requestId: items[0]!.requestId }] }]) {
      expect((await app.inject({ method: 'POST', url: '/api/v1/selections/batch', headers, payload })).statusCode).toBe(400);
    }
    // 任何一家写不进去，整组都不写。
    const before = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM selection_test_sink`;
    const failing = [{ ...items[0]!, requestId: randomUUID() }, { requestId: randomUUID(), shopId: randomUUID(), dishIds: [dish(1).id] }];
    expect((await app.inject({ method: 'POST', url: '/api/v1/selections/batch', headers, payload: { items: failing } })).statusCode).toBe(404);
    expect(await db.$queryRaw`SELECT count(*) AS n FROM selection_test_sink`).toEqual(before);

    expect((await app.inject({ method: 'DELETE', url: `/api/v1/candidates?groupId=${id}`, headers })).statusCode).toBe(204);
    expect((await app.inject({ url: `/api/v1/candidates?groupId=${id}`, headers })).json().data.total).toBe(0);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/candidate-groups/${id}`, headers })).statusCode).toBe(204);
    expect((await app.inject({ url: '/api/v1/candidate-groups', headers })).json().data.items.map((group: { name: string }) => group.name)).toEqual(['分组1']);
  } finally { await app.close(); }
});

test('the number of groups follows 个性化 groupLimit, and lowering it keeps existing groups', async () => {
  const { app, headers } = await openApi();
  try {
    const set = (groupLimit: unknown) => app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers, payload: { settings: { groupLimit } } });
    expect((await app.inject({ url: '/api/v1/me/settings', headers })).json().data.settings.groupLimit).toBe(DEFAULT_GROUP_LIMIT);
    for (const bad of [0, 11, 2.5, '3']) expect((await set(bad)).statusCode).toBe(400);
    expect((await set(2)).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/candidate-groups', headers })).json().data.limit).toBe(2);
    expect((await app.inject({ method: 'POST', url: '/api/v1/candidate-groups', headers, payload: {} })).statusCode).toBe(201);
    const full = await app.inject({ method: 'POST', url: '/api/v1/candidate-groups', headers, payload: {} });
    expect(full.statusCode).toBe(409);
    expect(full.json().error.code).toBe('CANDIDATE_GROUP_LIMIT_REACHED');
    expect((await set(1)).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/candidate-groups', headers })).json().data.items).toHaveLength(2);
  } finally { await app.close(); }
});

test('HTTP group order is an exact permutation of the session’s groups; moving preserves dishes and closes gaps', async () => {
  const { app, headers } = await openApi();
  try {
    const first = (await service.listGroups(userId)).items[0]!;
    const middle = await service.createGroup(userId);
    const last = await service.createGroup(userId);
    const foreign = (await service.listGroups(otherUser)).items[0]!;
    await service.deleteGroup(userId, middle.id);
    await service.add(userId, dish(0).id, last.id);
    await service.update(userId, dish(0).id, { quantity: 3 }, last.id);
    const order = (groupIds: string[]) => app.inject({ method: 'PUT', url: '/api/v1/candidate-groups/order', headers, payload: { groupIds } });
    for (const invalid of [[], [first.id, first.id.toUpperCase()], [last.id, 'bad-id']]) {
      expect((await order(invalid)).statusCode).toBe(400);
    }
    for (const stale of [[last.id], [last.id, foreign.id], [last.id, middle.id, first.id]]) {
      expect((await order(stale)).statusCode).toBe(409);
    }
    expect((await service.listGroups(userId)).items).toEqual([first, last]);
    expect((await service.listGroups(otherUser)).items).toEqual([foreign]);
    const saved = await order([last.id, first.id]);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.items).toMatchObject([{ id: last.id, position: 0 }, { id: first.id, position: 1 }]);
    expect((await service.listGroups(userId)).items).toEqual(saved.json().data.items);
    expect((await service.list(userId)).items).toMatchObject([{ groupId: last.id, quantity: 3 }]);
    expect((await service.createGroup(userId)).position).toBe(2);
  } finally { await app.close(); }
});
