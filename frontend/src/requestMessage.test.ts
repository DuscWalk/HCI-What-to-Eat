// @vitest-environment node
import { expect, it } from 'vitest';
import { ApiError } from './api';
import { requestMessage } from './requestMessage';

it('shows Chinese messages for candidate policy and request format errors', () => {
  const errors = [
    new ApiError(409, 'CANDIDATE_POLICY_PENDING', 'The candidate policy is not configured.'),
    new ApiError(409, 'CANDIDATE_STATE_CONFLICT', 'The candidate is not in the required state.'),
    new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body exceeds 64 KiB.'),
    new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.'),
  ];

  expect(errors.map(requestMessage)).toEqual([
    '候选保留规则暂未配置。',
    '候选内容已更新，请刷新后重试。',
    '提交的内容过大。',
    '请求格式不受支持。',
  ]);
});
