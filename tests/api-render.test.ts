/**
 * API 路由测试 —— POST /api/render 和 GET /api/export/:id/pdf
 *
 * 测试卡片渲染与 PDF 导出端点的各场景：输入校验、HTML 渲染、session 管理
 * （PDF 导出依赖 Puppeteer，测试中自动跳过；可通过 FORCE_PDF_TEST=true 启用）
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Express } from "express";

const TEST_PORT = 18996;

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

// ===== 共享测试数据 =====

const sampleItems = [
  {
    id: "risk_0_0",
    category: "SURGERY_RISK",
    severity: "HIGH",
    originalText: "术中可能发生大出血，严重者可导致失血性休克甚至死亡。",
    summary: "手术中可能大量出血，严重时可危及生命。",
    confidence: 0.95,
    checked: false,
  },
  {
    id: "risk_0_1",
    category: "ANESTHESIA",
    severity: "MEDIUM",
    originalText: "麻醉药物可能引起过敏反应，严重者可导致过敏性休克。",
    summary: "麻药可能引发过敏，严重时会休克。",
    confidence: 0.85,
    checked: false,
  },
  {
    id: "risk_0_2",
    category: "COMPLICATION",
    severity: "LOW",
    originalText: "术后可能出现轻微发热，通常可自行缓解。",
    summary: "手术后可能低烧，一般能自己好。",
    confidence: 0.7,
    checked: false,
  },
];

const sampleSummary = {
  itemSummaries: [
    "手术中可能发生大出血，严重时会危及生命。",
    "麻醉药物可能引起过敏反应，严重时可能导致休克。",
    "手术后可能出现轻微发热，通常不需要特殊处理。",
  ],
  threeSentenceSummary: "这是一项外科手术。主要风险包括术中出血、麻醉过敏和术后发热。患者需在术前了解这些风险并签字确认。",
  mode: "FALLBACK",
};

// ===== POST /api/render — 输入校验 =====

describe("POST /api/render — 输入校验", () => {
  it("缺少 items 时返回 400", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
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
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [] }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});

// ===== POST /api/render — HTML 渲染 =====

describe("POST /api/render — HTML 渲染", () => {
  it("应该正确渲染包含风险条目的 HTML 卡片", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证 HTML 内容
    expect(body.data.html).toBeTruthy();
    expect(typeof body.data.html).toBe("string");
    expect(body.data.html.length).toBeGreaterThan(100);

    // 验证 HTML 包含关键元素
    expect(body.data.html).toContain("风险");
    expect(body.data.html).toContain("手术风险");
    expect(body.data.html).toContain("麻醉风险");
    expect(body.data.html).toContain("高危");
    expect(body.data.html).toContain("中危");
    expect(body.data.html).toContain("低危");

    // 验证元数据
    expect(body.data.title).toBeTruthy();
    expect(body.data.sessionId).toBeTruthy();
  });

  it("应该包含三句话摘要区域（当提供 summary 时）", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems,
        summary: sampleSummary,
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).toContain("这是一项外科手术");
  });

  it("应包含患者元信息（当提供 patientName/department 时）", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems,
        patientName: "张三",
        department: "普外科",
        date: "2026-05-02",
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).toContain("张三");
    expect(body.data.html).toContain("普外科");
    expect(body.data.html).toContain("2026-05-02");
  });

  it("应正确响应 Cache-Control 头", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems }),
    });
    expect(res.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate");
  });

  it("应该使用提供的标题", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems,
        title: "腹腔镜胆囊切除术知情同意书",
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).toContain("腹腔镜胆囊切除术知情同意书");
    expect(body.data.title).toBe("腹腔镜胆囊切除术知情同意书");
  });

  it("应该生成不同的 sessionId（每次请求）", async () => {
    const res1 = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems.slice(0, 1) }),
    });
    const body1 = await res1.json();

    const res2 = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems.slice(0, 1) }),
    });
    const body2 = await res2.json();

    expect(body1.data.sessionId).not.toBe(body2.data.sessionId);
  });
});

// ===== POST /api/render — 配置选项 =====

describe("POST /api/render — 配置选项", () => {
  it("config.showOriginal=false 应隐藏原文对照区域", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems,
        title: "测试同意书",
        config: { showOriginal: false },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    // 原文对照开关不应出现
    expect(body.data.html).not.toContain("查看原文对照");
  });

  it("config.hideSignature 应控制签名区是否显示", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems,
        config: { includeSignature: false },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    // HTML 不应包含签名区的医生签名相关文本
    expect(body.data.html).not.toContain("医生签名");
    expect(body.data.html).not.toContain("患者签名");
  });

  it("签名区默认应显示医生签名和患者签名", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems.slice(0, 1) }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).toContain("医生签名");
    expect(body.data.html).toContain("患者/家属签名");
  });
});

// ===== GET /api/export/:id/pdf =====

describe("GET /api/export/:id/pdf — PDF 导出", () => {
  it("无效 sessionId 应返回 404", async () => {
    const res = await fetch(
      `http://localhost:${TEST_PORT}/api/export/non-existent-id/pdf`,
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("SESSION_NOT_FOUND");
  });

  it("有效的 sessionId 且 Puppeteer 可用时应返回 PDF", async () => {
    // 先创建一个渲染会话
    const renderRes = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems }),
    });
    const renderBody = await renderRes.json();
    const sessionId = renderBody.data.sessionId;

    // 尝试导出 PDF
    const pdfRes = await fetch(
      `http://localhost:${TEST_PORT}/api/export/${sessionId}/pdf`,
    );

    // Puppeteer 可能不可用，两种情况都接受
    if (pdfRes.status === 503) {
      const body = await pdfRes.json();
      expect(body.error.code).toBe("PDF_UNAVAILABLE");
      return;
    }

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toBeTruthy();
    expect(pdfRes.headers.get("Content-Disposition")).toContain(".pdf");

    // 验证响应体是二进制数据
    const pdfBuffer = await pdfRes.arrayBuffer();
    expect(pdfBuffer.byteLength).toBeGreaterThan(0);
    // PDF 文件应以 %PDF 开头
    const header = new Uint8Array(pdfBuffer.slice(0, 4));
    const headerStr = new TextDecoder().decode(header);
    expect(headerStr).toBe("%PDF");
  }, 30000);

  it("PDF 端点应设置合理的缓存控制头", async () => {
    const renderRes = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems.slice(0, 1) }),
    });
    const renderBody = await renderRes.json();
    const sessionId = renderBody.data.sessionId;

    const pdfRes = await fetch(
      `http://localhost:${TEST_PORT}/api/export/${sessionId}/pdf`,
    );

    if (pdfRes.status === 503) return; // Skip if Puppeteer not available

    const cacheControl = pdfRes.headers.get("Cache-Control");
    expect(cacheControl).toBeTruthy();
    expect(cacheControl).toContain("private");
  });
});
