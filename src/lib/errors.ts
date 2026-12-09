export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(400, "BAD_REQUEST", message, details);
  }

  static unauthorized(message = "يجب تسجيل الدخول للمتابعة") {
    return new AppError(401, "UNAUTHORIZED", message);
  }

  static forbidden(message = "لا تملك صلاحية تنفيذ هذا الإجراء") {
    return new AppError(403, "FORBIDDEN", message);
  }

  static notFound(message = "العنصر غير موجود") {
    return new AppError(404, "NOT_FOUND", message);
  }

  static conflict(message: string, details?: unknown) {
    return new AppError(409, "CONFLICT", message, details);
  }

  static tooManyRequests(message = "محاولات كثيرة، حاول لاحقاً") {
    return new AppError(429, "TOO_MANY_REQUESTS", message);
  }
}
