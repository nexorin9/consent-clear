/**
 * API 中间件 — 统一错误处理、输入校验、敏感信息过滤
 *
 * 提供以下功能：
 *   AppError        — 可携带 HTTP 状态码和业务错误码的异常类
 *   asyncHandler    — 异步路由包装器，自动将 rejection 转发到 errorHandler
 *   errorHandler    — 全局错误处理中间件，输出标准化 JSON 错误响应
 *   validate        — 基于 zod schema 的请求体验证中间件
 *   sanitizeMessage — 敏感信息过滤（API key 等）
 *   errorResponse   — 标准错误响应体构建函数
 *   notFoundHandler — 404 兜底处理
 */

import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
  NextFunction as ExpressNextFunction,
} from "express";
import { z } from "zod";
import { getLogger } from "../logger.js";

// ===== AppError =====

/**
 * 带状态码和业务错误码的应用层异常
 *
 * 使用方式：
 *   throw new AppError(400, "MISSING_INPUT", "请提供待分析文本");
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    errorCode: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}

// ===== 标准错误响应体 =====

export interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** 构建标准化错误响应体 */
export function errorResponse(
  code: string,
  message: string,
  details?: unknown,
): ErrorResponseBody {
  return {
    success: false,
    error: { code, message, ...(details !== undefined ? { details } : {}) },
  };
}

// ===== Async Route Handler =====

/** 异步 Express 路由 handler 签名（宽松类型，兼容 Express 4/5 及不同 @types/express 版本） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AsyncRequestHandler = (req: any, res: any, next: any) => Promise<void>;

/**
 * 异步路由包装器
 *
 * 将 async 路由 handler 中抛出的异常自动转发给 next(err)，
 * 由 errorHandler 中间件统一处理。
 *
 * 使用方式：
 *   router.get("/path", asyncHandler(async (req, res) => { ... }));
 */
export function asyncHandler(fn: AsyncRequestHandler) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (req: any, res: any, next: any): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// ===== 敏感信息过滤 =====

const SENSITIVE_PATTERNS = [
  // API key 类
  /(api[_-]?key|apikey|secret|token)[=:]\s*\S+/gi,
  // OpenAI 风格 key
  /\b(sk-[A-Za-z0-9]{20,})\b/g,
  // xAI 风格 key
  /\b(xai-[A-Za-z0-9]{20,})\b/g,
  // 类 Base64 的长串（40+ 字符）
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/g,
];

/** 从字符串中过滤敏感信息（API key、secret 等） */
export function sanitizeErrorMessage(message: string): string {
  let sanitized = message;
  for (const pattern of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(pattern, "[REDACTED]");
  }
  return sanitized;
}

// ===== 全局错误处理中间件 =====

/**
 * 全局错误处理中间件（必须注册在所有路由之后）
 *
 * 处理链：
 *   AppError          → 按 statusCode + errorCode 返回
 *   MulterError       → 转换为 400/413 业务错误
 *   未预期错误        → 500 INTERNAL_ERROR（不向客户端暴露细节）
 */
export function errorHandler(
  err: Error,
  _req: ExpressRequest,
  res: ExpressResponse,
  _next: ExpressNextFunction,
): void {
  // 1. AppError — 已知业务异常
  if (err instanceof AppError) {
    res.status(err.statusCode).json(
      errorResponse(err.errorCode, sanitizeErrorMessage(err.message), err.details),
    );
    return;
  }

  // 2. Multer 文件上传错误
  if (err.name === "MulterError") {
    const multerErr = err as { code?: string; message?: string; field?: string };
    if (multerErr.code === "LIMIT_FILE_SIZE") {
      const maxMB = process.env.MAX_FILE_SIZE_MB || "50";
      res.status(413).json(
        errorResponse("FILE_TOO_LARGE", `文件大小超过限制（最大 ${maxMB} MB）`),
      );
      return;
    }
    res.status(400).json(
      errorResponse("UPLOAD_ERROR", sanitizeErrorMessage(multerErr.message || "文件上传错误")),
    );
    return;
  }

  // 3. 未预期错误 — 不向客户端暴露详细信息
  getLogger().error({ err, event: "unexpected_error" }, "未预期的错误: " + (err.message || String(err)));
  res.status(500).json(
    errorResponse("INTERNAL_ERROR", "服务器内部错误"),
  );
}

// ===== 404 处理 =====

/**
 * 404 未找到中间件
 */
export function notFoundHandler(
  _req: ExpressRequest,
  res: ExpressResponse,
): void {
  res.status(404).json(errorResponse("NOT_FOUND", "请求的资源不存在"));
}

// ===== Zod 校验 Schema =====

/** POST /api/analyze 请求体验证 */
export const analyzeSchema = z
  .object({
    text: z.string().optional(),
    sessionId: z.string().optional(),
  })
  .refine(
    (data) => data.text !== undefined || data.sessionId !== undefined,
    { message: '请提供待分析文本（text）或上一环节的会话 ID（sessionId）' },
  )
  .refine(
    (data) => !(data.text !== undefined && data.sessionId !== undefined),
    { message: '请提供 text 或 sessionId，不要同时提供' },
  );

/** POST /api/summarize 请求体验证 */
export const summarizeSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1, { message: "风险条目 id 不能为空" }),
        originalText: z.string().min(1, { message: "风险条目 originalText 不能为空" }),
      }).passthrough(),
    )
    .min(1, { message: "风险条目列表不能为空" }),
  docTitle: z.string().optional(),
});

/** POST /api/render 请求体验证 */
export const renderSchema = z.object({
  items: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, { message: "风险条目列表不能为空" }),
  summary: z.record(z.string(), z.unknown()).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  title: z.string().optional(),
  generatePdf: z.boolean().optional(),
  patientName: z.string().optional(),
  department: z.string().optional(),
  date: z.string().optional(),
});

// ===== 校验中间件工厂 =====

/**
 * 基于 zod schema 的请求体验证中间件
 *
 * 使用方式：
 *   router.post("/path", validate(analyzeSchema), handler);
 *
 * 验证失败时自动抛出 AppError(400, "VALIDATION_ERROR", ...)。
 */
export function validate(schema: z.ZodSchema) {
  return (
    req: ExpressRequest,
    _res: ExpressResponse,
    next: ExpressNextFunction,
  ): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        firstIssue.message,
        result.error.issues.map((e) => ({
          path: String(e.path.join(".")),
          message: e.message,
          code: e.code,
        })),
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (req as any).body = result.data;
    next();
  };
}
