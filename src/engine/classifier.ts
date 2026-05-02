/**
 * 风险条目分类器
 *
 * 将拆分后的句子片段（SentenceFragment[]）通过规则匹配自动归类到对应风险类别。
 * 分类策略：
 *   1. 对每个片段运行全套规则，获取所有匹配的类别
 *   2. 各类别取优先级最高、置信度最高的规则作为该类别代表
 *   3. 跨类别冲突时，取优先级最高的类别
 *   4. 无法匹配任何规则的条目标记为 OTHER（低置信度）
 *   5. 支持人工修正分类（categoryOverridden 标记）
 */

import type {
  RiskItem,
  SentenceFragment,
  RuleDefinition,
  CategoryStatistics,
  TextPosition,
} from "../types/index.js";
import { RiskCategory, RiskSeverity } from "../types/index.js";
import { matchAllRules, resolveConflict, DEFAULT_RULES } from "./rules.js";

// ===== 常量 =====

/** 未匹配时的默认置信度 */
const UNMATCHED_CONFIDENCE = 0.3;

// ===== 接口 =====

export interface ClassificationResult {
  /** 归类后的风险条目 */
  item: RiskItem;
  /** 实际命中的规则列表（含匹配关键词） */
  matchedRules: Array<{
    rule: RuleDefinition;
    matchedKeyword: string;
  }>;
  /** 是否成功匹配到规则 */
  isClassified: boolean;
}

export interface ClassifyOptions {
  /** 自定义规则列表（不传则使用 DEFAULT_RULES） */
  rules?: RuleDefinition[];
  /** 是否启用类别间的冲突解决（默认 true） */
  resolveConflicts?: boolean;
  /** 最低置信度阈值：低于此值标记为 OTHER（默认 0） */
  confidenceThreshold?: number;
}

export const DEFAULT_CLASSIFY_OPTIONS: ClassifyOptions = {
  resolveConflicts: true,
  confidenceThreshold: 0,
};

// ===== 核心分类逻辑 =====

/**
 * 对单个句子片段进行分类
 *
 * 运行所有规则，收集匹配结果，解决冲突后返回最终分类。
 *
 * @param fragment   待分类的句子片段
 * @param options    分类选项
 * @returns          分类结果
 */
export function classifyFragment(
  fragment: SentenceFragment,
  options?: ClassifyOptions,
): ClassificationResult {
  const opts = { ...DEFAULT_CLASSIFY_OPTIONS, ...options };
  const rules = opts.rules ?? DEFAULT_RULES;
  const text = fragment.text;

  // 空文本 → OTHER
  if (!text.trim()) {
    return {
      item: buildRiskItem(fragment, RiskCategory.OTHER, UNMATCHED_CONFIDENCE),
      matchedRules: [],
      isClassified: false,
    };
  }

  // 运行所有规则
  const matches = matchAllRules(text, rules);
  const isClassified = matches.length > 0;

  if (!isClassified) {
    // 无匹配 → OTHER，低置信度
    return {
      item: buildRiskItem(fragment, RiskCategory.OTHER, UNMATCHED_CONFIDENCE),
      matchedRules: [],
      isClassified: false,
    };
  }

  // 收集各类别的候选规则
  const categoryCandidates = new Map<RiskCategory, typeof matches[0]>();
  for (const m of matches) {
    const existing = categoryCandidates.get(m.rule.category);
    if (
      !existing ||
      m.rule.priority < existing.rule.priority ||
      (m.rule.priority === existing.rule.priority &&
        m.rule.confidenceScore > existing.rule.confidenceScore)
    ) {
      categoryCandidates.set(m.rule.category, m);
    }
  }

  // 跨类别冲突解决：取优先级最高（数字最小）的类别
  const candidates = [...categoryCandidates.values()];
  let best: (typeof matches)[0];

  if (opts.resolveConflicts && candidates.length > 1) {
    const rulesOnly = candidates.map((c) => c.rule);
    const resolved = resolveConflict(rulesOnly);
    best = candidates.find((c) => c.rule === resolved)!;
  } else {
    // 按优先级排序，取第一个
    best = candidates.sort(
      (a, b) => a.rule.priority - b.rule.priority,
    )[0];
  }

  // 计算最终的置信度：在规则置信度基础上，考虑匹配关键词占比
  const ruleKeywords = best.rule.keywords;
  const matchedCount = ruleKeywords.filter((kw) => text.includes(kw)).length;
  const densityFactor = ruleKeywords.length > 0
    ? Math.min(matchedCount / ruleKeywords.length, 1)
    : 1;
  const finalConfidence = Math.min(
    best.rule.confidenceScore * (1 + densityFactor * 0.1),
    1,
  );

  const item = buildRiskItem(
    fragment,
    best.rule.category,
    finalConfidence,
  );

  return {
    item,
    matchedRules: candidates,
    isClassified: true,
  };
}

