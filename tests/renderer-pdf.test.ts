/**
 * PDF 导出模块单元测试
 *
 * 测试文件名生成逻辑和模块接口。
 * Puppeteer 浏览器启动测试标记为集成测试，仅在 CI 或手动指定时运行。
 */

import { describe, it, expect } from "vitest";
import {
  generatePdfFilename,
  renderHtmlToPdf,
  renderHtmlToPdfFile,
  checkPuppeteerAvailable,
} from "../src/renderer/pdf.js";

// ===== Filename Tests =====

describe("generatePdfFilename", () => {
  it("应生成合法的文件名（中文标题）", () => {
    const name = generatePdfFilename("普通外科手术知情同意书");
    expect(name).toMatch(/^普通外科手术知情同意书_\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  it("应替换特殊字符为下划线", () => {
    const name = generatePdfFilename("手术/操作:同意书?");
    expect(name).toMatch(/^手术_操作_同意书_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(name).not.toContain("/");
    expect(name).not.toContain(":");
    expect(name).not.toContain("?");
  });

  it("应压缩连续下划线为单个", () => {
    const name = generatePdfFilename("手术  同意  书");
    expect(name).toMatch(/^手术_同意_书_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(name).not.toContain("__");
  });

  it("应处理空标题（回退默认名）", () => {
    const name = generatePdfFilename("");
    expect(name).toMatch(/^同意书_\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  it("应处理纯特殊字符标题", () => {
    const name = generatePdfFilename("///***???");
    expect(name).toMatch(/^同意书_\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  it("应限制标题长度不超过 80 字符", () => {
    const longTitle = "A".repeat(200);
    const name = generatePdfFilename(longTitle);
    // 文件名中标题部分应在 80 字符内
    const titlePart = name.replace(/_\d{4}-\d{2}-\d{2}\.pdf$/, "");
    expect(titlePart.length).toBeLessThanOrEqual(80);
  });

  it("应包含当前日期", () => {
    const today = new Date().toISOString().slice(0, 10);
    const name = generatePdfFilename("测试");
    expect(name).toContain(today);
  });
});

// ===== Module Interface Tests =====

describe("PDF 模块接口", () => {
  it("应导出 renderHtmlToPdf 函数", () => {
    expect(renderHtmlToPdf).toBeDefined();
    expect(typeof renderHtmlToPdf).toBe("function");
  });

  it("应导出 renderHtmlToPdfFile 函数", () => {
    expect(renderHtmlToPdfFile).toBeDefined();
    expect(typeof renderHtmlToPdfFile).toBe("function");
  });

  it("应导出 checkPuppeteerAvailable 函数", () => {
    expect(checkPuppeteerAvailable).toBeDefined();
    expect(typeof checkPuppeteerAvailable).toBe("function");
  });

  it("应导出 generatePdfFilename 函数", () => {
    expect(generatePdfFilename).toBeDefined();
    expect(typeof generatePdfFilename).toBe("function");
  });
});

// ===== Integration Test (Puppeteer) =====

// 简单的 HTML 渲染测试 —— 仅在非 CI 环境运行
// 跳过：默认跳过 Puppeteer 启动测试，可通过环境变量 FORCE_PDF_TEST=true 启用
describe("PDF 渲染集成测试", { skip: !process.env.FORCE_PDF_TEST }, () => {
  it("checkPuppeteerAvailable 应返回布尔值", async () => {
    const available = await checkPuppeteerAvailable();
    expect(typeof available).toBe("boolean");
  });

  it("应能将简单 HTML 渲染为 PDF Buffer", async () => {
    const html = "<html><body><h1>测试</h1><p>知情同意书风险条对照卡</p></body></html>";
    const buffer = await renderHtmlToPdf(html);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(100);
    // PDF 文件头应为 %PDF
    expect(buffer.toString("utf-8", 0, 5)).toBe("%PDF-");
  });

  it("应支持自定义边距", async () => {
    const html = "<html><body><p>边距测试</p></body></html>";
    const buffer = await renderHtmlToPdf(html, {
      margin: { top: 30, bottom: 30, left: 20, right: 20 },
    });
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(100);
  });

  it("应能将 HTML 渲染为 PDF 文件", async () => {
    const html = "<html><body><p>文件测试</p></body></html>";
    const fs = await import("node:fs");
    const tmpFile = `__test_output_${Date.now()}.pdf`;
    try {
      const result = await renderHtmlToPdfFile(html, tmpFile);
      expect(result).toBe(tmpFile);
      expect(fs.existsSync(tmpFile)).toBe(true);
      const content = fs.readFileSync(tmpFile);
      expect(content.toString("utf-8", 0, 5)).toBe("%PDF-");
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
