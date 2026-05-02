/**
 * 风险严重程度标记
 *
 * 为每条风险条目自动标记高/中/低严重程度。
 * 基于关键词匹配和上下文模式，在不对文本做语义理解的前提下，
 * 给出合理的严重程度建议。
 *
 * 严重程度维度：
 *   HIGH   → 涉及死亡、致残、永久性损伤、器官切除、严重并发症等
 *   MEDIUM → 通用风险，可恢复但需关注（默认值）
 *   LOW    → 轻微、短暂、罕见、自限性、一过性等低风险描述
 *
 * 设计原则：
 *   1. 高危优先：当同时匹配高危和低危关键词时，取高危（安全优先）
 *   2. 默认中危：无明确关键词匹配时默认中危
 *   3. 可配置扩展：支持自定义关键词和模式
 *   4. 无需 LLM：纯规则引擎，可离线运行
 */

import type { RiskItem } from "../types/index.js";
import { RiskSeverity } from "../types/index.js";

// ===== 严重程度关键词定义 =====

/**
 * 高危关键词列表
 *
 * 匹配以下任何一种即标记为 HIGH。
 * 按语义分组排列便于维护。
 */
export const HIGH_SEVERITY_KEYWORDS: string[] = [
  // ── 死亡 / 生命危险 ──
  "死亡",
  "致死",
  "危及生命",
  "生命危险",
  "威胁生命",
  "心跳骤停",
  "呼吸骤停",
  "猝死",
  "濒死",
  "病危",
  "临终",

  // ── 永久性损伤 / 残疾 ──
  "致残",
  "永久性",
  "永久",
  "终身",
  "不可逆",
  "不可恢复",
  "无法逆转",
  "遗留",
  "留下后遗症",

  // ── 器官损失 / 功能丧失 ──
  "切除",
  "摘除",
  "截除",
  "截肢",
  "器官切除",
  "功能丧失",
  "功能永久丧失",
  "失明",
  "失聪",
  "失语",
  "瘫痪",
  "截瘫",
  "偏瘫",
  "全瘫",
  "植物人",
  "植物状态",
  "持续昏迷",

  // ── 严重并发症 ──
  "大出血",
  "失血性休克",
  "休克",
  "MODS",
  "多器官功能衰竭",
  "多器官功能不全",
  "DIC",
  "弥漫性血管内凝血",
  "严重感染",
  "败血症",
  "脓毒症",
  "脓毒血症",
  "感染性休克",
  "ARDS",
  "急性呼吸窘迫",
  "肾衰竭",
  "肾衰",
  "肝衰竭",
  "肝衰",
  "心衰",
  "心力衰竭",
  "心功能不全",
  "急性心梗",
  "心肌梗死",
  "脑梗死",
  "脑出血",
  "肺栓塞",
  "脑栓塞",
  "恶性高热",
  "严重过敏",
  "过敏性休克",
  "吻合口瘘",
  "消化道瘘",

  // ── 严重程度形容词 ──
  "严重",
  "重度",
  "危重",
  "极重",
  "恶性",
  "广泛",
  "全身性",
  "难治性",
  "顽固性",
  "进行性加重",
];

/**
 * 低危关键词列表
 *
 * 匹配以下任何一种（且没有高危关键词命中）即标记为 LOW。
 */
