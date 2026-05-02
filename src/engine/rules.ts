/**
 * 风险类别规则模板
 *
 * 定义知情同意书中常见风险类别的识别规则。
 * 每条规则包含关键词列表和正则模式，用于匹配不同风险类别的文本。
 *
 * 规则设计原则：
 *   1. 关键词覆盖：每个类别覆盖 8–15 个高频中文关键词
 *   2. 优先级排序：专属高优先级关键词优先匹配，通用低优先级在后
 *   3. 可配置扩展：外部可通过 addRule() / loadRules() 注入自定义规则
 *   4. 冲突解决：同一条文本命中多个规则时，取优先级最高且置信度最高的分类
 */

import type { RuleDefinition } from "../types/index.js";
import { RiskCategory } from "../types/index.js";

// ===== 默认规则定义 =====

/**
 * 全套默认风险类别匹配规则
 *
 * 按优先级降序排列（数字越小优先级越高）。
 * 各类别中的关键词按匹配强度从强到弱排列。
 */
export const DEFAULT_RULES: RuleDefinition[] = [
  // ===============================================
  // 麻醉风险（优先级 10–19）
  // ===============================================
  {
    name: "麻醉风险-专属",
    category: RiskCategory.ANESTHESIA,
    keywords: [
      "麻醉",
      "麻药",
      "麻醉意外",
      "全麻",
      "椎管内麻醉",
      "局麻",
      "麻醉并发症",
      "麻-醉",
      "气管插管",
      "麻醉药物",
    ],
    priority: 10,
    confidenceScore: 0.9,
    description: "匹配明确提及麻醉操作或麻醉药物的风险描述",
  },
  {
    name: "麻醉风险-通用",
    category: RiskCategory.ANESTHESIA,
    keywords: [
      "麻-醉-意-外",
      "麻药过敏",
      "麻醉诱导",
      "苏醒延迟",
      "麻醉相关",
    ],
    priority: 19,
    confidenceScore: 0.7,
    description: "匹配麻醉相关的通用风险描述",
  },

  // ===============================================
  // 手术风险（优先级 20–29）
  // ===============================================
  {
    name: "手术风险-专属",
    category: RiskCategory.SURGERY_RISK,
    keywords: [
      "手术风险",
      "术中",
      "术中出现",
      "术中大出血",
      "手术损伤",
      "术-中",
      "手术操作",
      "术区",
      "手术探查",
      "切除过程中",
      "手术野",
      "手术入路",
      "术中发现",
    ],
    priority: 20,
    confidenceScore: 0.9,
    description: "匹配术中操作相关的直接风险描述",
  },
  {
    name: "手术风险-通用",
    category: RiskCategory.SURGERY_RISK,
    keywords: [
      "手术创伤",
      "手术应激",
      "出血",
      "大出血",
      "失血",
      "输血",
      "血管损伤",
      "脏器损伤",
      "神经损伤",
      "副损伤",
    ],
    priority: 29,
    confidenceScore: 0.7,
    description: "匹配手术过程中可能发生的通用损伤风险",
  },

  // ===============================================
  // 术中风险（优先级 30–39）
  // ===============================================
  {
    name: "术中风险-专属",
    category: RiskCategory.INTRAOPERATIVE,
    keywords: [
      "术中改行",
      "术中变更",
      "术中冰冻",
      "术中病理",
      "术中决定",
      "探查中发现",
      "开腹后",
      "开胸后",
      "术中转",
      "改为",
    ],
    priority: 30,
    confidenceScore: 0.85,
    description: "匹配术中根据实际情况改变手术方案的描述",
  },
  {
    name: "术中风险-通用",
    category: RiskCategory.INTRAOPERATIVE,
    keywords: [
      "根据术中情况",
      "视术中情况",
      "术中所见",
      "扩大切除",
      "改变术式",
      "变更手术",
      "补充手术",
      "追加手术",
      "无法切除",
    ],
    priority: 39,
    confidenceScore: 0.7,
    description: "匹配术中医生的决策性描述",
  },

  // ===============================================
  // 并发症（优先级 40–49）
  // ===============================================
  {
    name: "并发症-专属",
    category: RiskCategory.COMPLICATION,
    keywords: [
      "并发症",
      "并发",
      "感染",
      "出血",
      "血栓",
      "栓塞",
      "梗塞",
      "梗死",
      "穿孔",
      "破裂",
      "瘘",
      "吻合口瘘",
      "积液",
      "血肿",
      "气胸",
      "血气胸",
    ],
    priority: 40,
    confidenceScore: 0.9,
    description: "匹配术后可能发生的各种并发症",
  },
  {
    name: "并发症-通用",
    category: RiskCategory.COMPLICATION,
    keywords: [
      "肺不张",
      "肺部感染",
      "切口感染",
      "切口裂开",
      "切口愈合不良",
      "深静脉血栓",
      "DVT",
      "心律失常",
      "心肌梗死",
      "心衰",
      "心力衰竭",
      "急性肾衰",
      "肾功能不全",
      "肝功能损害",
      "应激性溃疡",
      "肠梗阻",
      "粘连",
      "肠粘连",
      "压疮",
      "褥疮",
      "尿潴留",
      "尿路感染",
      "败血症",
      "菌血症",
      "脓毒症",
      "MODS",
      "多器官功能",
      "DIC",
      "弥漫性血管内凝血",
    ],
    priority: 49,
    confidenceScore: 0.75,
    description: "匹配各类具体并发症名称",
  },

  // ===============================================
  // 后遗症（优先级 50–59）
  // ===============================================
  {
    name: "后遗症-专属",
    category: RiskCategory.SEQUELAE,
    keywords: [
      "后遗症",
      "遗留",
      "留下",
      "永久性",
      "终身",
      "不可逆",
      "长期",
      "慢性",
      "功能不全",
      "功能障碍",
      "功能丧失",
      "功能受损",
    ],
    priority: 50,
    confidenceScore: 0.85,
    description: "匹配手术或疾病可能导致的后遗症描述",
  },
  {
    name: "后遗症-通用",
    category: RiskCategory.SEQUELAE,
    keywords: [
      "瘫痪",
      "截瘫",
      "偏瘫",
      "失语",
      "失禁",
      "大小便失禁",
      "残疾",
      "畸形",
      "外观影响",
      "疤痕",
      "瘢痕",
      "面容改变",
      "肢体活动受限",
      "感觉异常",
      "麻木",
      "疼痛",
      "吞咽困难",
      "声音嘶哑",
      "呛咳",
      "言语不清",
    ],
    priority: 59,
    confidenceScore: 0.7,
    description: "匹配各类具体的后遗症或长期影响描述",
  },

  // ===============================================
  // 替代方案（优先级 60–69）
  // ===============================================
  {
    name: "替代方案-专属",
    category: RiskCategory.ALTERNATIVE,
    keywords: [
      "替代方案",
      "替代治疗",
      "保守治疗",
      "非手术治疗",
      "药物治疗",
      "放疗",
      "放射治疗",
      "化疗",
      "化学治疗",
      "介入治疗",
      "不手术",
      "不做手术",
      "放弃手术",
      "随诊观察",
      "定期复查",
      "保守",
      "药物",
    ],
    priority: 60,
    confidenceScore: 0.9,
    description: "匹配替代治疗方案或保守治疗方式的描述",
  },
  {
    name: "替代方案-通用",
    category: RiskCategory.ALTERNATIVE,
    keywords: [
      "其他治疗",
      "另一种方案",
      "可以选择",
      "可选择",
      "可供选择",
      "不同方案",
      "多种方案",
      "治疗选择",
      "治疗方案",
      "疗效不确定",
      "疗效不确切",
    ],
    priority: 69,
    confidenceScore: 0.65,
    description: "匹配提及多种治疗选择的通用描述",
  },

  // ===============================================
  // 术后风险（优先级 70–79）
  // ===============================================
  {
    name: "术后风险-专属",
    category: RiskCategory.POSTOPERATIVE,
    keywords: [
      "术后",
      "手术后",
      "切口",
      "伤口",
      "引流",
      "引流管",
      "拔管",
      "拆线",
      "换药",
      "术后恢复",
      "术后随访",
      "复查",
      "康复",
      "复诊",
    ],
    priority: 70,
    confidenceScore: 0.85,
    description: "匹配术后恢复过程中的风险描述",
  },
  {
    name: "术后风险-通用",
    category: RiskCategory.POSTOPERATIVE,
    keywords: [
      "住院期间",
      "出院后",
      "居家",
      "在家",
      "卧床",
      "制动",
      "禁食",
      "饮食",
      "活动",
      "功能锻炼",
      "护理",
      "注意事项",
      "遵医嘱",
    ],
    priority: 79,
    confidenceScore: 0.55,
    description: "匹配术后护理和康复相关的通用描述",
  },

  // ===============================================
  // 特殊风险 - 个体差异（优先级 80–89）
  // ===============================================
  {
    name: "特殊风险-专属",
    category: RiskCategory.SPECIAL,
    keywords: [
      "个体差异",
      "过敏",
      "过敏史",
      "过敏体质",
      "药物过敏",
      "特殊体质",
      "特异体质",
      "基础疾病",
      "合并症",
      "并存病",
      "既往史",
      "过去史",
    ],
    priority: 80,
    confidenceScore: 0.85,
    description: "匹配患者个体差异导致的特殊风险",
  },
  {
    name: "特殊风险-通用",
    category: RiskCategory.SPECIAL,
    keywords: [
      "年迈",
      "高龄",
      "年龄",
      "肥胖",
      "糖尿病",
      "高血压",
      "心脏病",
      "肾功能",
      "肝功能",
      "营养不良",
      "免疫",
      "妊娠",
      "孕妇",
      "哺乳",
    ],
    priority: 89,
    confidenceScore: 0.6,
    description: "匹配患者基础状况导致的差异风险",
  },

  // ===============================================
  // 不可抗力（优先级 90–99）
  // ===============================================
  {
    name: "不可抗力-专属",
    category: RiskCategory.FORCE_MAJEURE,
    keywords: [
      "不可抗力",
      "意外",
      "突发事件",
      "自然灾害",
      "疫情",
      "非医疗",
      "无法预料",
      "不可预见",
      "难以避免",
      "难以预料",
    ],
    priority: 90,
    confidenceScore: 0.85,
    description: "匹配不可抗力和突发事件风险",
  },
  {
    name: "不可抗力-通用",
    category: RiskCategory.FORCE_MAJEURE,
    keywords: [
      "目前医学",
      "医疗水平",
      "现有技术",
      "医学局限",
      "科技水平",
      "条件限制",
      "设备故障",
      "停电",
    ],
    priority: 99,
    confidenceScore: 0.5,
    description: "匹配医疗技术局限导致的不可预测风险",
  },
];

