import { ApiError } from './api';

const messages: Record<string, string> = {
  SESSION_REQUIRED: '会话已失效，请刷新页面后重试。',
  ORIGIN_FORBIDDEN: '请求来源未获允许，请检查访问地址。',
  VALIDATION_ERROR: '输入内容有误，请检查后重试。',
  CANDIDATE_POLICY_PENDING: '候选保留规则暂未配置。',
  CANDIDATE_STATE_CONFLICT: '候选内容已更新，请刷新后重试。',
  CANDIDATE_LIMIT_REACHED: '当前分组已满。',
  CANDIDATE_GROUP_LIMIT_REACHED: '分组数量已达上限，请删除已有分组或前往个性化设置调整上限。',
  OFFER_NOT_SELECTABLE: '当前平台暂不支持下单。',
  PAYLOAD_TOO_LARGE: '提交的内容过大。',
  UNSUPPORTED_MEDIA_TYPE: '请求格式不受支持。',
  DATABASE_BUSY: '服务正忙，请稍后重试。',
  INTERNAL_ERROR: '服务异常，请稍后重试。',
};

export function requestMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '请稍后重试。';
  return Object.hasOwn(messages, error.code) ? messages[error.code] : error.message;
}
