import { ApiError } from './api';

const messages: Record<string, string> = {
  SESSION_REQUIRED: '会话已失效，请刷新页面后重试。',
  ORIGIN_FORBIDDEN: '请求来源未获允许，请检查访问地址。',
  VALIDATION_ERROR: '提交的内容不符合要求，请检查后重试。',
  CANDIDATE_POLICY_PENDING: '候选保留规则暂未配置。',
  CANDIDATE_STATE_CONFLICT: '候选已经变了，刷新后再试。',
  CANDIDATE_LIMIT_REACHED: '这组候选已满。',
  CANDIDATE_GROUP_LIMIT_REACHED: '分组数已到上限。删掉一个分组，或在个性化里调高分组上限。',
  OFFER_NOT_SELECTABLE: '这个平台暂时不能下单。',
  PAYLOAD_TOO_LARGE: '提交的内容过大。',
  UNSUPPORTED_MEDIA_TYPE: '请求格式不受支持。',
  DATABASE_BUSY: '服务正忙，请稍后重试。',
  INTERNAL_ERROR: '服务暂时出错，请稍后重试。',
};

export function requestMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '请稍后重试。';
  return Object.hasOwn(messages, error.code) ? messages[error.code] : error.message;
}
