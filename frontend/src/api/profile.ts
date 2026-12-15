import { apiRequest } from './http';

export type SettingsDTO = {
  /** tasteTags = 多来点, lessTasteTags = 少来点; tastes in neither list stay 默认. */
  preferences: { tasteTags: string[]; lessTasteTags: string[]; avoidTags: string[] };
  consents: { history: boolean; taste: boolean; healthGoal: boolean };
  settings: {
    candidateLimit: number;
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
