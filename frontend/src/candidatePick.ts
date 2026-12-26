// 当前选定的一家。按账号存在本机，切换主页面、刷新或从店铺返回后仍在；过了这一餐自动失效。
export type PickedOffer = { key: string; recordId: string; at: number };
type StoredPick = { accountId: string; picked: PickedOffer | null; requestIds: [string, string][] };

const PICK_KEY = 'wte.candidatePick';
const PICK_TTL_MS = 4 * 60 * 60 * 1000;

export const isCurrentPick = (picked: PickedOffer | null): picked is PickedOffer =>
  picked !== null && Math.abs(Date.now() - picked.at) < PICK_TTL_MS;

function read(): StoredPick | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null');
    const picked = value?.picked;
    if (typeof value?.accountId === 'string' && Array.isArray(value.requestIds)
      && value.requestIds.every((entry: unknown) => Array.isArray(entry) && entry.length === 2 && entry.every(item => typeof item === 'string'))
      && typeof picked?.key === 'string' && typeof picked.recordId === 'string' && Number.isFinite(picked.at)) return value;
  } catch { /* 存储受限或内容损坏时按未选定处理。 */ }
}

export function readPick(accountId?: string) {
  const stored = read();
  return stored && stored.accountId === accountId && isCurrentPick(stored.picked) ? stored : undefined;
}

export function savePick(accountId: string | undefined, picked: PickedOffer | null, requestIds: [string, string][]) {
  if (!accountId) return;
  try {
    if (picked) localStorage.setItem(PICK_KEY, JSON.stringify({ accountId, picked, requestIds }));
    else localStorage.removeItem(PICK_KEY);
  } catch { /* 存不下时只在当前页面保留。 */ }
}

/** 在记录页删除了选定的那条记录，候选页随之恢复“选定”。 */
export function forgetPickedRecord(recordId: string) {
  if (read()?.picked?.recordId === recordId) {
    try { localStorage.removeItem(PICK_KEY); } catch { /* 存储受限。 */ }
  }
}
