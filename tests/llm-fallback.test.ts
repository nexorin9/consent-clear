import { describe, it, expect } from "vitest";
import { RiskCategory, RiskSeverity, LLMMode } from "../src/types/index.js";
import type { RiskItem } from "../src/types/index.js";
import {
  buildItemFallbackSummary,
  buildBatchFallbackSummaries,
  buildThreeSentenceFallback,
  generateFallbackSummary,
  getCategoryExplanation,
  getAllCategoryExplanations,
  isFallbackSummary,
} from "../src/llm/fallback.js";

describe("LLM Fallback Module", () => {
  // ===== 辅助数据 =====

  const mockRiskItems: RiskItem[] = [
    {
      id: "risk_0_0",
      category: RiskCategory.SURGERY_RISK,
      severity: RiskSeverity.HIGH,
      originalText: "手术中可能发生大出血，严重时可能危及生命，需要紧急输血处理。",
      summary: "",
      checked: false,
      confidence: 0.9,
    },
    {
      id: "risk_0_1",
      category: RiskCategory.ANESTHESIA,
      severity: RiskSeverity.MEDIUM,
      originalText: "麻醉药物可能引起过敏反应，表现为皮疹、呼吸急促等症状。",
      summary: "",
      checked: false,
      confidence: 0.85,
    },
    {
      id: "risk_0_2",
      category: RiskCategory.COMPLICATION,
      severity: RiskSeverity.LOW,
      originalText: "术后切口感染发生率约2%，表现为局部红肿、发热。",
      summary: "",
      checked: false,
      confidence: 0.8,
    },
  ];

  // ===== 模板定义检查 =====

  describe("getCategoryExplanation", () => {
    it("应为每个 RiskCategory 返回非空解释", () => {
      for (const cat of Object.values(RiskCategory)) {
        const explanation = getCategoryExplanation(cat);
        expect(explanation).toBeTruthy();
        expect(explanation.length).toBeGreaterThan(10);
      }
    });
  });

  describe("getAllCategoryExplanations", () => {
    it("应返回全部 10 个类别的解释", () => {
      const all = getAllCategoryExplanations();
      expect(Object.keys(all).length).toBe(10);
      for (const cat of Object.values(RiskCategory)) {
        expect(all[cat]).toBeTruthy();
      }
    });
  });

  // ===== 单条摘要 =====

  describe("buildItemFallbackSummary", () => {
    it("应为高风险条目生成包含原文关键信息的摘要", () => {
      const summary = buildItemFallbackSummary(mockRiskItems[0]);
      expect(summary).toContain("手术风险");
      expect(summary).toContain("大出血");
      expect(summary.length).toBeGreaterThan(10);
    });

    it("应为麻醉条目生成包含类别前缀的摘要", () => {
      const summary = buildItemFallbackSummary(mockRiskItems[1]);
      expect(summary).toContain("麻醉风险");
      expect(summary).toContain("过敏");
    });

    it("应为短文本生成完整模板解释", () => {
      const shortItem: RiskItem = {
        id: "test_short",
        category: RiskCategory.FORCE_MAJEURE,
        severity: RiskSeverity.MEDIUM,
        originalText: "不可抗力。",
        summary: "",
        checked: false,
        confidence: 0.5,
      };
      const summary = buildItemFallbackSummary(shortItem);
      expect(summary).toContain("不可预见");
      expect(summary.length).toBeGreaterThan(15);
    });
  });

  // ===== 批量摘要 =====

  describe("buildBatchFallbackSummaries", () => {
    it("应与输入条目一一对应", () => {
      const summaries = buildBatchFallbackSummaries(mockRiskItems);
      expect(summaries).toHaveLength(3);
    });

    it("每条摘要应为非空字符串", () => {
      const summaries = buildBatchFallbackSummaries(mockRiskItems);
      for (const s of summaries) {
        expect(s).toBeTruthy();
        expect(s.length).toBeGreaterThan(5);
      }
    });
  });

  // ===== 三句话摘要 =====

  describe("buildThreeSentenceFallback", () => {
    it("应在第一句包含文档标题", () => {
      const result = buildThreeSentenceFallback("胃大部分切除术", mockRiskItems);
      const lines = result.split("\n");
      expect(lines[0]).toContain("胃大部分切除术");
    });

    it("应在第二句包含风险总数", () => {
      const result = buildThreeSentenceFallback("手术同意书", mockRiskItems);
      const lines = result.split("\n");
      expect(lines[1]).toContain("3 项");
    });

    it("应有第三句指导患者行动", () => {
      const result = buildThreeSentenceFallback("手术同意书", mockRiskItems);
      const lines = result.split("\n");
      expect(lines[2]).toContain("逐条");
    });

    it("无风险条目时应有提示说明", () => {
      const result = buildThreeSentenceFallback("手术同意书", []);
      expect(result).toContain("未识别");
    });

    it("空标题时应使用默认名称", () => {
      const result = buildThreeSentenceFallback("", mockRiskItems);
      expect(result).toContain("知情同意书");
    });
  });

  // ===== 主入口 =====

  describe("generateFallbackSummary", () => {
    it("应返回 SummarizedResult 格式", () => {
      const result = generateFallbackSummary(mockRiskItems);
      expect(result).toHaveProperty("itemSummaries");
      expect(result).toHaveProperty("threeSentenceSummary");
      expect(result).toHaveProperty("mode");
      expect(result.mode).toBe(LLMMode.FALLBACK);
    });

    it("itemSummaries 应与输入条目数相同", () => {
      const result = generateFallbackSummary(mockRiskItems);
      expect(result.itemSummaries).toHaveLength(3);
    });

    it("应包含降级标记文本", () => {
      const result = generateFallbackSummary(mockRiskItems);
      expect(result.threeSentenceSummary).toContain("未使用 AI");
    });

    it("includeFallbackNote=false 时应不包含降级标记", () => {
      const result = generateFallbackSummary(mockRiskItems, {
        includeFallbackNote: false,
      });
      expect(result.threeSentenceSummary).not.toContain("未使用 AI");
    });

    it("空条目列表应返回空摘要", () => {
      const result = generateFallbackSummary([]);
      expect(result.itemSummaries).toHaveLength(0);
      expect(result.threeSentenceSummary).toBeTruthy();
    });
  });

  // ===== 降级模式检测 =====

  describe("isFallbackSummary", () => {
    it("模板摘要应被识别为降级模式", () => {
      const summaries = buildBatchFallbackSummaries(mockRiskItems);
      expect(isFallbackSummary(summaries)).toBe(true);
    });

    it("空数组应返回 false", () => {
      expect(isFallbackSummary([])).toBe(false);
    });
  });
});
