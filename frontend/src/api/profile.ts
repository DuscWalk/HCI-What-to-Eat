import { apiRequest } from './http';

export const GROUP_LIMIT_MAX = 10;
export const RECOMMENDATION_COUNT_MAX = 5;
export const DEFAULT_RECOMMENDATION_COUNT = 3;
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
};

export type SettingsPatchInput = { [K in keyof SettingsDTO]?: Partial<SettingsDTO[K]> };
export type SessionResponseDTO = { expiresAt: string };

export function fetchMySettings(): Promise<SettingsDTO> {
  return apiRequest<SettingsDTO>('/me/settings');
}

export function patchMySettings(patch: SettingsPatchInput): Promise<SettingsDTO> {
  return apiRequest<SettingsDTO>('/me/settings', { method: 'PATCH', body: patch });
}

export function clearCandidates(): Promise<void> {
  return apiRequest<void>('/candidates', { method: 'DELETE' });
}
