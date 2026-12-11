export const kinds = ['SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED'] as const;
export type RecordKind = (typeof kinds)[number];
export const uuid = { type: 'string', format: 'uuid' } as const;
const paging = {
  page: { type: 'integer', minimum: 1, default: 1 },
  pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
};
export const listQuery = (byShop: boolean) => ({
  type: 'object', additionalProperties: false,
  properties: { ...paging, kind: { type: 'string', enum: kinds }, ...(byShop ? { shopId: uuid } : {}) },
});
export const recordParams = {
  type: 'object', additionalProperties: false, required: ['id'], properties: { id: uuid },
};
export const patchBody = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    reason: { anyOf: [{ type: 'string', maxLength: 200 }, { type: 'null' }] },
    useForRecommendation: { type: 'boolean' },
  },
};

export interface RecordQuery {
  page?: number;
  pageSize?: number;
  kind?: RecordKind;
  shopId?: string;
}