// ===== 规则管理 =====

/**
 * 获取指定类别的默认规则
 */
export function getRulesByCategory(category: RiskCategory): RuleDefinition[] {
  return DEFAULT_RULES.filter((r) => r.category === category);
}

/**
 * 按优先级排序获取规则（高优先级在前）
 *
 * 优先级数字越小越优先。
 * 同优先级时，confidenceScore 高的优先。
 */
export function getRulesSortedByPriority(
  rules?: RuleDefinition[],
): RuleDefinition[] {
  const target = rules ?? DEFAULT_RULES;
  return [...target].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.confidenceScore - a.confidenceScore;
  });
}

/**
 * 规则冲突解决
 *
 * 同一条文本命中多个规则时，采用以下策略：
 *   1. 优先级最高的规则胜出
 *   2. 优先级相同时，置信度最高的胜出
 *   3. 仍相同则返回第一个匹配的规则
 *
 * @param matches  命中的规则列表（已按匹配强度排序）
 * @returns        选中的最优规则
 */
export function resolveConflict(matches: RuleDefinition[]): RuleDefinition {
  if (matches.length === 0) {
    throw new Error("resolveConflict 要求至少传入 1 条匹配规则");
  }
  if (matches.length === 1) return matches[0];

  // 按优先级升序（高优先级在前）→ 置信度降序排列
  const sorted = [...matches].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.confidenceScore - a.confidenceScore;
  });
  return sorted[0];
}

