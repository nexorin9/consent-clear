/**
 * API 路由测试 —— POST /api/analyze
 *
 * 测试风险分析端点的各种场景：文本输入、Session 输入、输入校验、错误处理
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Express } from "express";

const TEST_PORT = 18998;

let app: Express;
let server: ReturnType<Express["listen"]>;

beforeAll(async () => {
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

describe("POST /api/analyze — 输入校验", () => {
  it("缺少 text 和 sessionId 时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("同时提供 text 和 sessionId 时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "测试文本",
        sessionId: "some-session-id",
      }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("无效的 sessionId 返回 404", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "00000000-0000-0000-0000-000000000000",
      }),
    });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("SESSION_NOT_FOUND");
  });
});

describe("POST /api/analyze — 文本输入", () => {
  it("应该分析简单文本并返回风险条目", async () => {
    const text = `手术知情同意书

一、手术风险
1. 麻醉意外：麻醉药物可能引起过敏反应，严重者可导致呼吸心跳骤停。
2. 术中出血：手术过程中可能发生大出血，需要输血治疗。

二、并发症
可能发生术后感染，切口红肿渗液，需定期换药。

三、患者意见
同意手术，理解上述风险。`;

    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证数据结构
    expect(body.data.items).toBeInstanceOf(Array);
    expect(body.data.statistics).toBeDefined();
    expect(body.data.processingTimeMs).toBeGreaterThanOrEqual(0);

    // 验证至少有一条风险条目
    expect(body.data.items.length).toBeGreaterThanOrEqual(2);

    // 验证风险条目结构
    const item = body.data.items[0];
    expect(item).toHaveProperty("id");
    expect(item).toHaveProperty("category");
    expect(item).toHaveProperty("severity");
    expect(item).toHaveProperty("originalText");
    expect(item).toHaveProperty("confidence");
    expect(item.checked).toBe(false);

    // 验证统计字段存在
    expect(body.data.statistics.total).toBeGreaterThan(0);
    expect(body.data.statistics.bySeverity).toHaveProperty("HIGH");
    expect(body.data.statistics.bySeverity).toHaveProperty("MEDIUM");
    expect(body.data.statistics.bySeverity).toHaveProperty("LOW");
  });

  it("应该识别高危风险条目（含'死亡'关键词）", async () => {
    const text = "手术风险：术中可能发生大出血，严重时可导致死亡。";
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const body = await res.json();
    expect(body.data.items.length).toBeGreaterThanOrEqual(1);
    const item = body.data.items[0];
    expect(item.severity).toBe("HIGH");
  });

  it("空文本应返回空结果", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "" }),
    });
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.items).toHaveLength(0);
    expect(body.data.statistics.total).toBe(0);
  });

  it("纯空格文本应返回空结果", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   \n  \t  " }),
    });
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.items).toHaveLength(0);
  });
});

describe("POST /api/analyze — Session 输入", () => {
  it("应该使用前一步 parse 的 sessionId 进行分析", async () => {
    // Step 1: 先上传文件
    const content = `手术知情同意书

一、手术风险
麻醉意外可能引起过敏反应。

二、替代方案
保守治疗可暂行观察。`;

    const blob = new Blob([content], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "consent.txt");

    const parseRes = await fetch(
      `http://localhost:${TEST_PORT}/api/parse`,
      { method: "POST", body: formData },
    );
    const parseBody = await parseRes.json();
    const sessionId = parseBody.data.sessionId;

    // Step 2: 使用 sessionId 进行分析
    const analyzeRes = await fetch(
      `http://localhost:${TEST_PORT}/api/analyze`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      },
    );
    expect(analyzeRes.status).toBe(200);
    const analyzeBody = await analyzeRes.json();
    expect(analyzeBody.success).toBe(true);
    expect(analyzeBody.data.items.length).toBeGreaterThanOrEqual(2);
    expect(analyzeBody.data.statistics.total).toBeGreaterThanOrEqual(2);
  });
});
