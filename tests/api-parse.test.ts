/**
 * API 路由测试
 *
 * 测试 POST /api/parse 端点：文件上传、格式校验、错误处理
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Express } from "express";

const TEST_PORT = 18999;

let app: Express;
let server: ReturnType<Express["listen"]>;

beforeAll(async () => {
  // 动态导入避免 TypeScript 模块解析问题
  const { apiRouter } = await import("../src/api/routes.js");
  const { errorHandler } = await import("../src/api/middleware.js");
  app = express();
  app.use(express.json());
  app.use("/api", apiRouter);
  app.use(errorHandler);

  return new Promise<void>((resolve) => {
    server = app.listen(TEST_PORT, resolve);
  });
});

afterAll(() => {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe("POST /api/parse", () => {
  it("应该拒绝没有文件的请求", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("NO_FILE");
  });

  it("应该解析 TXT 格式知情同意书", async () => {
    const content = `手术知情同意书

患者姓名：张三

一、手术风险
1. 麻醉意外：麻醉药物可能引起过敏反应。
2. 术中出血：可能发生大出血。

二、替代方案
保守治疗可暂行观察。

三、患者意见
同意手术。`;

    const blob = new Blob([content], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "consent.txt");

    const res = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
      body: formData,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.form.title).toBe("手术知情同意书");
    expect(body.data.fileType).toBe("TXT");
    expect(body.data.sessionId).toBeDefined();
    expect(body.data.sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(body.data.form.sections.length).toBeGreaterThanOrEqual(3);
  });

  it("应该返回 sessionId 用于后续 API 调用", async () => {
    const blob = new Blob(["测试内容"], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "test.txt");

    const res = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
      body: formData,
    });
    const body = await res.json();
    expect(body.data.sessionId).toBeDefined();
    expect(typeof body.data.sessionId).toBe("string");
  });

  it("应该记录解析耗时（毫秒）", async () => {
    const blob = new Blob(["测试内容"], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "test.txt");

    const res = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
      body: formData,
    });
    const body = await res.json();
    expect(typeof body.data.parsingTimeMs).toBe("number");
    expect(body.data.parsingTimeMs).toBeGreaterThanOrEqual(0);
  });
});