export const LOW_SEVERITY_KEYWORDS: string[] = [
  // ── 轻微描述 ──
  "轻微",
  "轻度",
  "微",
  "略",
  "稍",
  "些许",
  "少量",
  "少许",

  // ── 短暂 / 自限 ──
  "短暂",
  "一过性",
  "暂时",
  "临时",
  "短期",
  "短时间",
  "自行缓解",
  "自限性",
  "可自愈",
  "可自行恢复",
  "很快恢复",
  "短时间内恢复",
  "几天内恢复",
  "数日恢复",

  // ── 低概率 ──
  "罕见",
  "极少",
  "少见",
  "偶有",
  "偶见",
  "偶发",
  "很少",
  "不常见",
  "低概率",
  "概率极低",
  "发生率低",
  "少有发生",

  // ── 非严重并发症 ──
  "局部",
  "表浅",
  "浅表",
  "皮肤",
  "表皮",
  "粘膜",
  "皮下",
  "轻度水肿",
  "轻微肿胀",
  "轻微疼痛",
  "轻度疼痛",
  "轻微不适",
  "轻度不适",
  "轻度发热",
  "低热",
  "少量出血",
  "少量渗血",
  "轻度感染",
  "局部感染",
  "切口感染",
  "缝合线",
  "可吸收",
  "不留疤痕",
  "不留瘢痕",
  "疤痕不明显",
  "瘢痕不明显",
];

// ===== 正则模式（关键词外） =====

/** 高危正则模式 */
export const HIGH_SEVERITY_PATTERNS: RegExp[] = [
  /死亡[率风险]?/,
  /致[死残瘫]/, // 致死、致残、致瘫
  /永久[性]?(?:损伤|损害|伤害|影响)/,
  /不可[逆恢复逆转]/,
  /危及\s*生命/,
  /威胁\s*生命/,
  /功能\s*(?:永久|不可逆)\s*(?:丧失|障碍|受损)/,
];

/** 低危正则模式 */
export const LOW_SEVERITY_PATTERNS: RegExp[] = [
  /一般\s*(?:不|无|未)/, // "一般不影响"、"一般无症状"
  /通常\s*(?:不|无|未)/,
  /大多[数]?\s*(?:不|无|未)/,
  /多\s*可\s*(?:自行|自然|逐渐)/, // "多可自行缓解"
  /症状\s*(?:轻|轻微)/,
];

// ===== 严重程度判断 =====

export interface SeverityOptions {
  /** 自定义高危关键词（追加到默认列表） */
  customHighKeywords?: string[];
  /** 自定义低危关键词（追加到默认列表） */
  customLowKeywords?: string[];
  /**
   * 是否启用正则模式匹配（默认 true）
   * 关闭后只进行关键词匹配，减少误报但可能遗漏模式化描述
   */
  enablePatterns?: boolean;
}

export const DEFAULT_SEVERITY_OPTIONS: SeverityOptions = {
  enablePatterns: true,
};

/**
 * 对一段文本判定风险严重程度
 *
 * 判定规则：
 *   1. 命中任何高危关键词 → HIGH
 *   2. 命中任何低危关键词且未命中高危 → LOW
 *   3. 均未命中 → MEDIUM
 *
 * 高危优先原则：当同时命中高危和低危关键词时，取 HIGH。
 * 这是安全优先的设计——宁可标记为高估风险，不可低估。
 *
 * @param text      待判定的文本
 * @param options   判定选项
 * @returns         严重程度
 */
export function determineSeverity(
  text: string,
  options?: SeverityOptions,
): RiskSeverity {
  const opts = { ...DEFAULT_SEVERITY_OPTIONS, ...options };

  if (!text.trim()) return RiskSeverity.MEDIUM;

  // 合并自定义关键词
  const highKeywords = opts.customHighKeywords?.length
    ? [...HIGH_SEVERITY_KEYWORDS, ...opts.customHighKeywords]
    : HIGH_SEVERITY_KEYWORDS;

  const lowKeywords = opts.customLowKeywords?.length
    ? [...LOW_SEVERITY_KEYWORDS, ...opts.customLowKeywords]
    : LOW_SEVERITY_KEYWORDS;

  // 检查高危（安全优先：只要命中任何高危即返回 HIGH）
  for (const keyword of highKeywords) {
    if (text.includes(keyword)) {
      return RiskSeverity.HIGH;
    }
  }

  // 检查高危正则
  if (opts.enablePatterns) {
    for (const pattern of HIGH_SEVERITY_PATTERNS) {
      if (pattern.test(text)) {
        return RiskSeverity.HIGH;
      }
    }
  }

  // 检查低危
  for (const keyword of lowKeywords) {
    if (text.includes(keyword)) {
      return RiskSeverity.LOW;
    }
  }

  // 检查低危正则
  if (opts.enablePatterns) {
    for (const pattern of LOW_SEVERITY_PATTERNS) {
      if (pattern.test(text)) {
        return RiskSeverity.LOW;
      }
    }
  }

  return RiskSeverity.MEDIUM;
}

