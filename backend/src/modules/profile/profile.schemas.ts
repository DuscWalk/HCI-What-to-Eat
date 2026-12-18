import type { UserSetting } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../common/errors.js';

const tagLengthSchema = z.string().min(1).max(32);
const storedTagsSchema = z.array(tagLengthSchema.refine((tag) => tag === tag.trim())).max(20)
  .refine((tags) => new Set(tags).size === tags.length);

/** 与首页“帮我选”和菜品目录一致的 5 个标准口味。 */
export const TASTE_PRESETS = ['家常', '清淡', '香辣', '酸辣', '甜口'] as const;
/** Taste → how strongly to favour it, 0 (减少推荐) … 50 (默认强度) … 100 (增加推荐). Unlisted tastes count as 50. */
export const DEFAULT_TASTE_WEIGHT = 50;
const tasteWeightsSchema = z.record(
  tagLengthSchema.refine((tag) => tag === tag.trim()),
  z.number().int().min(0).max(100),
).refine((weights) => Object.keys(weights).length <= 20);
const preferencesObjectSchema = z.object({ tasteWeights: tasteWeightsSchema }).strict();

/**
 * Older rows kept an avoid list, which is no longer offered or used: it is dropped here and gone after the next save.
 * Rows saved before weights stored liked tastes as tasteTags (now 100) and less-liked ones as lessTasteTags (now 0).
 */
function upgradeStoredPreferences(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const { avoidTags: _retired, ...current } = raw as Record<string, unknown>;
  if ('tasteWeights' in current) return current;
  const { tasteTags, lessTasteTags = [], ...rest } = current;
  const liked = storedTagsSchema.safeParse(tasteTags);
  const less = storedTagsSchema.safeParse(lessTasteTags);
  // Anything malformed is left as is, so the strict schema rejects it instead of silently repairing it.
  if (!liked.success || !less.success || liked.data.some((tag) => less.data.includes(tag))) return raw;
  return { ...rest, tasteWeights: Object.fromEntries([
    ...liked.data.map((tag) => [tag, 100]), ...less.data.map((tag) => [tag, 0]),
  ]) };
}
const preferencesSchema = z.preprocess(upgradeStoredPreferences, preferencesObjectSchema);
const consentsSchema = z.object({ history: z.boolean(), taste: z.boolean(), healthGoal: z.boolean() }).strict();
/** 候选分组最多几个（个性化里设置）；candidateLimit 是每组最多几道菜。 */
export const GROUP_LIMIT_MAX = 10;
export const DEFAULT_GROUP_LIMIT = 5;
export const RECOMMENDATION_COUNT_MAX = 5;
const settingsObjectSchema = z.object({
  candidateLimit: z.number().int().min(1).max(20),
  groupLimit: z.number().int().min(1).max(GROUP_LIMIT_MAX),
  recommendationCount: z.number().int().min(1).max(RECOMMENDATION_COUNT_MAX),
  autoPopupAfterSeconds: z.number().int().min(10).max(3600).nullable(),
  showRandom: z.boolean(),
  candidateRetention: z.null(),
}).strict();
/** 2026-12-16 以前保存的设置没有 groupLimit，读取时补默认值，下次保存时写入。 */
const settingsSchema = z.preprocess((raw) => raw && typeof raw === 'object' && !Array.isArray(raw) && !('groupLimit' in raw)
  ? { ...raw, groupLimit: DEFAULT_GROUP_LIMIT } : raw, settingsObjectSchema);

const settingsDtoSchema = z.object({
  preferences: preferencesSchema,
  consents: consentsSchema,
  settings: settingsSchema,
}).strict();

export type SettingsDTO = z.infer<typeof settingsDtoSchema>;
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
export type SettingsResponseDTO = SettingsDTO & { derived?: DerivedTastePreferences };
export type SessionResponseDTO = { expiresAt: string };
export type SettingsPatchInput = { [K in keyof SettingsDTO]?: Partial<SettingsDTO[K]> };

export const DEFAULT_USER_SETTINGS: SettingsDTO = {
  preferences: { tasteWeights: {} },
  consents: { history: false, taste: false, healthGoal: false },
  settings: {
    candidateLimit: 5,
    groupLimit: DEFAULT_GROUP_LIMIT,
    recommendationCount: 3,
    autoPopupAfterSeconds: null,
    showRandom: true,
    candidateRetention: null,
  },
};

export const sessionBodySchema = z.object({}).strict();
export const accountCredentialsSchema = z.object({
  username: z.string().trim().min(2).max(24).regex(/^[\p{L}\p{N}_-]+$/u).transform(value => value.toLowerCase()),
  password: z.string().min(6).max(128),
}).strict();
export type AccountCredentials = z.infer<typeof accountCredentialsSchema>;

export const settingsPatchSchema = z.object({
  preferences: preferencesObjectSchema.partial().optional(),
  consents: consentsSchema.partial().optional(),
  settings: settingsObjectSchema.extend({ candidateRetention: z.unknown() }).partial().optional(),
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
