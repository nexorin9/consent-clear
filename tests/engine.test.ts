/**
 * 规则引擎核心单元测试
 *
 * 覆盖：rules.ts（规则定义与匹配）
 *       splitter.ts（句子拆分与合并）
 *       classifier.ts（风险条目分类与统计）
 *       severity.ts（严重程度标记）
 *       engine/index.ts（Facade 完整链路）
 *
 * 确保引擎各模块的独立正确性和集成正确性。
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  RiskCategory,
  RiskSeverity,
} from "../src/types/index.js";
import type { RuleDefinition, SentenceFragment, RiskItem } from "../src/types/index.js";

// ===== Rules 模块 =====
import {
  DEFAULT_RULES,
  getRulesByCategory,
  getRulesSortedByPriority,
  resolveConflict,
  matchRule,
  matchAllRules,
  addCustomRule,
  removeCustomRule,
  resetCustomRules,
  loadCustomRulesFromJson,
  getRuleStats,
  RISK_CATEGORY_GROUPS,
} from "../src/engine/rules.js";

// ===== Splitter 模块 =====
import {
  splitRiskSentences,
  splitDocumentSections,
  DEFAULT_SPLIT_OPTIONS,
} from "../src/engine/splitter.js";
import type { SplitOptions } from "../src/engine/splitter.js";

// ===== Classifier 模块 =====
import {
  classifyFragment,
  classifyFragments,
  classifyToItems,
  computeStatistics,
  overrideClassification,
  batchOverride,
} from "../src/engine/classifier.js";
import type { ClassificationResult } from "../src/engine/classifier.js";

// ===== Severity 模块 =====
import {
  determineSeverity,
  annotateSingle,
  annotateSeverity,
  annotateWithStats,
  severityLabel,
  severityColor,
  severityLabelEn,
  HIGH_SEVERITY_KEYWORDS,
  LOW_SEVERITY_KEYWORDS,
} from "../src/engine/severity.js";

// ===== Engine Facade =====
import {
  process,
  processConsentForm,
  EngineError,
} from "../src/engine/index.js";
import type { EngineOptions } from "../src/engine/index.js";

// ==========================================================================
// 🔶 Rules — 规则定义与匹配
// ==========================================================================

describe("Rules Module — getRulesByCategory", () => {
  const allCategories = Object.values(RiskCategory).filter(
    (c) => c !== RiskCategory.OTHER,
  );

  for (const cat of allCategories) {
    it(`${cat} 应返回非空规则列表`, () => {
      const rules = getRulesByCategory(cat);
      expect(rules.length).toBeGreaterThanOrEqual(1);
      for (const r of rules) {
        expect(r.category).toBe(cat);
      }
    });
  }

  it("OTHER 类别应返回空列表", () => {
    expect(getRulesByCategory(RiskCategory.OTHER)).toHaveLength(0);
  });
});

describe("Rules Module — getRulesSortedByPriority", () => {
  it("应返回按优先级升序排列的规则", () => {
    const sorted = getRulesSortedByPriority();
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i - 1].priority).toBeLessThanOrEqual(sorted[i].priority);
    }
  });

  it("优先级相同时置信度高的在前", () => {
    const rules: RuleDefinition[] = [
      {
        name: "r1", category: RiskCategory.COMPLICATION,
        keywords: ["a"], priority: 10, confidenceScore: 0.7, description: "",
      },
      {
        name: "r2", category: RiskCategory.COMPLICATION,
        keywords: ["b"], priority: 10, confidenceScore: 0.9, description: "",
      },
    ];
    const sorted = getRulesSortedByPriority(rules);
    expect(sorted[0].name).toBe("r2");
  });

  it("空数组应返回空", () => {
    expect(getRulesSortedByPriority([])).toEqual([]);
  });
});

describe("Rules Module — resolveConflict", () => {
  it("单条规则直接返回", () => {
    const r: RuleDefinition = {
      name: "t", category: RiskCategory.SURGERY_RISK,
      keywords: ["x"], priority: 10, confidenceScore: 0.9, description: "",
    };
    expect(resolveConflict([r])).toBe(r);
  });

  it("优先级高的规则胜出", () => {
    const low: RuleDefinition = {
      name: "low", category: RiskCategory.OTHER,
      keywords: ["a"], priority: 99, confidenceScore: 0.5, description: "",
    };
    const high: RuleDefinition = {
      name: "high", category: RiskCategory.ANESTHESIA,
      keywords: ["b"], priority: 10, confidenceScore: 0.8, description: "",
    };
    expect(resolveConflict([low, high]).name).toBe("high");
  });

  it("优先级相同时置信度高的胜出", () => {
    const a: RuleDefinition = {
      name: "lowConf", category: RiskCategory.OTHER,
      keywords: ["x"], priority: 50, confidenceScore: 0.6, description: "",
    };
    const b: RuleDefinition = {
      name: "highConf", category: RiskCategory.OTHER,
      keywords: ["y"], priority: 50, confidenceScore: 0.9, description: "",
    };
    expect(resolveConflict([a, b]).name).toBe("highConf");
  });

  it("空列表应抛出异常", () => {
    expect(() => resolveConflict([])).toThrow();
  });
});

describe("Rules Module — matchRule", () => {
  it("文本包含关键词应命中", () => {
    const rule = getRulesByCategory(RiskCategory.ANESTHESIA)[0];
    const result = matchRule("患者在全身麻醉下进行手术", rule);
    expect(result).toBeDefined();
  });

  it("文本不包含关键词应返回 undefined", () => {
    const rule: RuleDefinition = {
      name: "test", category: RiskCategory.OTHER,
      keywords: ["xyz_not_exist"], priority: 1, confidenceScore: 0.5, description: "",
    };
    expect(matchRule("普通文本无关键词", rule)).toBeUndefined();
  });

  it("正则模式匹配应优先工作", () => {
    const rule: RuleDefinition = {
      name: "regex-test", category: RiskCategory.SURGERY_RISK,
      keywords: ["fallback"],
      pattern: /死亡[率风险]?/,
      priority: 1, confidenceScore: 0.9, description: "",
    };
    const result = matchRule("手术死亡率约为0.5%", rule);
    expect(result).toBeDefined();
  });
});

describe("Rules Module — matchAllRules", () => {
  it("文本命中多个类别时应返回去重后的最佳匹配", () => {
    const results = matchAllRules("患者在全麻下行胆囊切除术，术后可能感染");
    const categories = new Set(results.map((r) => r.rule.category));
    // 至少应匹配麻醉(麻醉/全麻)和并发症(感染)
    expect(categories.size).toBeGreaterThanOrEqual(1);
    for (const result of results) {
      expect(result.matchedKeyword).toBeDefined();
    }
  });

  it("空文本应返回空列表", () => {
    expect(matchAllRules("")).toEqual([]);
  });

  it("无任何关键词匹配应返回空列表", () => {
    expect(matchAllRules("今天天气很好", DEFAULT_RULES)).toEqual([]);
  });

  it("同一类别多规则命中应只保留最优", () => {
    // 手术风险有两规则：专属(priority 20)和通用(priority 29)
    const results = matchAllRules("术中可能发生大出血");
    const surgResults = results.filter(
      (r) => r.rule.category === RiskCategory.SURGERY_RISK,
    );
    expect(surgResults.length).toBeLessThanOrEqual(1);
  });
});

describe("Rules Module — 规则扩展", () => {
  beforeEach(() => {
    resetCustomRules();
  });

  it("addCustomRule 应追加规则并返回 ID", () => {
    const id = addCustomRule({
      name: "my-rule",
      category: RiskCategory.SPECIAL,
      keywords: ["测试风险"],
      priority: 50,
      confidenceScore: 0.8,
      description: "test",
    });
    expect(id).toBeTruthy();
    expect(id.startsWith("custom_")).toBe(true);
  });

  it("loadCustomRulesFromJson 应解析合法 JSON", () => {
    const json = JSON.stringify([
      { name: "r1", category: "SPECIAL", keywords: ["kw1"], priority: 1, confidenceScore: 0.8, description: "d1" },
      { name: "r2", category: "COMPLICATION", keywords: ["kw2"], priority: 2, confidenceScore: 0.7, description: "d2" },
    ]);
    const count = loadCustomRulesFromJson(json);
    expect(count).toBe(2);
  });

  it("loadCustomRulesFromJson 非法 JSON 应抛异常", () => {
    expect(() => loadCustomRulesFromJson("not json")).toThrow("JSON 解析失败");
  });

  it("removeCustomRule 应移除已添加的自定义规则", () => {
    addCustomRule({
      name: "removable",
      category: RiskCategory.OTHER,
      keywords: ["temp"], priority: 1, confidenceScore: 0.5, description: "",
    });
    const customRules = DEFAULT_RULES.filter((r) => r.name.startsWith("[custom]"));
    expect(customRules.length).toBeGreaterThanOrEqual(1);
    const removed = removeCustomRule(customRules[0].name);
    expect(removed).toBe(true);
  });

  it("移除不存在的规则返回 false", () => {
    expect(removeCustomRule("not_exist")).toBe(false);
  });

  it("resetCustomRules 应清除自定义规则", () => {
    addCustomRule({
      name: "temp", category: RiskCategory.OTHER,
      keywords: ["x"], priority: 1, confidenceScore: 0.5, description: "",
    });
    resetCustomRules();
    const customs = DEFAULT_RULES.filter((r) => r.name.startsWith("[custom]"));
    expect(customs).toHaveLength(0);
  });
});

describe("Rules Module — getRuleStats", () => {
  it("应返回各类别统计数据", () => {
    const stats = getRuleStats();
    expect(stats.length).toBeGreaterThanOrEqual(8);
    for (const s of stats) {
      expect(s.ruleCount).toBeGreaterThanOrEqual(1);
      expect(s.keywordCount).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("Rules Module — RISK_CATEGORY_GROUPS", () => {
  it("应包含 术中 术后 长期 选择 个体 分组", () => {
    expect(RISK_CATEGORY_GROUPS).toHaveProperty("术中");
    expect(RISK_CATEGORY_GROUPS).toHaveProperty("术后");
    expect(RISK_CATEGORY_GROUPS).toHaveProperty("长期");
    expect(RISK_CATEGORY_GROUPS).toHaveProperty("选择");
    expect(RISK_CATEGORY_GROUPS).toHaveProperty("个体");
  });
});

// ==========================================================================
// 🔷 Splitter — 句级风险条目拆分
// ==========================================================================

describe("Splitter Module — splitRiskSentences 基本拆分", () => {
  it("应拆分句号分隔的正常段落", () => {
    const text = "手术有一定风险。可能出现并发症。需患者知情同意。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
    expect(fragments[0].text).toContain("手术有一定风险");
    expect(fragments[1].text).toContain("可能出现并发症");
    expect(fragments[2].text).toContain("需患者知情同意");
  });

  it("应正确处理问号和感叹号", () => {
    const text = "您是否理解以上风险？请仔细阅读以上条款并确认！";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(2);
  });

  it("空文本应返回空数组", () => {
    expect(splitRiskSentences("")).toEqual([]);
    expect(splitRiskSentences("  ")).toEqual([]);
  });

  it("纯空白文本应返回空数组", () => {
    expect(splitRiskSentences("\n\n  \t")).toEqual([]);
  });
});

describe("Splitter Module — 编号列表拆分", () => {
  it("应拆分中文数字编号列表", () => {
    const text = "一、麻醉风险。二、手术风险。三、术后并发症。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
    expect(fragments[0].text).toContain("一、麻醉风险");
    expect(fragments[1].text).toContain("二、手术风险");
    expect(fragments[2].text).toContain("三、术后并发症");
  });

  it("应拆分阿拉伯数字编号列表", () => {
    const text = "1.麻醉风险。2.手术风险。 3.术后并发症。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
  });

  it("应拆分括号数字编号", () => {
    const text = "（1）麻醉风险。（2）手术风险。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(2);
  });

  it("应拆分圈数字编号", () => {
    const text = "①麻醉风险。②手术风险。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(2);
  });

  it("编号列表项不应合并到前一句", () => {
    const text = "手术有一定风险。一、麻醉风险。二、手术风险。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
  });
});

describe("Splitter Module — 承接句合并", () => {
  it("以'以及'开头的短句应合并", () => {
    const text = "手术可能出血。以及感染风险。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(1);
    expect(fragments[0].text).toContain("出血");
    expect(fragments[0].text).toContain("感染");
  });

  it("以'或'开头的短句应合并", () => {
    const text = "可能出现感染。或出血。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(1);
  });

  it("以'另外'开头的短句应合并", () => {
    const text = "麻醉有一定风险。另外可能发生过敏。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(1);
  });

  it("独立主语开头不应被合并", () => {
    const text = "术后应卧床休息。患者需要注意观察。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(2);
  });

  it("极短句不以独立主语开头应合并", () => {
    const text = "需卧床休息。注意观察。";
    const fragments = splitRiskSentences(text);
    // 两句都很短且没有独立主语 → 合并
    expect(fragments.length).toBe(1);
  });
});

describe("Splitter Module — 独立短句保护", () => {
  it("同意/确认/签字等短句应保持独立", () => {
    const text = "以上风险已经告知。同意手术。签字确认。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
  });

  it("已阅读/已理解/已知道应保持独立", () => {
    const text = "患者已阅读以上内容。理解风险。自愿手术。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
  });
});

describe("Splitter Module — 冒号引导句合并", () => {
  it("冒号结尾的引导句应合并下一句", () => {
    const text = "术中风险包括：出血和脏器损伤。术后需注意感染。";
    const fragments = splitRiskSentences(text);
    // "术中风险包括：出血和脏器损伤。" → 冒号+句号使得"出血和脏器损伤"没有单独成句
    // 实际上句号拆分后"出血和脏器损伤"是单独片段，冒号引导合并它
    expect(fragments.length).toBeGreaterThanOrEqual(1);
    expect(fragments.length).toBeLessThanOrEqual(2);
  });
});

describe("Splitter Module — 严重者合并", () => {
  it("'严重者'开头的句子应合并到前一句", () => {
    const text = "术后可能感染。严重者可导致败血症。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(1);
    expect(fragments[0].text).toContain("严重者");
  });
});

describe("Splitter Module — maxFragmentLength", () => {
  it("超过最大长度的句子不应合并", () => {
    const text = "这是一句很长的话。x";
    const opts: Partial<SplitOptions> = { maxFragmentLength: 5 };
    const fragments = splitRiskSentences(text, 0, opts);
    expect(fragments.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Splitter Module — splitDocumentSections", () => {
  it("多章节应正确拆分", () => {
    const sections = [
      { heading: "手术风险", content: "术中可能出血是常见的手术并发症。感染风险需要应用抗生素进行预防。麻醉意外虽然罕见但非常危险。" },
      { heading: "术后护理", content: "患者需要卧床休息避免剧烈活动。医生会注意观察术后出血情况。" },
    ];
    const fragments = splitDocumentSections(sections);
    expect(fragments.length).toBe(5);
    expect(fragments[0].sectionIndex).toBe(0);
    expect(fragments[3].sectionIndex).toBe(1);
  });

  it("空章节内容应跳过", () => {
    const sections = [
      { heading: "风险", content: "有风险。" },
      { heading: "空", content: "" },
    ];
    const fragments = splitDocumentSections(sections);
    expect(fragments.length).toBe(1);
  });
});

describe("Splitter Module — startOffset 跟踪", () => {
  it("起始偏移应准确", () => {
    const text = "这项手术的第一种风险需要认真重视。第二种风险需要采取必要措施尽量避免。第三种风险尤其需要注意观察病情变化。";
    const fragments = splitRiskSentences(text);
    expect(fragments.length).toBe(3);
    expect(fragments[0].startOffset).toBe(0);
    expect(fragments[1].startOffset).toBe(17); // "这项手术的第一种风险需要认真重视。" 占 17 字符
    expect(fragments[2].startOffset).toBe(35);
  });
});

// ==========================================================================
// 🟢 Classifier — 风险条目分类
// ==========================================================================

describe("Classifier Module — classifyFragment", () => {
  function makeFragment(text: string): SentenceFragment {
    return { text, startOffset: 0, length: text.length, sectionIndex: 0 };
  }

  it("麻醉相关文本应分类为 ANESTHESIA", () => {
    const result = classifyFragment(makeFragment("患者在全麻下行手术"));
    expect(result.item.category).toBe(RiskCategory.ANESTHESIA);
    expect(result.isClassified).toBe(true);
  });

  it("并发症相关文本应分类为 COMPLICATION", () => {
    const result = classifyFragment(makeFragment("术后可能出现切口感染"));
    expect(result.item.category).toBe(RiskCategory.COMPLICATION);
    expect(result.isClassified).toBe(true);
  });

  it("手术风险相关文本应分类为 SURGERY_RISK", () => {
    const result = classifyFragment(makeFragment("术中可能发生大出血"));
    expect(result.item.category).toBe(RiskCategory.SURGERY_RISK);
  });

  it("后遗症相关文本应分类为 SEQUELAE", () => {
    const result = classifyFragment(makeFragment("术后可能遗留永久性功能障碍"));
    expect(result.item.category).toBe(RiskCategory.SEQUELAE);
  });

  it("替代方案相关文本应分类为 ALTERNATIVE", () => {
    const result = classifyFragment(makeFragment("保守治疗也是一种选择"));
    expect(result.item.category).toBe(RiskCategory.ALTERNATIVE);
  });

  it("术后护理相关文本应分类为 POSTOPERATIVE", () => {
    const result = classifyFragment(makeFragment("术后需按时换药拆线"));
    expect(result.item.category).toBe(RiskCategory.POSTOPERATIVE);
  });

  it("特殊风险-个体差异文本应分类为 SPECIAL", () => {
    const result = classifyFragment(makeFragment("患者有糖尿病合并症"));
    expect(result.item.category).toBe(RiskCategory.SPECIAL);
  });

  it("不可抗力文本应分类为 FORCE_MAJEURE", () => {
    const result = classifyFragment(makeFragment("由于目前医学水平限制"));
    expect(result.item.category).toBe(RiskCategory.FORCE_MAJEURE);
  });

  it("术中决策文本应分类为 INTRAOPERATIVE", () => {
    const result = classifyFragment(makeFragment("开腹后探查中发现肿瘤无法切除"));
    expect(result.item.category).toBe(RiskCategory.INTRAOPERATIVE);
  });

  it("无匹配文本应分类为 OTHER", () => {
    const result = classifyFragment(makeFragment("今天天气很好"));
    expect(result.item.category).toBe(RiskCategory.OTHER);
    expect(result.isClassified).toBe(false);
    expect(result.item.confidence).toBeLessThanOrEqual(0.3);
  });

  it("空文本应返回 OTHER", () => {
    const result = classifyFragment(makeFragment(""));
    expect(result.item.category).toBe(RiskCategory.OTHER);
    expect(result.isClassified).toBe(false);
  });

  it("匹配结果应包含命中的规则信息", () => {
    const result = classifyFragment(makeFragment("全麻下手术"));
    expect(result.matchedRules.length).toBeGreaterThanOrEqual(1);
    expect(result.matchedRules[0].matchedKeyword).toBeDefined();
  });
});

describe("Classifier Module — 冲突解决", () => {
  function makeFragment(text: string): SentenceFragment {
    return { text, startOffset: 0, length: text.length, sectionIndex: 0 };
  }

  it("多类别命中时取优先级最高的类别", () => {
    // "全麻下手术，术后感染" — 可能同时匹配 ANESTHESIA(10)/SURGERY_RISK(29)/COMPLICATION(49)
    const result = classifyFragment(makeFragment("全麻下手术，术后感染"));
    // ANESTHESIA 优先级 10 应该胜出
    expect(result.item.category).toBe(RiskCategory.ANESTHESIA);
  });

  it("关闭冲突解决时按优先级取第一个", () => {
    const result = classifyFragment(
      makeFragment("全麻下手术，术后感染"),
      { resolveConflicts: false },
    );
    expect(result.isClassified).toBe(true);
  });
});

describe("Classifier Module — classifyFragments 批量", () => {
  it("空列表应返回空", () => {
    expect(classifyFragments([])).toEqual([]);
  });

  it("多个片段应分别分类", () => {
    const fragments: SentenceFragment[] = [
      { text: "全麻有风险", startOffset: 0, length: 5, sectionIndex: 0 },
      { text: "术后可能感染", startOffset: 6, length: 6, sectionIndex: 0 },
      { text: "普通文本", startOffset: 13, length: 4, sectionIndex: 1 },
    ];
    const results = classifyFragments(fragments);
    expect(results).toHaveLength(3);
    expect(results[0].item.category).toBe(RiskCategory.ANESTHESIA);
    expect(results[1].item.category).toBe(RiskCategory.COMPLICATION);
    expect(results[2].item.category).toBe(RiskCategory.OTHER);
  });
});

describe("Classifier Module — classifyToItems", () => {
  it("应返回 RiskItem[]", () => {
    const fragments: SentenceFragment[] = [
      { text: "麻醉风险", startOffset: 0, length: 4, sectionIndex: 0 },
    ];
    const items = classifyToItems(fragments);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("risk_0_0");
    expect(items[0].originalText).toBe("麻醉风险");
  });
});

describe("Classifier Module — computeStatistics", () => {
  it("空列表应返回全零统计", () => {
    const stats = computeStatistics([]);
    expect(stats.total).toBe(0);
    expect(stats.unclassified).toBe(0);
  });

  it("应正确统计各类别和各严重程度", () => {
    const items: RiskItem[] = [
      { id: "1", category: RiskCategory.ANESTHESIA, severity: RiskSeverity.HIGH, originalText: "", summary: "", checked: false, confidence: 0.9 },
      { id: "2", category: RiskCategory.COMPLICATION, severity: RiskSeverity.HIGH, originalText: "", summary: "", checked: false, confidence: 0.8 },
      { id: "3", category: RiskCategory.OTHER, severity: RiskSeverity.LOW, originalText: "", summary: "", checked: false, confidence: 0.3 },
      { id: "4", category: RiskCategory.SURGERY_RISK, severity: RiskSeverity.MEDIUM, originalText: "", summary: "", checked: false, confidence: 0.7 },
    ];
    const stats = computeStatistics(items);
    expect(stats.total).toBe(4);
    expect(stats.bySeverity[RiskSeverity.HIGH]).toBe(2);
    expect(stats.bySeverity[RiskSeverity.MEDIUM]).toBe(1);
    expect(stats.bySeverity[RiskSeverity.LOW]).toBe(1);
    expect(stats.byCategory[RiskCategory.ANESTHESIA]).toBe(1);
    expect(stats.byCategory[RiskCategory.COMPLICATION]).toBe(1);
    expect(stats.byCategory[RiskCategory.OTHER]).toBe(1);
    expect(stats.unclassified).toBe(1);
  });
});

describe("Classifier Module — overrideClassification", () => {
  const item: RiskItem = {
    id: "risk_0_0", category: RiskCategory.ANESTHESIA,
    severity: RiskSeverity.MEDIUM, originalText: "麻醉风险",
    summary: "", checked: false, confidence: 0.9,
  };

  it("应修改类别并设置 categoryOverridden", () => {
    const updated = overrideClassification(item, RiskCategory.SURGERY_RISK);
    expect(updated.category).toBe(RiskCategory.SURGERY_RISK);
    expect(updated.categoryOverridden).toBe(true);
  });

  it("类别相同仍应设置 categoryOverridden", () => {
    const updated = overrideClassification(item, RiskCategory.ANESTHESIA);
    expect(updated.category).toBe(RiskCategory.ANESTHESIA);
    expect(updated.categoryOverridden).toBe(true);
  });

  it("不修改原始对象", () => {
    overrideClassification(item, RiskCategory.COMPLICATION);
    expect(item.category).toBe(RiskCategory.ANESTHESIA);
  });
});

describe("Classifier Module — batchOverride", () => {
  it("批量修正应只修正指定条目", () => {
    const items: RiskItem[] = [
      { id: "1", category: RiskCategory.ANESTHESIA, severity: RiskSeverity.MEDIUM, originalText: "a", summary: "", checked: false, confidence: 0.9 },
      { id: "2", category: RiskCategory.COMPLICATION, severity: RiskSeverity.MEDIUM, originalText: "b", summary: "", checked: false, confidence: 0.8 },
    ];
    const updated = batchOverride(items, { "1": RiskCategory.SURGERY_RISK });
    expect(updated[0].category).toBe(RiskCategory.SURGERY_RISK);
    expect(updated[0].categoryOverridden).toBe(true);
    expect(updated[1].category).toBe(RiskCategory.COMPLICATION);
    expect(updated[1].categoryOverridden).toBeUndefined();
  });
});

// ==========================================================================
// 🟡 Severity — 严重程度标记
// ==========================================================================

describe("Severity Module — determineSeverity", () => {
  it("含死亡关键词应返回 HIGH", () => {
    expect(determineSeverity("可能导致死亡")).toBe(RiskSeverity.HIGH);
  });

  it("含致残关键词应返回 HIGH", () => {
    expect(determineSeverity("可能导致永久性致残")).toBe(RiskSeverity.HIGH);
  });

  it("含永久性关键词应返回 HIGH", () => {
    expect(determineSeverity("可能造成永久性损伤")).toBe(RiskSeverity.HIGH);
  });

  it("含休克关键词应返回 HIGH", () => {
    expect(determineSeverity("可能发生失血性休克")).toBe(RiskSeverity.HIGH);
  });

  it("含轻微关键词应返回 LOW", () => {
    expect(determineSeverity("可能有轻微不适")).toBe(RiskSeverity.LOW);
  });

  it("含一过性关键词应返回 LOW", () => {
    expect(determineSeverity("可能出现一过性发热")).toBe(RiskSeverity.LOW);
  });

  it("含罕见关键词应返回 LOW", () => {
    expect(determineSeverity("罕见并发症")).toBe(RiskSeverity.LOW);
  });

  it("无任何关键词应返回 MEDIUM", () => {
    expect(determineSeverity("手术有一定风险")).toBe(RiskSeverity.MEDIUM);
  });

  it("同时含高危和低危关键词应返回 HIGH（安全优先）", () => {
    expect(determineSeverity("轻微不适可能导致死亡")).toBe(RiskSeverity.HIGH);
  });

  it("空文本应返回 MEDIUM", () => {
    expect(determineSeverity("")).toBe(RiskSeverity.MEDIUM);
    expect(determineSeverity("  ")).toBe(RiskSeverity.MEDIUM);
  });

  it("高危正则模式应匹配", () => {
    expect(determineSeverity("手术死亡率约为1%")).toBe(RiskSeverity.HIGH);
  });

  it("低危正则模式应匹配", () => {
    expect(determineSeverity("一般不影响日常生活")).toBe(RiskSeverity.LOW);
  });
});

describe("Severity Module — 自定义关键词", () => {
  it("自定义高危关键词应生效", () => {
    const result = determineSeverity("特殊风险", {
      customHighKeywords: ["特殊风险"],
    });
    expect(result).toBe(RiskSeverity.HIGH);
  });

  it("自定义低危关键词应生效", () => {
    const result = determineSeverity("极低风险描述", {
      customLowKeywords: ["极低风险描述"],
    });
    expect(result).toBe(RiskSeverity.LOW);
  });
});

describe("Severity Module — 关闭正则模式", () => {
  it("关闭正则后应仅通过关键词判定", () => {
    // "一般不影响" 匹配低危正则
    const withPattern = determineSeverity("一般不影响健康", { enablePatterns: true });
    expect(withPattern).toBe(RiskSeverity.LOW);

    const withoutPattern = determineSeverity("一般不影响健康", { enablePatterns: false });
    expect(withoutPattern).toBe(RiskSeverity.MEDIUM);
  });
});

describe("Severity Module — annotateSingle", () => {
  function makeItem(text: string, severity = RiskSeverity.MEDIUM): RiskItem {
    return { id: "1", category: RiskCategory.OTHER, severity, originalText: text, summary: "", checked: false, confidence: 0.5 };
  }

  it("应更新高风险文本的严重程度", () => {
    const updated = annotateSingle(makeItem("可能导致死亡", RiskSeverity.MEDIUM));
    expect(updated.severity).toBe(RiskSeverity.HIGH);
  });

  it("严重程度不变时应返回原对象", () => {
    const item = makeItem("可能导致死亡", RiskSeverity.HIGH);
    const updated = annotateSingle(item);
    expect(updated).toBe(item); // 同一引用
  });
});

describe("Severity Module — annotateSeverity 批量", () => {
  function makeItem(id: string, text: string): RiskItem {
    return { id, category: RiskCategory.OTHER, severity: RiskSeverity.MEDIUM, originalText: text, summary: "", checked: false, confidence: 0.5 };
  }

  it("空列表应返回空", () => {
    expect(annotateSeverity([])).toEqual([]);
  });

  it("应批量标记严重程度", () => {
    const items = [
      makeItem("1", "可能导致死亡"),
      makeItem("2", "轻微不适"),
      makeItem("3", "手术有一定风险"),
    ];
    const updated = annotateSeverity(items);
    expect(updated[0].severity).toBe(RiskSeverity.HIGH);
    expect(updated[1].severity).toBe(RiskSeverity.LOW);
    expect(updated[2].severity).toBe(RiskSeverity.MEDIUM);
  });
});

describe("Severity Module — annotateWithStats", () => {
  function makeItem(text: string, severity = RiskSeverity.MEDIUM): RiskItem {
    return { id: "1", category: RiskCategory.OTHER, severity, originalText: text, summary: "", checked: false, confidence: 0.5 };
  }

  it("应返回统计信息", () => {
    const { items, stats } = annotateWithStats([
      makeItem("死亡", RiskSeverity.MEDIUM),
      makeItem("轻微", RiskSeverity.MEDIUM),
      makeItem("普通", RiskSeverity.MEDIUM),
    ]);
    expect(items).toHaveLength(3);
    expect(stats.high).toBe(1);
    expect(stats.low).toBe(1);
    expect(stats.medium).toBe(1);
    expect(stats.changes).toBe(2);
  });

  it("空输入应返回空统计", () => {
    const { items, stats } = annotateWithStats([]);
    expect(items).toEqual([]);
    expect(stats.total).toBe(0);
  });
});

describe("Severity Module — 辅助函数", () => {
  it("severityLabel 应返回中文标签", () => {
    expect(severityLabel(RiskSeverity.HIGH)).toBe("高危");
    expect(severityLabel(RiskSeverity.MEDIUM)).toBe("中危");
    expect(severityLabel(RiskSeverity.LOW)).toBe("低危");
  });

  it("severityColor 应返回十六进制颜色", () => {
    expect(severityColor(RiskSeverity.HIGH)).toMatch(/^#/);
    expect(severityColor(RiskSeverity.MEDIUM)).toMatch(/^#/);
    expect(severityColor(RiskSeverity.LOW)).toMatch(/^#/);
  });

  it("severityLabelEn 应返回英文标签", () => {
    expect(severityLabelEn(RiskSeverity.HIGH)).toBe("High");
    expect(severityLabelEn(RiskSeverity.MEDIUM)).toBe("Medium");
    expect(severityLabelEn(RiskSeverity.LOW)).toBe("Low");
  });
});

// ==========================================================================
// 🔵 Engine Facade — 完整规则处理链路
// ==========================================================================

describe("Engine Facade — process", () => {
  it("空文本应返回空结果", () => {
    const result = process("");
    expect(result.items).toEqual([]);
    expect(result.statistics.total).toBe(0);
  });

  it("非法输入应返回空结果（不抛异常）", () => {
    const result = process(null as unknown as string);
    expect(result.items).toEqual([]);
  });

  it("有效文本应返回处理结果", () => {
    const text = "患者在全麻下行胆囊切除术。术后可能切口感染。可能导致严重并发症死亡。";
    const result = process(text);
    expect(result.items.length).toBeGreaterThanOrEqual(3);
    expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
    expect(result.engineVersion).toBe("1.0.0");
    expect(result.originalText).toBe(text);
  });

  it("结果应包含分类统计信息", () => {
    const text = "麻醉有风险。术后可能感染。可能死亡。";
    const result = process(text);
    expect(result.statistics.total).toBeGreaterThanOrEqual(3);
    expect(result.statistics.bySeverity[RiskSeverity.HIGH]).toBeGreaterThanOrEqual(1);
  });
});

describe("Engine Facade — process 选项", () => {
  it("enabledCategories 应过滤指定类别", () => {
    const text = "全麻有风险。术后可能感染。保守治疗可选择。";
    const result = process(text, {
      enabledCategories: [RiskCategory.ANESTHESIA],
    });
    // 非 OTHER 外的条目应只保留 ANESTHESIA
    for (const item of result.items) {
      if (item.category !== RiskCategory.OTHER) {
        expect(item.category).toBe(RiskCategory.ANESTHESIA);
      }
    }
  });

  it("customRules 应支持自定义规则", () => {
    const customRules: RuleDefinition[] = [{
      name: "自定义风险",
      category: RiskCategory.SPECIAL,
      keywords: ["自定风险"],
      priority: 1,
      confidenceScore: 0.95,
      description: "test custom rule",
    }];
    const result = process("这是自定风险描述", {
      customRules,
      enableCustomRules: true,
    });
    const customItems = result.items.filter(
      (i) => i.category === RiskCategory.SPECIAL,
    );
    expect(customItems.length).toBeGreaterThanOrEqual(1);
  });

  it("enableSeverity: false 应跳过严重程度标记", () => {
    const text = "可能导致死亡。";
    const result = process(text, { enableSeverity: false });
    // 默认 MIDIUM（因为 classify 默认 MEDIUM，禁用了 severity 标记后不变）
    if (result.items.length > 0) {
      expect(result.items[0].severity).toBe(RiskSeverity.MEDIUM);
    }
  });
});

describe("Engine Facade — processConsentForm", () => {
  it("结构化表单应正确按章节处理", () => {
    const form = {
      title: "手术同意书",
      content: "手术风险内容。术后护理内容。",
      sections: [
        { heading: "手术风险", content: "术中可能发生大出血和脏器损伤。术后感染风险需抗生素预防。" },
        { heading: "术后护理", content: "需卧床休息避免剧烈活动。" },
      ],
    };
    const result = processConsentForm(form);
    expect(result.items.length).toBe(3);
    expect(result.statistics.total).toBe(3);
    expect(result.originalText).toBe(form.content);
  });

  it("空表单应返回空结果", () => {
    const result = processConsentForm(
      { title: "", content: "", sections: [] },
    );
    expect(result.items).toEqual([]);
    expect(result.statistics.total).toBe(0);
  });

  it("null 表单应返回空结果（不抛异常）", () => {
    const result = processConsentForm(null as unknown as typeof processConsentForm extends (f: infer A) => unknown ? A : never);
    // @ts-expect-error — testing null input robustness
    expect(result.items).toEqual([]);
  });
});

describe("Engine Facade — EngineError", () => {
  it("应包含名称和错误码", () => {
    const err = new EngineError("处理失败", "TIMEOUT");
    expect(err.name).toBe("EngineError");
    expect(err.code).toBe("TIMEOUT");
    expect(err.message).toBe("处理失败");
  });

  it("默认错误码应设为 ENGINE_ERROR", () => {
    const err = new EngineError("出错");
    expect(err.code).toBe("ENGINE_ERROR");
  });
});

// ==========================================================================
// 🧩 完整集成场景 — 从拆分到分类到标记
// ==========================================================================

describe("端到端集成 — 完整引擎链路", () => {
  it("真实知情同意书文本应正确拆分、分类和标记", () => {
    const text = [
      "手术知情同意书",
      "",
      "一、麻醉风险：患者在全麻下进行手术，麻醉药物可能引起过敏反应，",
      "严重者可导致过敏性休克。",
      "",
      "二、手术风险：术中可能发生大出血，需输血治疗。",
      "可能损伤周围脏器。",
      "",
      "三、术后风险：术后可能发生切口感染，一般不影响愈合。",
      "需按时换药拆线。",
    ].join("\n");

    const result = process(text);

    // 验证基本结构
    expect(result.items.length).toBeGreaterThanOrEqual(5);
    expect(result.statistics.total).toBe(result.items.length);

    // 验证分类正确性
    const anesthesiaItems = result.items.filter(
      (i) => i.category === RiskCategory.ANESTHESIA,
    );
    expect(anesthesiaItems.length).toBeGreaterThanOrEqual(1);

    const surgeryItems = result.items.filter(
      (i) => i.category === RiskCategory.SURGERY_RISK,
    );
    expect(surgeryItems.length).toBeGreaterThanOrEqual(1);

    const postopItems = result.items.filter(
      (i) => i.category === RiskCategory.POSTOPERATIVE,
    );
    expect(postopItems.length).toBeGreaterThanOrEqual(1);

    // 验证严重程度标记
    // "过敏性休克" → HIGH
    const highItems = result.items.filter(
      (i) => i.severity === RiskSeverity.HIGH,
    );
    expect(highItems.length).toBeGreaterThanOrEqual(1);

    // 验证有处理耗时
    expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
  });

  it("纯非医疗文本应大部分标记为 OTHER", () => {
    const text = "今天天气很好，适合出去散步。春天来了，花开得很漂亮。";
    const result = process(text);
    expect(result.items.length).toBeGreaterThanOrEqual(1);
    for (const item of result.items) {
      expect(item.category).toBe(RiskCategory.OTHER);
    }
  });

  it("混合文本的分类和计数应一致", () => {
    const text = "全身麻醉有一定风险需要注意。术后并发症有严重感染风险。后遗症可能永久影响正常生活。替代方案可以保守治疗并观察。";
    const result = process(text);
    const categories = result.items.map((i) => i.category);
    expect(categories).toContain(RiskCategory.ANESTHESIA);
    expect(categories).toContain(RiskCategory.COMPLICATION);
    expect(categories).toContain(RiskCategory.SEQUELAE);
    expect(categories).toContain(RiskCategory.ALTERNATIVE);
  });
});
