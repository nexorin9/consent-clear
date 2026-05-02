/**
 * 中间件单元测试 —— AppError、sanitizeErrorMessage、errorHandler、validate、schemas
 *
 * 测试统一错误处理和输入验证中间件的各组件。
 */

import { describe, it, expect } from "vitest";
import {
  AppError,
  errorResponse,
  sanitizeErrorMessage,
  analyzeSchema,
  summarizeSchema,
  renderSchema,
} from "../src/api/middleware.js";

// ===== AppError =====

describe("AppError", () => {
  it("应该正确创建错误实例", () => {
    const err = new AppError(400, "MISSING_INPUT", "请输入文本");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.errorCode).toBe("MISSING_INPUT");
    expect(err.message).toBe("请输入文本");
    expect(err.name).toBe("AppError");
  });

  it("应该支持携带 details 字段", () => {
    const details = { field: "text", type: "string" };
    const err = new AppError(422, "INVALID_FORMAT", "格式错误", details);
    expect(err.details).toEqual(details);
  });

  it("应该支持不同 HTTP 状态码", () => {
    expect(new AppError(404, "NOT_FOUND", "").statusCode).toBe(404);
    expect(new AppError(413, "TOO_LARGE", "").statusCode).toBe(413);
    expect(new AppError(503, "UNAVAILABLE", "").statusCode).toBe(503);
  });
});

// ===== errorResponse =====

describe("errorResponse", () => {
  it("应该返回标准错误响应格式", () => {
    const resp = errorResponse("NOT_FOUND", "资源不存在");
    expect(resp.success).toBe(false);
    expect(resp.error.code).toBe("NOT_FOUND");
    expect(resp.error.message).toBe("资源不存在");
    expect(resp.error.details).toBeUndefined();
  });

  it("应该可选携带 details", () => {
    const resp = errorResponse("ERROR", "错误", { extra: "info" });
    expect(resp.error.details).toEqual({ extra: "info" });
  });
});

// ===== sanitizeErrorMessage =====

describe("sanitizeErrorMessage", () => {
  it("应该过滤 sk- 开头的 OpenAI API key", () => {
    const msg = 'API key sk-abc123def456ghi789jklmnop123 is invalid';
    expect(sanitizeErrorMessage(msg)).not.toContain("sk-abc123def456ghi789jklmnop123");
    expect(sanitizeErrorMessage(msg)).toContain("[REDACTED]");
  });

  it("应该过滤 xai- 开头的 API key", () => {
    const msg = 'key=xai-test123456789012345678901234';
    const sanitized = sanitizeErrorMessage(msg);
    expect(sanitized).toContain("[REDACTED]");
    expect(sanitized).not.toContain("xai-test123456789012345678901234");
  });

  it("应该过滤 api_key 参数", () => {
    const msg = 'api_key=sk-test1234567890abcdef';
    const sanitized = sanitizeErrorMessage(msg);
    expect(sanitized).toContain("[REDACTED]");
  });

  it("不应该过滤普通文本", () => {
    const msg = "这是一条普通错误消息，不含敏感信息";
    expect(sanitizeErrorMessage(msg)).toBe(msg);
  });

  it("应该处理空字符串", () => {
    expect(sanitizeErrorMessage("")).toBe("");
  });

  it("应该处理短的 Base64 串（不触发误过滤）", () => {
    const msg = "abc123"; // 短于 40 字符，不应被过滤
    expect(sanitizeErrorMessage(msg)).toBe(msg);
  });
});

// ===== Zod Schemas: analyzeSchema =====

describe("analyzeSchema", () => {
  it("应该通过 text 有效负载", () => {
    const result = analyzeSchema.safeParse({ text: "手术风险说明" });
    expect(result.success).toBe(true);
  });

  it("应该通过 sessionId 有效负载", () => {
    const result = analyzeSchema.safeParse({ sessionId: "abc-123" });
    expect(result.success).toBe(true);
  });

  it("应该拒绝空负载", () => {
    const result = analyzeSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("应该拒绝同时提供 text 和 sessionId", () => {
    const result = analyzeSchema.safeParse({
      text: "测试",
      sessionId: "abc-123",
    });
    expect(result.success).toBe(false);
  });
});

// ===== Zod Schemas: summarizeSchema =====

describe("summarizeSchema", () => {
  it("应该通过有效的 items 负载", () => {
    const result = summarizeSchema.safeParse({
      items: [
        { id: "risk_0", originalText: "术中可能发生大出血" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("应该拒绝缺少 items", () => {
    const result = summarizeSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("应该拒绝空 items 数组", () => {
    const result = summarizeSchema.safeParse({ items: [] });
    expect(result.success).toBe(false);
  });

  it("应该拒绝缺少 id 的条目", () => {
    const result = summarizeSchema.safeParse({
      items: [{ originalText: "风险描述" }],
    });
    expect(result.success).toBe(false);
  });

  it("应该拒绝缺少 originalText 的条目", () => {
    const result = summarizeSchema.safeParse({
      items: [{ id: "risk_0" }],
    });
    expect(result.success).toBe(false);
  });

  it("应该通过带 docTitle 的负载", () => {
    const result = summarizeSchema.safeParse({
      items: [{ id: "risk_0", originalText: "测试风险" }],
      docTitle: "手术知情同意书",
    });
    expect(result.success).toBe(true);
  });
});

// ===== Zod Schemas: renderSchema =====

describe("renderSchema", () => {
  it("应该通过有效的 items 负载", () => {
    const result = renderSchema.safeParse({
      items: [{ id: "risk_0", originalText: "测试" }],
    });
    expect(result.success).toBe(true);
  });

  it("应该拒绝缺少 items", () => {
    const result = renderSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("应该拒绝空 items 数组", () => {
    const result = renderSchema.safeParse({ items: [] });
    expect(result.success).toBe(false);
  });

  it("应该通过可选的扩展字段", () => {
    const result = renderSchema.safeParse({
      items: [{ id: "risk_0" }],
      title: "测试卡片",
      generatePdf: false,
      patientName: "张三",
      department: "普外科",
      date: "2026-05-02",
    });
    expect(result.success).toBe(true);
  });
});
