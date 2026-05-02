/**
 * 卡片渲染逻辑
 *
 * 将 RiskItem[] 和 SummarizedResult 渲染为自包含 HTML 卡片。
 * 使用内置简单模板引擎（类 Mustache）,无需额外依赖。
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
  RiskCategory,
  RiskSeverity,
  RiskSortBy,
  LLMMode,
} from "../types/index.js";
import type {
  RiskItem,
  SummarizedResult,
  CardConfig,
  CardTheme,
  RenderResult,
} from "../types/index.js";
import { severityLabel } from "../engine/severity.js";

// ===== Defaults =====

const DEFAULT_CARD_CONFIG: CardConfig = {
  showOriginal: true,
  showSummary: true,
  includeSignature: true,
  sortBy: RiskSortBy.SEVERITY,
};

const DEFAULT_THEME: CardTheme = {
  primary: "#2563eb",
  highRisk: "#dc2626",
  mediumRisk: "#f59e0b",
  lowRisk: "#22c55e",
  background: "#ffffff",
};

// ===== Color Helpers =====

/**
 * 将十六进制颜色变暗指定量
 */
function darkenColor(hex: string, amount: number): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.max(0, (num >> 16) - amount);
  const g = Math.max(0, ((num >> 8) & 0xff) - amount);
  const b = Math.max(0, (num & 0xff) - amount);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// ===== Category Helpers =====

/**
 * 将 RiskCategory 转换为中文标签
 */
export function categoryLabel(category: RiskCategory): string {
  const labels: Record<RiskCategory, string> = {
    [RiskCategory.SURGERY_RISK]: "手术风险",
    [RiskCategory.ANESTHESIA]: "麻醉风险",
    [RiskCategory.COMPLICATION]: "并发症",
    [RiskCategory.SEQUELAE]: "后遗症",
    [RiskCategory.ALTERNATIVE]: "替代方案",
    [RiskCategory.INTRAOPERATIVE]: "术中风险",
    [RiskCategory.POSTOPERATIVE]: "术后风险",
    [RiskCategory.SPECIAL]: "特殊风险",
    [RiskCategory.FORCE_MAJEURE]: "不可抗力",
    [RiskCategory.OTHER]: "其他",
  };
  return labels[category] ?? "其他";
}

// ===== Sorting =====

/**
 * 对风险条目按指定方式排序
 */
function sortItems(items: RiskItem[], sortBy: RiskSortBy): RiskItem[] {
  const sorted = [...items];
  switch (sortBy) {
    case RiskSortBy.SEVERITY: {
      const order: Record<RiskSeverity, number> = {
        [RiskSeverity.HIGH]: 0,
        [RiskSeverity.MEDIUM]: 1,
        [RiskSeverity.LOW]: 2,
      };
      sorted.sort((a, b) => order[a.severity] - order[b.severity]);
      break;
    }
    case RiskSortBy.CATEGORY:
      sorted.sort((a, b) => a.category.localeCompare(b.category));
      break;
    case RiskSortBy.ORIGINAL_ORDER:
      // 保持原有顺序
      break;
  }
  return sorted;
}

// ===== Template Engine =====

/**
 * 简单类 Mustache 模板渲染器
 *
 * 支持：
 *   {{varName}}           — 简单变量替换
 *   {{#name}}...{{/name}} — 条件块（真值/非空/数组迭代）
 *   {{^name}}...{{/name}} — 反转条件块（假值/空）
 *
 * @param template 模板字符串
 * @param data     数据对象
 * @returns        渲染后的字符串
 */
function renderTemplate(
  template: string,
  data: Record<string, unknown>,
): string {
  // 1. 处理反转条件块 {{^name}}...{{/name}}
  let result = template.replace(
    /\{\{\^(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_match, name: string, content: string) => {
      const val = data[name];
      // 假值或空数组 → 渲染内部内容
      if (
        val === undefined ||
        val === null ||
        val === false ||
        val === "" ||
        (Array.isArray(val) && val.length === 0)
      ) {
        return renderTemplate(content, data);
      }
      return "";
    },
  );

  // 2. 处理条件/循环块 {{#name}}...{{/name}}
  result = result.replace(
    /\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_match, name: string, content: string) => {
      const val = data[name];
      if (val === undefined || val === null) return "";
      if (typeof val === "boolean") {
        return val ? renderTemplate(content, data) : "";
      }
      // 数组 → 迭代
      if (Array.isArray(val)) {
        return val
          .map((item, index) => {
            if (typeof item === "object" && item !== null) {
              const merged = { ...data, ...item, index };
              return renderTemplate(content, merged);
            }
            return renderTemplate(content, { ...data, ".": item, index });
          })
          .join("");
      }
      // 其他真值（字符串、数字、对象）
      return renderTemplate(content, { ...data, [name]: val });
    },
  );

  // 3. 处理简单变量 {{varName}}
  result = result.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const val = data[name];
    if (val === undefined || val === null) return "";
    return String(val);
  });

  return result;
}

