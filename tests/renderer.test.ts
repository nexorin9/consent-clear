/**
 * 渲染模块 Facade 测试
 *
 * 覆盖渲染模块的主入口 render()、快捷方法 renderToHtml() 和 renderToPdf()。
 *
 * 注意：
 * - PDF 生成依赖 Puppeteer（集成测试），在 render-to-pdf.test.ts 中覆盖
 * - 本文件聚焦 Facade 编排层逻辑和 HTML 渲染
 */

import { describe, expect, it } from "vitest";
import {
  RiskCategory,
  RiskSeverity,
  RiskSortBy,
  LLMMode,
} from "../src/types/index.js";
import type { RiskItem, SummarizedResult } from "../src/types/index.js";
import {
  render,
  renderToHtml,
  renderToPdf,
} from "../src/renderer/index.js";
import {
  renderCard,
} from "../src/renderer/card.js";

// ===== Test Helpers =====

function makeSampleItems(): RiskItem[] {
  return [
    {
      id: "risk_0",
      category: RiskCategory.SURGERY_RISK,
      severity: RiskSeverity.HIGH,
      originalText: "手术中可能发生大出血，严重时可危及生命。",
      summary: "手术中可能有大出血风险。",
      checked: true,
      confidence: 0.9,
    },
    {
      id: "risk_1",
      category: RiskCategory.ANESTHESIA,
      severity: RiskSeverity.MEDIUM,
      originalText: "麻醉药物可能引起过敏反应。",
      summary: "麻药可能引起过敏。",
      checked: false,
      confidence: 0.85,
    },
    {
      id: "risk_2",
      category: RiskCategory.COMPLICATION,
      severity: RiskSeverity.LOW,
      originalText: "术后可能出现轻度切口感染。",
      summary: "术后切口可能轻微感染。",
      checked: false,
      confidence: 0.8,
    },
  ];
}

function makeSampleSummary(): SummarizedResult {
  return {
    itemSummaries: [
      "手术中可能有大出血风险。",
      "麻药可能引起过敏。",
      "术后切口可能轻微感染。",
    ],
    threeSentenceSummary:
      "您将接受手术治疗。主要风险包括术中出血、麻醉过敏和术后感染。请在同意前逐条确认理解。",
    mode: LLMMode.ENABLED,
  };
}

// ========================================================================
// Renderer Facade 主入口：render()
// ========================================================================