// ===== RiskItem 标记函数 =====

/**
 * 标记单条风险条目的严重程度
 *
 * @param item      风险条目（须含 originalText）
 * @param options   判定选项
 * @returns         更新严重程度后的新 RiskItem（不修改原对象）
 */
export function annotateSingle(
  item: RiskItem,
  options?: SeverityOptions,
): RiskItem {
  const severity = determineSeverity(item.originalText, options);

  if (severity === item.severity) {
    return item; // 无需修改
  }

  return {
    ...item,
    severity,
  };
}

/**
 * 批量标记风险条目的严重程度
 *
 * 遍历 RiskItem[]，为每条重新判定严重程度并更新。
 *
 * @param items     风险条目列表
 * @param options   判定选项
 * @returns         更新后的风险条目列表（返回新数组）
 */
export function annotateSeverity(
  items: RiskItem[],
  options?: SeverityOptions,
): RiskItem[] {
  if (items.length === 0) return [];

  return items.map((item) => annotateSingle(item, options));
}

/**
 * 获取本次批量标注的统计信息
 */
export interface SeverityStatistics {
  total: number;
  high: number;
  medium: number;
  low: number;
  changes: number; // 与输入的 severity 不一致的数量
}

/**
 * 对 RiskItem[] 标记严重程度并返回统计信息
 *
 * 相比 annotateSeverity，额外返回变更统计。
 *
 * @param items     风险条目列表
 * @param options   判定选项
 * @returns         更新后的列表 + 统计信息
 */
export function annotateWithStats(
  items: RiskItem[],
  options?: SeverityOptions,
): { items: RiskItem[]; stats: SeverityStatistics } {
  if (items.length === 0) {
    return { items: [], stats: { total: 0, high: 0, medium: 0, low: 0, changes: 0 } };
  }

  const updated = items.map((item) => {
    const newSeverity = determineSeverity(item.originalText, options);
    const changed = newSeverity !== item.severity;
    return { item: changed ? { ...item, severity: newSeverity } : item, changed };
  });

  const high = updated.filter((u) => u.item.severity === RiskSeverity.HIGH).length;
  const medium = updated.filter((u) => u.item.severity === RiskSeverity.MEDIUM).length;
  const low = updated.filter((u) => u.item.severity === RiskSeverity.LOW).length;
  const changes = updated.filter((u) => u.changed).length;

  return {
    items: updated.map((u) => u.item),
    stats: { total: items.length, high, medium, low, changes },
  };
}

// ===== 辅助函数 =====

/**
 * 获取严重程度的中文描述
 */
export function severityLabel(severity: RiskSeverity): string {
  switch (severity) {
    case RiskSeverity.HIGH:
      return "高危";
    case RiskSeverity.MEDIUM:
      return "中危";
    case RiskSeverity.LOW:
      return "低危";
  }
}

/**
 * 获取严重程度的颜色代码（用于 UI 展示）
 */
export function severityColor(severity: RiskSeverity): string {
  switch (severity) {
    case RiskSeverity.HIGH:
      return "#dc2626"; // 红色
    case RiskSeverity.MEDIUM:
      return "#f59e0b"; // 黄色/琥珀色
    case RiskSeverity.LOW:
      return "#22c55e"; // 绿色
  }
}

/**
 * 获取严重程度的英文标签
 */
export function severityLabelEn(severity: RiskSeverity): string {
  switch (severity) {
    case RiskSeverity.HIGH:
      return "High";
    case RiskSeverity.MEDIUM:
      return "Medium";
    case RiskSeverity.LOW:
      return "Low";
  }
}
