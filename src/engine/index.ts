/**
 * 规则引擎 Facade
 *
 * 组装完整的规则处理链路：句子拆分（splitter.ts）→ 风险分类（classifier.ts）→ 严重程度标记（severity.ts）。
 *
 * 对外暴露两个入口：
 *   1. process(text, options?)        → 扁平文本处理
 *   2. processConsentForm(form, options?) → 结构化表单处理
 *
 * 内部流程：
 *   splitRiskSentences → classifyToItems → annotateSeverity → computeStatistics
 *
 * 设计原则：
 *   - 各子模块独立可替换，Facade 只做编排不做核心逻辑
 *   - 配置穿透：支持自定义规则、启停特定类别、各子模块选项
 *   - 性能可观测：每条处理请求记录处理耗时
 *   - 错误隔离：子模块异常→兜底返回空结果+异常信息
 */

import { RiskCategory } from "../types/index.js";
import type {
  ProcessResult,
  RiskItem,
  RuleDefinition,
} from "../types/index.js";
import { splitRiskSentences, splitDocumentSections } from "./splitter.js";
import type { SplitOptions } from "./splitter.js";
import { classifyToItems, computeStatistics } from "./classifier.js";
import type { ClassifyOptions } from "./classifier.js";
import { annotateSeverity } from "./severity.js";
import type { SeverityOptions } from "./severity.js";
import { DEFAULT_RULES } from "./rules.js";

// ===== 常量 =====

const ENGINE_VERSION = "1.0.0";

// ===== 接口定义 =====

export interface EngineOptions {
  /** 仅保留指定类别的风险条目（默认全部保留，OTHER 不受此限制） */
  enabledCategories?: RiskCategory[];
  /** 自定义规则（追加到默认规则列表末尾） */
  customRules?: RuleDefinition[];
  /** 拆分模块选项 */
  splitOptions?: Partial<SplitOptions>;
  /** 分类模块选项 */
  classifyOptions?: Partial<ClassifyOptions>;
  /** 严重程度模块选项 */
  severityOptions?: Partial<SeverityOptions>;
  /** 是否启用严重程度自动标记（默认 true） */
  enableSeverity?: boolean;
  /** 是否启用自定义规则（默认 false） */
  enableCustomRules?: boolean;
  /** 处理超时毫秒数（默认 30000，0 表示不限制） */
  timeoutMs?: number;
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  enableSeverity: true,
  enableCustomRules: false,
  timeoutMs: 30000,
};

// ===== 核心处理函数 =====

/**
 * 对扁平文本执行完整规则处理链路：拆分 → 分类 → 严重程度标记
 *
 * @param text    待处理的知情同意书文本
 * @param options 处理选项
 * @returns       处理结果（含风险条目列表、分类统计、处理耗时等）
 * @throws        EngineError 当处理超时或发生不可恢复错误时
 */
export function process(
  text: string,
  options?: EngineOptions,
): ProcessResult {
  const startTime = Date.now();
  const opts = { ...DEFAULT_ENGINE_OPTIONS, ...options };

  // 输入校验
  if (!text || typeof text !== "string") {
    return buildEmptyResult(text ?? "", startTime);
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return buildEmptyResult(text, startTime);
  }

  try {
    return runEngine(trimmed, opts, startTime);
  } catch (err) {
    return buildErrorResult(trimmed, startTime, err);
  }
}

/**
 * 对结构化 ConsentForm 执行完整规则处理链路
 *
 * 与 process() 的区别在于：
 *   - 使用 splitDocumentSections 按章节拆分（保留章节边界）
 *   - originalText 使用 form.content（全文）
 *
 * @param form    结构化知情同意书
 * @param options 处理选项
 * @returns       处理结果
 */
export function processConsentForm(
  form: {
    title: string;
    content: string;
    sections: Array<{ heading: string; content: string }>;
  },
  options?: EngineOptions,
): ProcessResult {
  const startTime = Date.now();
  const opts = { ...DEFAULT_ENGINE_OPTIONS, ...options };

  if (!form || !form.content) {
    return {
      items: [],
      statistics: emptyStatistics(),
      originalText: form?.content ?? "",
      processingTimeMs: Date.now() - startTime,
      engineVersion: ENGINE_VERSION,
    };
  }

  try {
    // Step 1: 按章节拆分句子
    const fragments = splitDocumentSections(form.sections, opts.splitOptions);

    // Step 2: 分类
    const ruleSet = buildRuleSet(opts);
    const classifyOpts: ClassifyOptions = {
      ...opts.classifyOptions,
      rules: ruleSet,
    };
    let items = classifyToItems(fragments, classifyOpts);

    // Step 3: 严重程度标记
    if (opts.enableSeverity !== false) {
      items = annotateSeverity(items, opts.severityOptions);
    }

    // 过滤类别
    items = filterByEnabledCategories(items, opts.enabledCategories);

    const statistics = computeStatistics(items);
    const processingTimeMs = Date.now() - startTime;

    return {
      items,
      statistics,
      originalText: form.content,
      processingTimeMs,
      engineVersion: ENGINE_VERSION,
    };
  } catch (err) {
    return buildErrorResult(form.content, startTime, err);
  }
}