/**
 * 批量分类多个句子片段
 *
 * @param fragments  待分类的句子片段列表
 * @param options    分类选项
 * @returns          分类结果列表
 */
export function classifyFragments(
  fragments: SentenceFragment[],
  options?: ClassifyOptions,
): ClassificationResult[] {
  if (fragments.length === 0) return [];

  return fragments.map((fragment) => classifyFragment(fragment, options));
}

/**
 * 从分类结果提取 RiskItem[]（简便方法）
 *
 * @param fragments  待分类的句子片段
 * @param options    分类选项
 * @returns          风险条目列表
 */
export function classifyToItems(
  fragments: SentenceFragment[],
  options?: ClassifyOptions,
): RiskItem[] {
  return classifyFragments(fragments, options).map((r) => r.item);
}

/**
 * 从分类结果生成分类统计信息
 *
 * @param items  风险条目列表
 * @returns      分类统计
 */
export function computeStatistics(items: RiskItem[]): CategoryStatistics {
  const stats: CategoryStatistics = {
    total: items.length,
    bySeverity: {
      [RiskSeverity.HIGH]: 0,
      [RiskSeverity.MEDIUM]: 0,
      [RiskSeverity.LOW]: 0,
    },
    byCategory: {} as Record<RiskCategory, number>,
    unclassified: 0,
  };

  for (const item of items) {
    // 按严重程度计数
    stats.bySeverity[item.severity] =
      (stats.bySeverity[item.severity] ?? 0) + 1;

    // 按类别计数
    stats.byCategory[item.category] =
      (stats.byCategory[item.category] ?? 0) + 1;

    // 未分类计数
    if (item.category === RiskCategory.OTHER) {
      stats.unclassified++;
    }
  }

  return stats;
}

// ===== 人工修正 =====

/**
 * 人工修正风险条目的分类
 *
 * 创建一个新的 RiskItem，其 category 被覆盖，
 * 并设置 categoryOverridden = true 以标记经过人工修正。
 *
 * @param item          原始风险条目
 * @param newCategory   修正后的类别
 * @returns             修正后的风险条目（新对象，不影响原对象）
 */
export function overrideClassification(
  item: RiskItem,
  newCategory: RiskCategory,
): RiskItem {
  if (item.category === newCategory) {
    return { ...item, categoryOverridden: true };
  }

  return {
    ...item,
    category: newCategory,
    categoryOverridden: true,
    // 人工修正时将置信度设为较高值
    confidence: Math.max(item.confidence, 0.85),
  };
}

/**
 * 批量人工修正分类
 *
 * @param items         分类结果列表
 * @param overrides     修正映射表：key 为 RiskItem.id，value 为目标类别
 * @returns             修正后的风险条目列表
 */
export function batchOverride(
  items: RiskItem[],
  overrides: Record<string, RiskCategory>,
): RiskItem[] {
  return items.map((item) => {
    const target = overrides[item.id];
    if (target !== undefined && target !== item.category) {
      return overrideClassification(item, target);
    }
    return item;
  });
}

// ===== 辅助函数 =====

/**
 * 从 SentenceFragment 构建 RiskItem
 */
function buildRiskItem(
  fragment: SentenceFragment,
  category: RiskCategory,
  confidence: number,
): RiskItem {
  const position: TextPosition = {
    sectionIndex: fragment.sectionIndex,
    offset: fragment.startOffset,
    length: fragment.length,
  };

  return {
    id: generateId(fragment),
    category,
    severity: RiskSeverity.MEDIUM, // 默认中危，由 Task 9 的 severity 模块重新标记
    originalText: fragment.text,
    summary: "", // 由 LLM 或降级模式后续填充
    checked: false,
    confidence: roundTo(confidence, 2),
    position,
    categoryOverridden: false,
  };
}

/**
 * 为片段生成唯一 ID
 *
 * 使用 sectionIndex + offset 确保在同一文档内唯一。
 * 格式：risk_{sectionIndex}_{offset}
 */
function generateId(fragment: SentenceFragment): string {
  return `risk_${fragment.sectionIndex}_${fragment.startOffset}`;
}

/**
 * 保留指定位数小数
 */
function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}
