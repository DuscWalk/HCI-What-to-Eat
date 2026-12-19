import { apiRequest } from './http';

export const GROUP_LIMIT_MAX = 10;
export const RECOMMENDATION_COUNT_MAX = 5;
export const DEFAULT_RECOMMENDATION_COUNT = 3;
export const tastePresets = ['家常', '清淡', '香辣', '酸辣', '甜口'];
export type DerivedTastePreferences = {
  /** 参与计算的有效点餐记录条数。 */
  historyRecordCount: number;
  /** 各饮食偏好的历史增量（0~15），未点过不代表不喜欢。 */
  historyDeltas: Record<string, number>;
  /** 合并手动滑块与历史偏移后的最终权重（0~100）。 */
  effectiveWeights: Record<string, number>;
  sources?: Record<string, string[]>;
  suggestions?: string[];
  unmatched?: string[];
};
export type SettingsDTO = {
  /** Taste → 0 (减少推荐) … 50 (默认强度) … 100 (增加推荐); a taste not listed is 50. */
  preferences: { tasteWeights: Record<string, number> };
  consents: { history: boolean; taste: boolean; healthGoal: boolean };
  settings: {
    candidateLimit: number;
    /** 最多几个候选分组，1..GROUP_LIMIT_MAX。 */
    groupLimit: number;
    recommendationCount: number;
    autoPopupAfterSeconds: number | null;
    showRandom: boolean;
    candidateRetention: null;
  };
  /** 开启历史记录授权且存在有效点餐记录时，由服务端实时派生。 */
  derived?: DerivedTastePreferences;
};

export type SettingsPatchInput = { [K in 'preferences' | 'consents' | 'settings']?: Partial<SettingsDTO[K]> };
export type SessionResponseDTO = { expiresAt: string };

export function fetchMySettings(signal?: AbortSignal): Promise<SettingsDTO> {
  return apiRequest<SettingsDTO>('/me/settings', { signal });
}

export function patchMySettings(patch: SettingsPatchInput): Promise<SettingsDTO> {
  return apiRequest<SettingsDTO>('/me/settings', { method: 'PATCH', body: patch });
}

export function clearCandidates(): Promise<void> {
  return apiRequest<void>('/candidates', { method: 'DELETE' });
}