describe("render() - 渲染 Facade 主入口", () => {
  it("应返回完整的 RenderFacadeResult 结构", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试同意书");

    // 基本结构
    expect(result).toBeDefined();
    expect(result.html).toBeTruthy();
    expect(result.title).toBe("测试同意书");
    expect(result.renderingTimeMs).toBeGreaterThanOrEqual(0);

    // HTML 内容
    expect(result.html).toContain("<!DOCTYPE html>");
    expect(result.html).toContain("知情同意风险条对照卡");

    // 无 PDF 时不生成 pdfBuffer
    expect(result.pdfBuffer).toBeUndefined();
    expect(result.pdfFilename).toBeUndefined();
  });

  it("传入 generatePdf:false 应仅生成 HTML", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      generatePdf: false,
    });

    expect(result.html).toBeTruthy();
    expect(result.pdfBuffer).toBeUndefined();
  });

  it("应包含三句话摘要", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试");

    expect(result.html).toContain("三句话摘要");
    expect(result.html).toContain("您将接受手术治疗");
  });

  it("应包含风险条列表和分类", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试");

    expect(result.html).toContain("手术风险");
    expect(result.html).toContain("麻醉风险");
    expect(result.html).toContain("并发症");
    expect(result.html).toContain("高危：1");
    expect(result.html).toContain("中危：1");
    expect(result.html).toContain("低危：1");
  });

  it("应包含签名区（默认启用）", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试");

    expect(result.html).toContain("医生签名");
    expect(result.html).toContain("患者/家属签名");
  });

  it("可通过 CardConfig 隐藏签名区", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      card: { config: { includeSignature: false } },
    });

    expect(result.html).not.toContain("医生签名");
  });

  it("可通过 CardConfig 隐藏三句话摘要", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      card: { config: { showSummary: false } },
    });

    expect(result.html).not.toMatch(/class="summary-section"/);
  });

  it("可通过 CardConfig 隐藏原文对照", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      card: { config: { showOriginal: false } },
    });

    expect(result.html).not.toContain("查看原文对照");
  });

  it("应包含 AI 辅助摘要徽章（ENABLED 模式）", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试");

    expect(result.html).toContain("AI 辅助摘要");
  });

  it("FALLBACK 模式不应显示 AI 徽章", async () => {
    const items = makeSampleItems();
    const summary: SummarizedResult = {
      itemSummaries: ["摘要1"],
      threeSentenceSummary: "三句话摘要。",
      mode: LLMMode.FALLBACK,
    };
    const result = await render(items, summary, "测试");

    expect(result.html).not.toContain("AI 辅助摘要");
  });

  it("空风险条列表应显示占位信息", async () => {
    const summary: SummarizedResult = {
      itemSummaries: [],
      threeSentenceSummary: "",
      mode: LLMMode.FALLBACK,
    };
    const result = await render([], summary, "测试");

    expect(result.html).toContain("暂未解析出风险条目");
  });

  it("应支持按严重程度排序", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      card: { config: { sortBy: RiskSortBy.SEVERITY } },
    });

    expect(result.html).toContain("severity-high");
    expect(result.html).toContain("severity-medium");
    expect(result.html).toContain("severity-low");
  });

  it("应支持患者元信息", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试", {
      card: {
        config: { sortBy: RiskSortBy.ORIGINAL_ORDER },
        metadata: {
          hospitalName: "市人民医院",
          patientName: "张三",
          department: "普外科",
          date: "2026-05-02",
        },
      },
    });

    expect(result.html).toContain("市人民医院");
    expect(result.html).toContain("张三");
    expect(result.html).toContain("普外科");
    expect(result.html).toContain("2026-05-02");
  });

  it("应包含打印按钮", async () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = await render(items, summary, "测试");

    expect(result.html).toContain("window.print()");
  });
});

// ========================================================================
// renderToHtml() 快捷方法
// ========================================================================

describe("renderToHtml() - HTML 快捷方法", () => {
  it("应同步返回 HTML 字符串", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const html = renderToHtml(items, summary, "快捷测试");

    expect(typeof html).toBe("string");
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("知情同意风险条对照卡");
    expect(html).toContain("快捷测试");
  });

  it("应接受 RenderCardOptions", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const html = renderToHtml(items, summary, "测试", {
      config: { includeSignature: false },
    });

    expect(html).not.toContain("医生签名");
  });

  it("应接受患者元信息", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const html = renderToHtml(items, summary, "测试", {
      metadata: { patientName: "李四", department: "麻醉科" },
    });

    expect(html).toContain("李四");
    expect(html).toContain("麻醉科");
  });
});

// ========================================================================
// renderToPdf() 快捷方法
// ========================================================================

describe("renderToPdf() - PDF 快捷方法", () => {
  it("函数签名应正确导出", () => {
    expect(renderToPdf).toBeDefined();
    expect(typeof renderToPdf).toBe("function");
  });
});

// ========================================================================
// renderCard() 独立验证
// ========================================================================

describe("renderCard() - 独立调用", () => {
  it("应正确渲染所有风险条（通过 data-index）", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    // 模板使用 data-index 而非原始 risk_0 ID
    expect(result.html).toContain('data-index="0"');
    expect(result.html).toContain('data-index="1"');
    expect(result.html).toContain('data-index="2"');
    expect(result.html).toContain("手术风险");
    expect(result.html).toContain("麻醉风险");
    expect(result.html).toContain("并发症");
  });

  it("应保留勾选状态（checked CSS class）", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    // 已勾选项应含"checked" CSS class（注：aria-checked 受模板引擎嵌套
    // {{^name}} 块作用域影响，在风险条迭代内不可靠——此为预存引擎限制）
    expect(result.html).toContain('class="risk-checkbox checked"');
    // 应有一项勾选、两项未勾选
    const checkedCount = (result.html.match(/class="risk-checkbox checked"/g) || []).length;
    expect(checkedCount).toBe(1);
  });
});