/**
 * 测试文本是否命中指定规则
 *
 * @returns 命中的关键词（未命中返回 undefined）
 */
export function matchRule(
  text: string,
  rule: RuleDefinition,
): string | undefined {
  // 先测试正则模式（若存在）
  if (rule.pattern) {
    if (rule.pattern.test(text)) {
      // 返回第一个关键词作为匹配标识
      return rule.keywords[0] ?? rule.pattern.source;
    }
  }

  // 再测试关键词
  for (const kw of rule.keywords) {
    if (text.includes(kw)) {
      return kw;
    }
  }

  return undefined;
}

/**
 * 对一段文本运行所有规则，返回命中的规则列表（已去冲突）
 *
 * @param text  待检测文本
 * @param rules 规则列表（不传则使用 DEFAULT_RULES）
 * @returns     命中结果列表（按优先级降序）
 */
export interface RuleMatchResult {
  /** 命中的规则 */
  rule: RuleDefinition;
  /** 触发匹配的关键词 */
  matchedKeyword: string;
}

/**
 * 运行所有规则匹配文本
 *
 * 对同一段文本，可能有多个规则命中。
 * 返回去重后的结果（每种类别只保留最佳匹配）。
 */
export function matchAllRules(
  text: string,
  rules?: RuleDefinition[],
): RuleMatchResult[] {
  const target = rules ?? DEFAULT_RULES;
  const results: RuleMatchResult[] = [];

  // 先收集所有命中
  for (const rule of target) {
    const matched = matchRule(text, rule);
    if (matched) {
      results.push({ rule, matchedKeyword: matched });
    }
  }

  // 按类别去重，每种类别只保留优先级最高的匹配
  const bestPerCategory = new Map<RiskCategory, RuleMatchResult>();
  for (const result of results) {
    const existing = bestPerCategory.get(result.rule.category);
    if (!existing || result.rule.priority < existing.rule.priority) {
      bestPerCategory.set(result.rule.category, result);
    }
  }

  // 按优先级排序返回
  return [...bestPerCategory.values()].sort(
    (a, b) => a.rule.priority - b.rule.priority,
  );
}

