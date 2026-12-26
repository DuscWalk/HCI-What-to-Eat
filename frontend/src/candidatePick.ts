// 当前选定的一家。按账号存在本机，切换主页面、刷新或从店铺返回后仍在；过了这一餐自动失效。
export type PickedOffer = { key: string; recordId: string; at: number };

const PICK_KEY = 'wte.candidatePick';
const PICK_TTL_MS = 4 * 60 * 60 * 1000;
const keyFor = (accountId: string) => `${PICK_KEY}.${accountId}`;

export const isCurrentPick = (picked: PickedOffer | null): picked is PickedOffer =>
  picked !== null && Math.abs(Date.now() - picked.at) < PICK_TTL_MS;

export function readPick(accountId?: string): PickedOffer | null {
  if (!accountId) return null;
  try {
    const picked = JSON.parse(localStorage.getItem(keyFor(accountId)) ?? 'null');
    if (typeof picked?.key === 'string' && typeof picked.recordId === 'string' && Number.isFinite(picked.at)
      && isCurrentPick(picked)) return picked;
  } catch { /* 存储受限或内容损坏时按未选定处理。 */ }
  return null;
}

export function savePick(accountId: string | undefined, picked: PickedOffer | null) {
  if (!accountId) return;
  try {
    if (picked) localStorage.setItem(keyFor(accountId), JSON.stringify(picked));
    else localStorage.removeItem(keyFor(accountId));
  } catch { /* 存不下时只在当前页面保留。 */ }
}

/** 在记录页删除了选定的那条记录，候选页随之恢复“选定”。 */
export function forgetPickedRecord(accountId: string | undefined, recordId: string) {
  if (accountId && readPick(accountId)?.recordId === recordId) savePick(accountId, null);
}
