/**
 * Promotion and add-on dishes should stay available in the menu and candidate
 * list, but should not be used as standalone "help me choose" results.
 * Cheap ordinary sides remain eligible; price alone is not a reliable signal.
 */
export function randomEligibility(name: string, priceCents: number | null): boolean {
  if (priceCents !== null && priceCents <= 0) return false;
  const normalized = name.normalize('NFKC').replace(/\s+/g, '');
  return !(
    /收藏(?:礼|福利)/.test(normalized)
    || /点击上方.*收藏.*特价/.test(normalized)
    || /随机/.test(normalized)
    || /^【加量】/.test(normalized)
    || /加(?:1|一|2|二|3|三)(?:份|个)/.test(normalized)
    || /单点不送/.test(normalized)
    || /必点单品/.test(normalized)
  );
}
