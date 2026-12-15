import type { UserSetting } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../common/errors.js';

const tagLengthSchema = z.string().min(1).max(32);
const storedTagsSchema = z.array(tagLengthSchema.refine((tag) => tag === tag.trim())).max(20)
  .refine((tags) => new Set(tags).size === tags.length);
const patchTagsSchema = z.array(z.string().trim().pipe(tagLengthSchema)).max(20)
  .transform((tags) => [...new Set(tags)]);

// tasteTags = 多来点, lessTasteTags = 少来点; a taste sits in at most one of them.
const tasteLevelsDisjoint = ({ tasteTags, lessTasteTags }: { tasteTags?: string[]; lessTasteTags?: string[] }) =>
  !tasteTags || !lessTasteTags || !tasteTags.some((tag) => lessTasteTags.includes(tag));
const preferencesObjectSchema = z.object({
  tasteTags: storedTagsSchema,
  // Rows written before three-level tastes have no lessTasteTags.
  lessTasteTags: storedTagsSchema.default([]),
  avoidTags: storedTagsSchema,
}).strict();
const preferencesSchema = preferencesObjectSchema.refine(tasteLevelsDisjoint);
const consentsSchema = z.object({ history: z.boolean(), taste: z.boolean(), healthGoal: z.boolean() }).strict();
const settingsSchema = z.object({
  candidateLimit: z.number().int().min(1).max(20),
  recommendationCount: z.number().int().min(1).max(5),
  autoPopupAfterSeconds: z.number().int().min(10).max(3600).nullable(),
  showRandom: z.boolean(),
  candidateRetention: z.null(),
}).strict();

const settingsDtoSchema = z.object({
  preferences: preferencesSchema,
  consents: consentsSchema,
  settings: settingsSchema,
}).strict();

export type SettingsDTO = z.infer<typeof settingsDtoSchema>;
export type SessionResponseDTO = { expiresAt: string };
export type SettingsPatchInput = { [K in keyof SettingsDTO]?: Partial<SettingsDTO[K]> };

export const DEFAULT_USER_SETTINGS: SettingsDTO = {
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

export const sessionBodySchema = z.object({}).strict();

export const settingsPatchSchema = z.object({
  preferences: preferencesObjectSchema
    .extend({ tasteTags: patchTagsSchema, lessTasteTags: patchTagsSchema, avoidTags: patchTagsSchema })
    .partial().refine(tasteLevelsDisjoint, { message: 'A taste cannot be both more and less.' }).optional(),
  consents: consentsSchema.partial().optional(),
  settings: settingsSchema.extend({ candidateRetention: z.unknown() }).partial().optional(),
}).strict().refine((patch) => Object.values(patch).some((group) =>
  group && Object.values(group).some((value) => value !== undefined),
), { message: 'At least one settings field is required.' }).transform(({ settings, ...patch }): SettingsPatchInput => {
  // Run the policy check only after the entire request passes structural validation.
  if (!settings) return patch;
  const { candidateRetention, ...otherSettings } = settings;
  if (candidateRetention !== undefined && candidateRetention !== null) {
    throw new AppError('CANDIDATE_POLICY_PENDING');
  }
  return { ...patch, settings: candidateRetention === null ? { ...otherSettings, candidateRetention } : otherSettings };
});

type StoredSettings = Pick<UserSetting, 'preferencesJson' | 'consentsJson' | 'settingsJson'>;

export function parseStoredSettings(row: StoredSettings): SettingsDTO {
  try {
    return settingsDtoSchema.parse({
      preferences: JSON.parse(row.preferencesJson),
      consents: JSON.parse(row.consentsJson),
      settings: JSON.parse(row.settingsJson),
    });
  } catch {
    throw new AppError('INTERNAL_ERROR');
  }
}

export function serializeSettings({ preferences, consents, settings }: SettingsDTO): StoredSettings {
  return {
    preferencesJson: JSON.stringify(preferences),
    consentsJson: JSON.stringify(consents),
    settingsJson: JSON.stringify(settings),
  };
}
