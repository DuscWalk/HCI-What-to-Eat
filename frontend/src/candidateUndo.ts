import { useState, useSyncExternalStore } from 'react';
import { ApiError } from './api';
import { restoreCandidate } from './api/candidates';

/** 一次移除：哪个分组的哪道菜。首页候选面板和候选页共用同一份记录。 */
export type Removal = { groupId: string; dishId: string; name: string };
type Key = { groupId: string; dishId: string };

// 只记本次访问里逐道移走的菜，按先后排；清空和替换不进来。
let removals: readonly Removal[] = [];
const listeners = new Set<() => void>();
const same = (a: Key, b: Key) => a.groupId === b.groupId && a.dishId === b.dishId;
function set(next: readonly Removal[]) {
  removals = next;
  listeners.forEach(listener => listener());
}

export function recordRemoval(removal: Removal) {
  set([...removals.filter(item => !same(item, removal)), removal]);
}
export function forgetRemoval(target: Key) {
  set(removals.filter(item => !same(item, target)));
}
// 分组页和首页共用写入屏障，防止切换页面、撤销或清空时读回正在移除的菜。
const deleting = new Set<Promise<void>>();
export async function settleRemovals() {
  await Promise.allSettled(deleting);
}

/** 仅隐藏正在移除的行，保留原位置和其他菜的后续修改。撤销顺序按点击而非响应排序。 */
export function useDishRemoval() {
  const [pending, setPending] = useState<Removal[]>([]);
  async function removeNow(removal: Removal, write: () => Promise<void>) {
    setPending(previous => [...previous, removal]);
    recordRemoval(removal);
    const task = write();
    deleting.add(task);
    try { await task; }
    catch (error) { forgetRemoval(removal); throw error; }
    finally {
      deleting.delete(task);
      setPending(previous => previous.filter(row => row !== removal));
    }
  }
  return { pending, removeNow };
}

/** 清空或删除一组后，这组之前的移除不再撤销。 */
export function forgetGroupRemovals(groupId: string) {
  set(removals.filter(item => item.groupId !== groupId));
}
export function resetRemovals() {
  set([]);
}

export function useRemovals() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => removals);
}

/** 当前分组里最近一次、还没被重新加回来的移除。 */
export function lastRemoval(list: readonly Removal[], groupId: string | undefined, present: (dishId: string) => boolean) {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i]!;
    if (item.groupId === groupId && !present(item.dishId)) return item;
  }
  return undefined;
}

/** 调服务器恢复；分组没了或这道菜已不能恢复时，从记录里去掉，失败原因照常抛出。 */
export async function restoreRemoval(removal: Removal) {
  // 点击撤销时删除可能仍在请求中；删除失败已原位恢复，不重复发恢复请求。
  if (!removals.includes(removal)) return;
  try {
    await restoreCandidate(removal.dishId, removal.groupId);
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'NOT_FOUND' || error.code === 'CANDIDATE_STATE_CONFLICT')) forgetRemoval(removal);
    throw error;
  }
  forgetRemoval(removal);
}
