export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const notFound = () => new ApiError(404, 'NOT_FOUND', '记录或关联对象不存在');
export const invalid = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);
