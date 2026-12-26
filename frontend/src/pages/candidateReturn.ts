import type { OfferSort, PlatformFilter } from './groupPlan';

type CandidateReturn = {
  groupId: string;
  platform: PlatformFilter;
  sort: OfferSort;
  drawnKey: string | null;
  scrollTop: number;
  dialogScrollTop: number;
};

// 只跟随当前账号的候选页历史项。切换主页面时 rememberMainTab 会自然清除它。
// 不保存地址和菜品详情；后退时根据重新加载的候选和平台门店 ID 生成链接。
export function readCandidateReturn(accountId?: string): CandidateReturn | undefined {
  try {
    const tab = window.history.state?.wteTab;
    if (!accountId || tab?.accountId !== accountId || tab.tab !== 'candidates') return;
    const view = tab.candidateReturn;
    if (typeof view?.groupId === 'string' && ['ALL', 'MEITUAN', 'ELEME'].includes(view.platform) && ['ETA', 'PRICE'].includes(view.sort)
      && (view.drawnKey === null || typeof view.drawnKey === 'string')
      && Number.isFinite(view.scrollTop) && Number.isFinite(view.dialogScrollTop)) return view;
  } catch { /* 历史记录受限时仍可正常加载候选。 */ }
}

export function rememberCandidateReturn(accountId: string | undefined, view: CandidateReturn) {
  try {
    const state = window.history.state;
    const tab = state?.wteTab;
    if (!accountId || tab?.accountId !== accountId || tab.tab !== 'candidates') return;
    window.history.replaceState({ ...state, wteTab: { ...tab, candidateReturn: view } }, '');
  } catch { /* 历史记录受限时仍可前往店铺。 */ }
}

export function forgetCandidateReturn() {
  try {
    const state = window.history.state;
    if (!state?.wteTab?.candidateReturn) return;
    const { candidateReturn: _, ...tab } = state.wteTab;
    window.history.replaceState({ ...state, wteTab: tab }, '');
  } catch { /* 历史记录受限时无需清理。 */ }
}
