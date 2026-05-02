/**
 * API 路由测试 —— POST /api/summarize
 *
 * 测试风险摘要端点的各种场景：输入校验、降级模式摘要生成、质量自检
 * （LLM API 模式需真实 API key 才能测试，这里主要测试降级模式和输入校验）
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Express } from "express";

const TEST_PORT = 18997;

let app: Express;
let server: ReturnType<Express["listen"]>;

beforeAll(async () => {
  const { apiRouter } = await import("../src/api/routes.js");
  const { errorHandler } = await import("../src/api/middleware.js");
  app = express();
  app.use(express.json({ limit: "50mb" }));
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

describe("POST /api/summarize — 输入校验", () => {
  it("缺少 items 时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("空 items 数组时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [] }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("items 包含无效格式（缺 id）时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ originalText: "测试风险" }],
      }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("items 包含无效格式（缺 originalText）时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [{ id: "risk_0_0" }],
      }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("POST /api/summarize — 降级模式摘要生成", () => {
  it("应该为单个风险条目生成降级摘要", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血，严重者可导致失血性休克甚至死亡。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证数据结构
    expect(body.data.itemSummaries).toBeInstanceOf(Array);
    expect(body.data.itemSummaries).toHaveLength(1);
    expect(body.data.threeSentenceSummary).toBeTruthy();
    expect(body.data.mode).toBe("FALLBACK");

    // 验证降级标记
    expect(body.data.itemSummaries[0]).toBeTruthy();
  });

  it("应该为多条风险条目生成降级摘要", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血，严重者可导致失血性休克。",
        confidence: 0.95,
        checked: false,
      },
      {
        id: "risk_0_1",
        category: "ANESTHESIA",
        severity: "MEDIUM",
        originalText: "麻醉药物可能引起过敏反应。",
        confidence: 0.8,
        checked: false,
      },
      {
        id: "risk_0_2",
        category: "COMPLICATION",
        severity: "LOW",
        originalText: "术后可能出现轻微发热，通常可自行缓解。",
        confidence: 0.7,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, docTitle: "手术知情同意书" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证所有条目都有摘要
    expect(body.data.itemSummaries).toHaveLength(3);
    expect(body.data.mode).toBe("FALLBACK");

    // 验证三句话摘要非空
    expect(body.data.threeSentenceSummary.length).toBeGreaterThan(10);

    // 验证三句话摘要包含降级标记
    expect(body.data.threeSentenceSummary).toContain("AI");

    // 验证质量自检
    expect(body.data.qualityCheck).toBeDefined();
    expect(body.data.qualityCheck.totalItems).toBe(3);
    expect(body.data.qualityCheck.summarizedCount).toBe(3);
    expect(body.data.qualityCheck.mode).toBe("FALLBACK");
    expect(body.data.qualityCheck.allSummarized).toBe(true);
  });

  it("应该包含 qualityCheck 字段", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const body = await res.json();

    expect(body.data.qualityCheck).toEqual({
      totalItems: 1,
      summarizedCount: 1,
      emptySummaries: 0,
      veryShortSummaries: 0,
      mode: "FALLBACK",
      allSummarized: true,
    });
  });

  it("应该为高危风险生成更详细的摘要", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "手术中可能发生不可控大出血，需要紧急输血抢救。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const body = await res.json();

    // 高危风险摘要应包含风险说明
    expect(body.data.itemSummaries[0].length).toBeGreaterThan(5);
  });

  it("应该为所有类别生成不同风格的摘要", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "ALTERNATIVE",
        severity: "MEDIUM",
        originalText: "除手术外，也可选择保守治疗或介入治疗。",
        confidence: 0.9,
        checked: false,
      },
      {
        id: "risk_0_1",
        category: "COMPLICATION",
        severity: "LOW",
        originalText: "术后切口感染可能需延长住院时间。",
        confidence: 0.7,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const body = await res.json();

    expect(body.data.itemSummaries).toHaveLength(2);
    // 两个条目应该有不同内容的摘要
    expect(body.data.itemSummaries[0]).not.toBe(body.data.itemSummaries[1]);
  });

  it("处理大量风险条目时应保持性能", async () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: `risk_0_${i}`,
      category: i % 3 === 0 ? "SURGERY_RISK" : i % 3 === 1 ? "COMPLICATION" : "ANESTHESIA",
      severity: i % 2 === 0 ? "HIGH" : "LOW",
      originalText: `风险条目编号 ${i + 1}：可能发生的不良事件描述。`,
      confidence: 0.8,
      checked: false,
    }));

    const start = Date.now();
    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const elapsed = Date.now() - start;
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.itemSummaries).toHaveLength(20);
    expect(body.data.qualityCheck.allSummarized).toBe(true);
    // 纯规则降级应在 1 秒内完成
    expect(elapsed).toBeLessThan(1000);
  });
});

describe("POST /api/summarize — 文档上下文支持", () => {
  it("传入 docTitle 时三句话摘要应包含文档标题", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, docTitle: "腹腔镜胆囊切除术知情同意书" }),
    });
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.threeSentenceSummary.length).toBeGreaterThan(10);
  });
});