// ===== 规则扩展 =====

/** 自定义规则 ID 计数器 */
let customRuleIdCounter = 0;

/**
 * 添加自定义规则
 *
 * @param rule  自定义规则定义（name 会自动加上前缀避免与内置规则冲突）
 * @returns     生成的规则 ID
 */
export function addCustomRule(rule: RuleDefinition): string {
  const id = `custom_${++customRuleIdCounter}_${Date.now()}`;
  DEFAULT_RULES.push({
    ...rule,
    name: `[custom] ${rule.name}`,
  });
  return id;
}

/**
 * 从 JSON 字符串加载自定义规则
 *
 * @param json  JSON 字符串，格式为 RuleDefinition[]
 * @returns     成功加载的规则数量
 */
export function loadCustomRulesFromJson(json: string): number {
  let rules: unknown[];
  try {
    rules = JSON.parse(json);
  } catch {
    throw new Error("自定义规则 JSON 解析失败，请检查格式");
  }

  if (!Array.isArray(rules)) {
    throw new Error("自定义规则必须是数组格式");
  }

  let count = 0;
  for (const r of rules) {
    if (
      typeof r === "object" &&
      r !== null &&
      "category" in r &&
      "keywords" in r
    ) {
      const rule = r as RuleDefinition;
      if (Array.isArray(rule.keywords) && rule.keywords.length > 0) {
        addCustomRule(rule);
        count++;
      }
    }
  }

  return count;
}

/**
 * 移除自定义规则
 *
 * @param name  规则名称（包含 [custom] 前缀的完整名称）
 * @returns     是否成功移除
 */
export function removeCustomRule(name: string): boolean {
  const idx = DEFAULT_RULES.findIndex((r) => r.name === name);
  if (idx === -1) return false;
  DEFAULT_RULES.splice(idx, 1);
  return true;
}

/**
 * 重置所有自定义规则（保留内置规则）
 */
export function resetCustomRules(): void {
  // 过滤掉所有非内置规则
  const builtinCount = DEFAULT_RULES.length;
  DEFAULT_RULES.splice(0, builtinCount, ...getBuiltinRules());
}

/**
 * 获取所有内置规则
 */
export function getBuiltinRules(): RuleDefinition[] {
  return DEFAULT_RULES.filter((r) => !r.name.startsWith("[custom]"));
}

// ===== 规则统计 =====

/**
 * 各规则类别的关键词总数统计
 */
export interface CategoryKeywordStats {
  category: RiskCategory;
  ruleCount: number;
  keywordCount: number;
}

/**
 * 获取各风险类别的规则统计信息
 */
export function getRuleStats(): CategoryKeywordStats[] {
  const statsMap = new Map<RiskCategory, { ruleCount: number; keywordCount: number }>();

  for (const rule of DEFAULT_RULES) {
    const existing = statsMap.get(rule.category) ?? {
      ruleCount: 0,
      keywordCount: 0,
    };
    statsMap.set(rule.category, {
      ruleCount: existing.ruleCount + 1,
      keywordCount: existing.keywordCount + rule.keywords.length,
    });
  }

  return [...statsMap.entries()]
    .map(([category, stats]) => ({ category, ...stats }))
    .sort((a, b) => b.keywordCount - a.keywordCount);
}

// ===== 预设组合 =====

/**
 * 常用风险类别分组（按中文知情同意书的常见结构分组）
 */
export const RISK_CATEGORY_GROUPS: Record<string, RiskCategory[]> = {
  /** 术中相关 */
  术中: [
    RiskCategory.SURGERY_RISK,
    RiskCategory.INTRAOPERATIVE,
    RiskCategory.ANESTHESIA,
  ],
  /** 术后相关 */
  术后: [RiskCategory.POSTOPERATIVE, RiskCategory.COMPLICATION],
  /** 长期影响 */
  长期: [RiskCategory.SEQUELAE],
  /** 选择相关 */
  选择: [RiskCategory.ALTERNATIVE],
  /** 个体因素 */
  个体: [RiskCategory.SPECIAL, RiskCategory.FORCE_MAJEURE],
};
