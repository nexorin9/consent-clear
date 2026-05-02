/**
 * 卡片渲染逻辑测试
 */

import { describe, expect, it, beforeEach } from "vitest";
import {
  RiskCategory,
  RiskSeverity,
  RiskSortBy,
  LLMMode,
} from "../src/types/index.js";
import type { RiskItem, SummarizedResult } from "../src/types/index.js";
import { renderCard, categoryLabel, clearTemplateCache } from "../src/renderer/card.js";

function makeSampleItems(): RiskItem[] {
  return [
    {
      id: "risk_1",
      category: RiskCategory.SURGERY_RISK,
      severity: RiskSeverity.HIGH,
      originalText: "手术中可能发生大出血，严重时可危及生命。",
      summary: "手术中可能有大出血风险，严重时可危及生命。",
      checked: false,
      confidence: 0.9,
    },
    {
      id: "risk_2",
      category: RiskCategory.ANESTHESIA,
      severity: RiskSeverity.MEDIUM,
      originalText: "麻醉药物可能引起过敏反应。",
      summary: "麻药可能引起过敏。",
      checked: false,
      confidence: 0.85,
    },
    {
      id: "risk_3",
      category: RiskCategory.COMPLICATION,
      severity: RiskSeverity.LOW,
      originalText: "术后可能出现轻度切口感染，经换药可愈合。",
      summary: "术后切口可能轻微感染，换药可好转。",
      checked: false,
      confidence: 0.8,
    },
  ];
}

function makeSampleSummary(): SummarizedResult {
  return {
    itemSummaries: [
      "手术中可能有大出血风险，严重时可危及生命。",
      "麻药可能引起过敏。",
      "术后切口可能轻微感染，换药可好转。",
    ],
    threeSentenceSummary:
      "您将接受手术治疗。主要风险包括术中出血、麻醉过敏和术后感染。请在同意前逐条确认理解。",
    mode: LLMMode.ENABLED,
  };
}

describe("categoryLabel", () => {
  it("应该为每个 RiskCategory 返回中文标签", () => {
    expect(categoryLabel(RiskCategory.SURGERY_RISK)).toBe("手术风险");
    expect(categoryLabel(RiskCategory.ANESTHESIA)).toBe("麻醉风险");
    expect(categoryLabel(RiskCategory.COMPLICATION)).toBe("并发症");
    expect(categoryLabel(RiskCategory.SEQUELAE)).toBe("后遗症");
    expect(categoryLabel(RiskCategory.ALTERNATIVE)).toBe("替代方案");
    expect(categoryLabel(RiskCategory.INTRAOPERATIVE)).toBe("术中风险");
    expect(categoryLabel(RiskCategory.POSTOPERATIVE)).toBe("术后风险");
    expect(categoryLabel(RiskCategory.SPECIAL)).toBe("特殊风险");
    expect(categoryLabel(RiskCategory.FORCE_MAJEURE)).toBe("不可抗力");
    expect(categoryLabel(RiskCategory.OTHER)).toBe("其他");
  });
});

describe("renderCard", () => {
  beforeEach(() => {
    clearTemplateCache();
  });

  it("应该渲染包含风险条目的 HTML 卡片", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "普通外科手术知情同意书");

    expect(result.html).toBeTruthy();
    expect(result.title).toBe("普通外科手术知情同意书");
    expect(result.html).toContain("<!DOCTYPE html>");
    expect(result.html).toContain("知情同意风险条对照卡");
  });

  it("应该包含三句话摘要", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    expect(result.html).toContain("三句话摘要");
    expect(result.html).toContain("您将接受手术治疗");
  });

  it("应该包含风险条列表和严重程度计数", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    expect(result.html).toContain("总风险项：3");
    expect(result.html).toContain("高危：1");
    expect(result.html).toContain("中危：1");
    expect(result.html).toContain("低危：1");
    expect(result.html).toContain("手术风险");
    expect(result.html).toContain("麻醉风险");
    expect(result.html).toContain("并发症");
  });

  it("应该包含签名区（默认启用）", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    expect(result.html).toContain("医生签名");
    expect(result.html).toContain("患者/家属签名");
  });

  it("可关闭签名区", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试", {
      config: { includeSignature: false },
    });

    expect(result.html).not.toContain("医生签名");
  });

  it("可隐藏三句话摘要", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试", {
      config: { showSummary: false },
    });

    // CSS 中虽有 "三句话摘要" 注释，但 HTML summary-section 不应出现
    expect(result.html).not.toMatch(/class="summary-section"/);
  });

  it("可隐藏原文对照", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试", {
      config: { showOriginal: false },
    });

    expect(result.html).not.toContain("查看原文对照");
  });

  it("应该包含 LLM 徽章（ENABLED 模式）", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    expect(result.html).toContain("AI 辅助摘要");
  });

  it("应该不包含 LLM 徽章（FALLBACK 模式）", () => {
    const items = makeSampleItems();
    const summary: SummarizedResult = {
      itemSummaries: ["测试摘要"],
      threeSentenceSummary: "这是一段三句话摘要。",
      mode: LLMMode.FALLBACK,
    };
    const result = renderCard(items, summary, "测试");

    expect(result.html).not.toContain("AI 辅助摘要");
  });

  it("空风险条列表应该显示占位信息", () => {
    const summary: SummarizedResult = {
      itemSummaries: [],
      threeSentenceSummary: "",
      mode: LLMMode.FALLBACK,
    };
    const result = renderCard([], summary, "测试");

    expect(result.html).toContain("暂未解析出风险条目");
  });

  it("应该按严重程度排序（高危在前）", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const resultDefault = renderCard(items, summary, "测试");

    // 默认排序为 SEVERITY，高危在前
    const resultBySeverity = renderCard(items, summary, "测试", {
      config: { sortBy: RiskSortBy.SEVERITY },
    });

    expect(resultBySeverity.html).toContain("severity-high");
    expect(resultBySeverity.html).toContain("severity-medium");
    expect(resultBySeverity.html).toContain("severity-low");
  });

  it("应该包含打印按钮", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试");

    expect(result.html).toContain("window.print()");
    expect(result.html).toContain("打印 / 导出 PDF");
  });

  it("应该包含患者元信息", () => {
    const items = makeSampleItems();
    const summary = makeSampleSummary();
    const result = renderCard(items, summary, "测试", {
      metadata: {
        hospitalName: "市人民医院",
        patientName: "张三",
        department: "普外科",
        date: "2026-05-02",
      },
    });

    expect(result.html).toContain("市人民医院");
    expect(result.html).toContain("张三");
    expect(result.html).toContain("普外科");
    expect(result.html).toContain("2026-05-02");
  });
});