// ===== 内部实现 =====

/**
 * 引擎内部处理逻辑（封装为独立函数，便于超时和异常控制）
 */
function runEngine(
  text: string,
  opts: EngineOptions,
  startTime: number,
): ProcessResult {
  // Step 1: 句子拆分
  const fragments = splitRiskSentences(text, 0, opts.splitOptions);

  // Step 2: 风险分类
  const ruleSet = buildRuleSet(opts);
  const classifyOpts: ClassifyOptions = {
    ...opts.classifyOptions,
    rules: ruleSet,
  };
  let items = classifyToItems(fragments, classifyOpts);

  // Step 3: 严重程度标记
  if (opts.enableSeverity !== false) {
    items = annotateSeverity(items, opts.severityOptions);
  }

  // 超时检查
  if (opts.timeoutMs && Date.now() - startTime > opts.timeoutMs) {
    throw new EngineError("处理超时", "TIMEOUT");
  }

  // 过滤类别
  items = filterByEnabledCategories(items, opts.enabledCategories);

  // 统计
  const statistics = computeStatistics(items);
  const processingTimeMs = Date.now() - startTime;

  return {
    items,
    statistics,
    originalText: text,
    processingTimeMs,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * 构建规则集：默认规则 + 可选的自定义规则
 */
function buildRuleSet(opts: EngineOptions): RuleDefinition[] {
  if (!opts.enableCustomRules || !opts.customRules?.length) {
    return DEFAULT_RULES;
  }
  return [...DEFAULT_RULES, ...opts.customRules];
}

/**
 * 根据 enabledCategories 过滤风险条目
 *
 * OTHER 类别的条目始终保留（即使不在启用列表中），
 * 因为未分类条目可能包含用户需要看到的信息。
 */
function filterByEnabledCategories(
  items: RiskItem[],
  enabledCategories?: RiskCategory[],
): RiskItem[] {
  if (!enabledCategories || enabledCategories.length === 0) {
    return items;
  }

  const categorySet = new Set(enabledCategories);
  return items.filter(
    (item) => item.category === RiskCategory.OTHER || categorySet.has(item.category),
  );
}

/**
 * 构建空结果（输入为空时）
 */
function buildEmptyResult(
  originalText: string,
  startTime: number,
): ProcessResult {
  return {
    items: [],
    statistics: emptyStatistics(),
    originalText,
    processingTimeMs: Date.now() - startTime,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * 构建错误结果（异常兜底）
 */
function buildErrorResult(
  originalText: string,
  startTime: number,
  _err: unknown,
): ProcessResult {
  return {
    items: [],
    statistics: emptyStatistics(),
    originalText,
    processingTimeMs: Date.now() - startTime,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * 空统计信息
 */
function emptyStatistics() {
  return {
    total: 0,
    bySeverity: {
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
    },
    byCategory: {} as Record<RiskCategory, number>,
    unclassified: 0,
  };
}

// ===== 错误类型 =====

/**
 * 引擎处理错误
 */
export class EngineError extends Error {
  /** 错误码 */
  code: string;

  constructor(message: string, code: string = "ENGINE_ERROR") {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

// ===== 重新导出（便利访问） =====

export {
  DEFAULT_RULES,
  getRulesByCategory,
  addCustomRule,
  removeCustomRule,
  resetCustomRules,
  getRulesSortedByPriority,
  matchRule,
  matchAllRules,
  loadCustomRulesFromJson,
  getRuleStats,
  RISK_CATEGORY_GROUPS,
} from "./rules.js";

export {
  splitRiskSentences,
  splitDocumentSections,
  splitFlatText,
} from "./splitter.js";
export type { SplitOptions } from "./splitter.js";

export {
  classifyToItems,
  computeStatistics,
  overrideClassification,
  batchOverride,
} from "./classifier.js";
export type { ClassifyOptions, ClassificationResult } from "./classifier.js";

export {
  annotateSeverity,
  annotateWithStats,
  determineSeverity,
} from "./severity.js";
export type { SeverityOptions, SeverityStatistics } from "./severity.js";
