/**
 * 端到端集成测试
 *
 * 测试从文件上传到卡片导出的完整流程（API 模式 + CLI 模式）
 *
 * 测试流程：
 *   1. 上传示例知情同意书 → 验证解析正确性
 *   2. 调用分析 API → 验证风险分类和标记
 *   3. 调用摘要 API → 验证摘要生成
 *   4. 调用渲染 API → 验证 HTML 卡片生成
 *   5. 导出 PDF → 验证文件可打开且内容完整
 *   6. CLI 模式 parse 命令
 *   7. CLI 模式 render 命令
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Express } from "express";
import { execSync } from "node:child_process";
import { existsSync, unlinkSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TEST_PORT = 18995;
const PROJECT_ROOT = resolve(import.meta.dirname, "..");

let app: Express;
let server: ReturnType<Express["listen"]>;

// ===== 设置与清理 =====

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

// ===== 1. 上传解析 =====

describe("Step 1: 上传知情同意书 → 解析", () => {
  it("应该上传 TXT 并正确解析为结构化表单", async () => {
    const content = `手术知情同意书

患者姓名：张三
性别：男
年龄：45岁

一、手术名称
腹腔镜胆囊切除术

二、手术风险
1. 麻醉意外：麻醉药物可能引起过敏反应、呼吸心跳骤停等严重并发症。
2. 术中出血：手术过程中可能发生大出血，需要输血治疗。
3. 术后感染：手术后可能发生切口感染。

三、替代方案
保守治疗可暂行观察。

四、患者意见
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

    // 验证基本结构
    expect(body.data.form.title).toBe("手术知情同意书");
    expect(body.data.fileType).toBe("TXT");
    expect(body.data.sessionId).toBeDefined();
    expect(body.data.sessionId).toMatch(/^[0-9a-f-]+$/i);
    expect(body.data.parsingTimeMs).toBeGreaterThanOrEqual(0);

    // 验证章节数量
    expect(body.data.form.sections.length).toBeGreaterThanOrEqual(4);

    // 验证章节标题（含中文数字编号前缀）
    const sectionTitles = body.data.form.sections.map(
      (s: { heading: string }) => s.heading,
    );
    expect(sectionTitles).toContain("一、手术名称");
    expect(sectionTitles).toContain("二、手术风险");
    expect(sectionTitles).toContain("三、替代方案");

    return body;
  });

  it("上传空文件应返回 400", async () => {
    const blob = new Blob([""], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "empty.txt");

    const res = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
      body: formData,
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });
});

// ===== 2. 风险分析 =====

describe("Step 2: 调用分析 API → 风险分类与标记", () => {
  it("应该正确分析文本并返回风险条目", async () => {
    const text = `手术风险：术中可能大出血，需要紧急输血抢救。
麻醉风险：麻药可能引起过敏反应，严重者可致休克。
切口感染：术后可能发生切口感染，需抗感染治疗。
替代方案：除手术外，也可选择保守治疗。`;

    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证风险条目
    expect(body.data.items).toBeInstanceOf(Array);
    expect(body.data.items.length).toBeGreaterThanOrEqual(4);

    // 验证条目结构
    for (const item of body.data.items) {
      expect(item.id).toBeDefined();
      expect(item.originalText).toBeDefined();
      expect(item.category).toBeDefined();
      expect(item.severity).toBeDefined();
      expect(typeof item.confidence).toBe("number");
    }

    // 验证关键分类存在
    const categories = body.data.items.map(
      (i: { category: string }) => i.category,
    );
    expect(categories).toContain("SURGERY_RISK");
    expect(categories).toContain("ANESTHESIA");
    expect(categories).toContain("ALTERNATIVE");

    // 验证严重程度标记（至少包含高危和低危）
    const severities = body.data.items.map(
      (i: { severity: string }) => i.severity,
    );
    expect(severities).toContain("HIGH");
    expect(severities).toContain("MEDIUM");

    // 验证统计信息
    expect(body.data.statistics).toBeDefined();
    expect(body.data.statistics.total).toBe(body.data.items.length);
    expect(body.data.statistics.bySeverity).toBeDefined();
    expect(body.data.statistics.byCategory).toBeDefined();
  });

  it("应该通过 sessionId 引用解析结果进行分析", async () => {
    // 先上传
    const content = "测试同意书\n\n一、手术风险\n术中可能出血。";
    const blob = new Blob([content], { type: "text/plain" });
    const formData = new FormData();
    formData.append("file", blob, "test.txt");
    const parseRes = await fetch(`http://localhost:${TEST_PORT}/api/parse`, {
      method: "POST",
      body: formData,
    });
    const parseBody = await parseRes.json();
    const sessionId = parseBody.data.sessionId;

    // 通过 sessionId 分析
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.items.length).toBeGreaterThanOrEqual(1);
  });

  it("无效 sessionId 应返回 404", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "00000000-0000-0000-0000-000000000000",
      }),
    });
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("SESSION_NOT_FOUND");
  });
});

// ===== 3. 摘要生成 =====

describe("Step 3: 调用摘要 API → 摘要生成（降级模式）", () => {
  it("应该为风险条目生成降级摘要", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血，严重者可导致失血性休克甚至死亡。",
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
    ];

    const res = await fetch(`http://localhost:${TEST_PORT}/api/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, docTitle: "手术知情同意书" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证数据结构
    expect(body.data.itemSummaries).toBeInstanceOf(Array);
    expect(body.data.itemSummaries).toHaveLength(2);
    expect(body.data.threeSentenceSummary).toBeTruthy();
    expect(body.data.mode).toBe("FALLBACK");

    // 验证每项摘要非空
    for (const summary of body.data.itemSummaries) {
      expect(summary.length).toBeGreaterThan(0);
    }

    // 验证质量自检
    expect(body.data.qualityCheck).toBeDefined();
    expect(body.data.qualityCheck.totalItems).toBe(2);
    expect(body.data.qualityCheck.allSummarized).toBe(true);
    expect(body.data.qualityCheck.mode).toBe("FALLBACK");
  });
});

// ===== 4. HTML 卡片渲染 =====

describe("Step 4: 调用渲染 API → HTML 卡片生成", () => {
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

  it("应该正确渲染包含风险条目的 HTML 卡片", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);

    // 验证 HTML
    expect(body.data.html).toBeTruthy();
    expect(body.data.html.length).toBeGreaterThan(100);
    expect(body.data.html).toContain("高危");
    expect(body.data.html).toContain("中危");
    expect(body.data.html).toContain("低危");
    expect(body.data.sessionId).toBeTruthy();
  });

  it("传入摘要时应包含三句话摘要区", async () => {
    const summary = {
      itemSummaries: [
        "手术风险：术中可能大量出血，需要输血。",
        "麻醉风险：麻药可能引发过敏。",
        "并发症：术后可能低烧，通常可自行缓解。",
      ],
      threeSentenceSummary: "这是一项外科手术。主要风险包括术中出血、麻醉过敏和术后并发症。患者需在术前了解风险并签字确认。",
      mode: "FALLBACK",
    };

    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: sampleItems, summary }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).toContain("这是一项外科手术");
  });

  it("应包含患者元信息", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems.slice(0, 1),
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

  it("config.shouldShowOriginal=false 应隐藏原文对照", async () => {
    const res = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: sampleItems.slice(0, 1),
        config: { showOriginal: false },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.html).not.toContain("查看原文对照");
  });
});

// ===== 5. PDF 导出 =====

describe("Step 5: 导出 PDF → 验证文件完整性", () => {
  it("无效 sessionId 应返回 404", async () => {
    const res = await fetch(
      `http://localhost:${TEST_PORT}/api/export/invalid-session/pdf`,
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("SESSION_NOT_FOUND");
  });

  it("有效 sessionId 应返回 PDF 或 503（Puppeteer 不可用时）", async () => {
    // 先创建渲染会话
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血。",
        summary: "手术中可能大量出血。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const renderRes = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, title: "测试导出" }),
    });
    const renderBody = await renderRes.json();
    const sessionId = renderBody.data.sessionId;

    // 尝试导出 PDF
    const pdfRes = await fetch(
      `http://localhost:${TEST_PORT}/api/export/${sessionId}/pdf`,
    );

    // Puppeteer 可能不可用
    if (pdfRes.status === 503) {
      const body = await pdfRes.json();
      expect(body.error.code).toBe("PDF_UNAVAILABLE");
      return;
    }

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    const disposition = pdfRes.headers.get("Content-Disposition") || "";
    expect(disposition).toContain(".pdf");

    // 验证 PDF 头
    const pdfBuffer = await pdfRes.arrayBuffer();
    expect(pdfBuffer.byteLength).toBeGreaterThan(0);
    const header = new Uint8Array(pdfBuffer.slice(0, 4));
    const headerStr = new TextDecoder().decode(header);
    expect(headerStr).toBe("%PDF");
  }, 30000);

  it("PDF 端点应设置 Cache-Control 头", async () => {
    const items = [
      {
        id: "risk_0_0",
        category: "SURGERY_RISK",
        severity: "HIGH",
        originalText: "术中可能发生大出血。",
        summary: "手术中可能大量出血。",
        confidence: 0.95,
        checked: false,
      },
    ];

    const renderRes = await fetch(`http://localhost:${TEST_PORT}/api/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const renderBody = await renderRes.json();

    const pdfRes = await fetch(
      `http://localhost:${TEST_PORT}/api/export/${renderBody.data.sessionId}/pdf`,
    );

    if (pdfRes.status === 503) return;
    expect(pdfRes.headers.get("Cache-Control")).toContain("private");
  });
});

// ===== 6. CLI 模式：parse =====

describe("Step 6: CLI 模式 — parse 命令", () => {
  it("consent-clear parse 应正确解析并输出风险条目", () => {
    const sampleFile = join(PROJECT_ROOT, "samples", "__test_consent.txt");
    expect(existsSync(sampleFile)).toBe(true);

    const output = execSync(
      `node dist/cli/index.js parse "${sampleFile}"`,
      { cwd: PROJECT_ROOT, encoding: "utf-8", timeout: 15000 },
    );

    // 验证输出包含关键信息
    expect(output).toContain("风险统计");
    expect(output).toContain("风险条目清单");
    expect(output).toContain("三句话摘要");
    expect(output).toContain("手术知情同意书");
  }, 20000);

  it("consent-clear parse 应支持 --output 参数导出 JSON", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "cc-test-"));
    const outputPath = join(tmpDir, "output.json");
    const sampleFile = join(PROJECT_ROOT, "samples", "__test_consent.txt");

    execSync(
      `node dist/cli/index.js parse "${sampleFile}" --output "${outputPath}"`,
      { cwd: PROJECT_ROOT, encoding: "utf-8", timeout: 15000 },
    );

    expect(existsSync(outputPath)).toBe(true);

    // 验证 JSON 内容
    const jsonContent = JSON.parse(
      require("fs").readFileSync(outputPath, "utf-8"),
    );
    expect(jsonContent.title).toBe("手术知情同意书");
    expect(jsonContent.items).toBeInstanceOf(Array);
    expect(jsonContent.items.length).toBeGreaterThan(0);
    expect(jsonContent.statistics).toBeDefined();

    rmSync(tmpDir, { recursive: true });
  }, 20000);
});

// ===== 7. CLI 模式：render =====

describe("Step 7: CLI 模式 — render 命令", () => {
  it("consent-clear render 应生成 HTML 文件", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "cc-test-"));
    const outputPath = join(tmpDir, "card.html");
    const sampleFile = join(PROJECT_ROOT, "samples", "__test_consent.txt");

    execSync(
      `node dist/cli/index.js render "${sampleFile}" --output "${outputPath}"`,
      { cwd: PROJECT_ROOT, encoding: "utf-8", timeout: 15000 },
    );

    expect(existsSync(outputPath)).toBe(true);

    // 验证 HTML 内容
    const htmlContent = require("fs").readFileSync(outputPath, "utf-8");
    expect(htmlContent).toContain("<!DOCTYPE html>");
    expect(htmlContent).toContain("手术知情同意书");
    expect(htmlContent).toContain("风险");
    expect(htmlContent).toContain("checkbox");
    expect(htmlContent).toContain("医生签名");
    expect(htmlContent).toContain("患者/家属签名");

    rmSync(tmpDir, { recursive: true });
  }, 20000);
});
