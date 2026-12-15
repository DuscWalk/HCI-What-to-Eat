import type { SettingsDTO } from '../api';

export const defaultSettings: SettingsDTO = {
  preferences: { tasteTags: [], lessTasteTags: [], avoidTags: [] },
  consents: { history: false, taste: false, healthGoal: false },
  settings: {
    candidateLimit: 5,
    recommendationCount: 3,
    autoPopupAfterSeconds: null,
    showRandom: true,
    candidateRetention: null,
  },
};
