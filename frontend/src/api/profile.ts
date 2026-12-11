import { apiRequest } from './http';

export type SettingsDTO = {
  preferences: { tasteTags: string[]; avoidTags: string[] };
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