// ===== Template Loading =====

let cachedTemplate: string | null = null;

/**
 * 加载卡片 HTML 模板
 *
 * 优先从缓存读取；支持 ts-node（dev）和编译后（prod）的路径。
 */
function loadTemplate(): string {
  if (cachedTemplate) return cachedTemplate;

  // __dirname in CommonJS: src/renderer/ (dev/ts-node) or dist/renderer/ (prod)
  const candidates = [
    path.join(__dirname, "templates", "card-template.html"),
    // fallback: if running from dist/, go back to src/
    path.join(__dirname, "..", "..", "src", "renderer", "templates", "card-template.html"),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      cachedTemplate = fs.readFileSync(filePath, "utf-8");
      return cachedTemplate!;
    }
  }

  throw new Error(
    `找不到 card-template.html。尝试路径: ${candidates.join("; ")}`,
  );
}

// ===== Public API =====

export interface RenderCardOptions {
  /** 卡片渲染配置 */
  config?: Partial<CardConfig>;
  /** 患者/科室元信息 */
  metadata?: {
    hospitalName?: string;
    patientName?: string;
    department?: string;
    date?: string;
  };
}

/**
 * 将风险条目和摘要渲染为自包含 HTML 卡片
 *
 * @param items    风险条目列表（来自规则引擎）
 * @param summary  LLM/降级摘要结果
 * @param title    卡片标题（通常为同意书标题）
 * @param options  可选配置
 * @returns        RenderResult 包含 HTML 字符串
 */
export function renderCard(
  items: RiskItem[],
  summary: SummarizedResult,
  title: string,
  options?: RenderCardOptions,
): RenderResult {
  const cfg: CardConfig = { ...DEFAULT_CARD_CONFIG, ...options?.config };
  const theme: CardTheme = { ...DEFAULT_THEME, ...cfg.theme };
  const metadata = options?.metadata;

  // 排序
  const sorted = sortItems(items, cfg.sortBy ?? RiskSortBy.SEVERITY);

  // 严重程度计数
  const highCount = sorted.filter((i) => i.severity === RiskSeverity.HIGH).length;
  const mediumCount = sorted.filter((i) => i.severity === RiskSeverity.MEDIUM).length;
  const lowCount = sorted.filter((i) => i.severity === RiskSeverity.LOW).length;

  // 主题色加深（用于头部渐变终点）
  const primaryColorDark = darkenColor(theme.primary, 40);

  // LLM 标记
  const llmBadge =
    summary.mode === LLMMode.ENABLED ? "🤖 AI 辅助摘要" : "";

  // 准备风险条模板数据
  const riskItems = sorted.map((item, idx) => ({
    index: idx,
    checked: item.checked || false,
    categoryLabel: categoryLabel(item.category),
    severityLower: item.severity.toLowerCase(),
    severityLabel: severityLabel(item.severity),
    summary: item.summary || item.originalText.slice(0, 60),
    originalText: item.originalText,
  }));

  // 模板数据
  const templateData: Record<string, unknown> = {
    title,
    hospitalName: metadata?.hospitalName ?? "",
    patientName: metadata?.patientName ?? "",
    department: metadata?.department ?? "",
    date: metadata?.date ?? "",
    totalItems: sorted.length,
    highCount,
    mediumCount,
    lowCount,
    threeSentenceSummary: summary.threeSentenceSummary,
    llmBadge,
    primaryColor: theme.primary,
    primaryColorDark,
    showSummary: cfg.showSummary && !!summary.threeSentenceSummary,
    includeSignature: cfg.includeSignature,
    showOriginal: cfg.showOriginal,
    riskItems,
  };

  const template = loadTemplate();
  const html = renderTemplate(template, templateData);

  return { html, title };
}

/**
 * 清空模板缓存（通常仅用于测试）
 */
export function clearTemplateCache(): void {
  cachedTemplate = null;
}
