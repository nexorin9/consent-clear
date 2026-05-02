/**
 * LLM 提示词模板单元测试
 *
 * 验证提示词模板能正确生成各风险类别的差异化指令，
 * 确保所有类别均有覆盖、输出格式合规、关键内容不遗漏。
 */

import { describe, it, expect } from "vitest";
import { RiskCategory } from "../src/types/index.js";
import {
  buildSystemPrompt,
  buildItemPrompt,
  buildBatchPrompt,
  buildThreeSentencePrompt,
  getMissingCategoryOverrides,
  SYSTEM_PROMPT_BASE,
  SYSTEM_PROMPT_SUMMARY,
  CATEGORY_PROMPT_OVERRIDES,
} from "../src/llm/prompts.js";

describe("系统提示词", () => {
  it("基础系统提示词应包含核心约束", () => {
    expect(SYSTEM_PROMPT_BASE).toContain("保持原意");
    expect(SYSTEM_PROMPT_BASE).toContain("保留关键数据");
    expect(SYSTEM_PROMPT_BASE).toContain("通俗易懂");
    expect(SYSTEM_PROMPT_BASE).toContain("不得添加原文");
  });

  it("三句话摘要提示词应包含三句结构说明", () => {
    expect(SYSTEM_PROMPT_SUMMARY).toContain("第一句");
    expect(SYSTEM_PROMPT_SUMMARY).toContain("第二句");
    expect(SYSTEM_PROMPT_SUMMARY).toContain("第三句");
  });
});

describe("风险类别覆盖检查", () => {
  it("所有 RiskCategory 应有对应的提示词指令覆盖", () => {
    const missing = getMissingCategoryOverrides();
    expect(missing).toEqual([]);
  });

  it("每个类别的指令应包含类别关键信息", () => {
    // 抽样验证几个类别的指令不空且有实质内容
    for (const category of Object.values(RiskCategory)) {
      const override = CATEGORY_PROMPT_OVERRIDES[category];
      expect(override).toBeDefined();
      expect(override.length).toBeGreaterThan(20);
    }
  });
});

describe("buildSystemPrompt", () => {
  it("不传类别时应返回基础提示词", () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toBe(SYSTEM_PROMPT_BASE);
  });

  it("传类别时应追加类别专用指令", () => {
    const prompt = buildSystemPrompt(RiskCategory.SURGERY_RISK);
    expect(prompt).toContain(SYSTEM_PROMPT_BASE);
    expect(prompt).toContain("手术");
  });
});

describe("buildItemPrompt", () => {
  it("应包含原文片段", () => {
    const prompt = buildItemPrompt(
      RiskCategory.COMPLICATION,
      "术后可能发生切口感染，发生率约3%",
    );
    expect(prompt).toContain("术后可能发生切口感染，发生率约3%");
    expect(prompt).toContain("并发症");
  });

  it("应包含类别信息", () => {
    const prompt = buildItemPrompt(
      RiskCategory.ANESTHESIA,
      "麻醉意外风险",
    );
    expect(prompt).toContain("麻醉风险");
  });
});

describe("buildBatchPrompt", () => {
  it("应包含所有条目的原文", () => {
    const items = [
      { category: RiskCategory.SURGERY_RISK, originalText: "术中出血", id: "1" },
      { category: RiskCategory.COMPLICATION, originalText: "术后感染", id: "2" },
    ];
    const prompt = buildBatchPrompt(items);
    expect(prompt).toContain("术中出血");
    expect(prompt).toContain("术后感染");
    expect(prompt).toContain("2 条风险");
  });

  it("应按格式要求每行输出条目", () => {
    const items = [
      { category: RiskCategory.SURGERY_RISK, originalText: "术中出血", id: "1" },
    ];
    const prompt = buildBatchPrompt(items);
    expect(prompt).toContain("条目 1：");
  });
});

describe("buildThreeSentencePrompt", () => {
  it("应包含文档标题和风险概况", () => {
    const prompt = buildThreeSentencePrompt(
      "腹腔镜胆囊切除术知情同意书",
      "共识别出 10 项风险",
    );
    expect(prompt).toContain("腹腔镜胆囊切除术知情同意书");
    expect(prompt).toContain("共识别出 10 项风险");
  });
});
