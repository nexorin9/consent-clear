/**
 * LLM 模块 Facade
 *
 * 组装 LLM 客户端 + 提示词 + 降级模式的完整链路。
 * 对外暴露统一的 summarize() 接口，自动选择 LLM 或降级模式，
 * 支持批处理减少 API 调用，内置缓存避免重复请求。
 */

import { LLMMode } from "../types/index.js";
import type { RiskItem, SummarizedResult, TokenUsage, AppConfig } from "../types/index.js";
import { LLMClient, createLLMClientFromConfig } from "./client.js";
import { buildBatchPrompt, buildSystemPrompt, buildThreeSentencePrompt } from "./prompts.js";
import { generateFallbackSummary } from "./fallback.js";
import { getLogger } from "../logger.js";

// ===== Public Types =====

/** summarize() 可选参数 */
export interface SummarizeOptions {
  /** 文档标题（用于三句话摘要） */
  docTitle?: string;
  /** 医院名称（用于三句话摘要，仅降级模式） */
  hospitalName?: string;
  /** 批处理大小，每批最多多少条（默认 10） */
  batchSize?: number;
  /** 是否启用缓存（默认 true） */
  enableCache?: boolean;
  /** 降级模式时是否包含"[未使用 AI 摘要]"标记（默认 true） */
  includeFallbackNote?: boolean;
}

// ===== Cache =====

interface CacheEntry {
  summary: string;
  createdAt: number;
}

/**
 * 简单的内存摘要缓存
 *
 * 相同原文+类别的风险条目不会重复调用 LLM API。
 * 默认最多缓存 200 条，TTL 30 分钟。
 */
class SummaryCache {
  private cache = new Map<string, CacheEntry>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 200, ttlMs = 1_800_000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  /** 根据原文+类别生成缓存键 */
  static makeKey(item: RiskItem): string {
    return `${item.category}|${item.originalText}`;
  }

  /** 获取缓存摘要（过期返回 undefined） */
  get(key: string): string | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.createdAt > this.ttlMs) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.summary;
  }

  /** 存入缓存（超出上限时淘汰最早条目） */
  set(key: string, summary: string): void {
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { summary, createdAt: Date.now() });
  }

  /** 清空缓存 */
  clear(): void {
    this.cache.clear();
  }

  /** 当前缓存条目数 */
  get size(): number {
    return this.cache.size;
  }
}

// 全局单例缓存
const globalCache = new SummaryCache();

// ===== LLM 摘要生成 =====

/**
 * 构建风险概况文本（用于三句话摘要的上下文）
 *
 * @example "共识别出 8 项风险，涉及麻醉（3条）、手术（3条）、并发症（2条）等方面。"
 */
function buildRiskSummary(items: RiskItem[]): string {
  const countByCategory = new Map<string, number>();
  for (const item of items) {
    countByCategory.set(item.category, (countByCategory.get(item.category) ?? 0) + 1);
  }

  const parts = [...countByCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([cat, count]) => `${cat}（${count}条）`);

  return `共识别出 ${items.length} 项风险，涉及 ${parts.join("、")} 等方面。`;
}

/**
 * 使用 LLM API 批量生成摘要
 */
async function summarizeWithLLM(
  client: LLMClient,
  items: RiskItem[],
  options: {
    batchSize: number;
    enableCache: boolean;
    docTitle: string;
  },
): Promise<SummarizedResult> {
  const cache = options.enableCache ? globalCache : new SummaryCache(0);
  const itemSummaries: string[] = new Array(items.length).fill("");
  const totalUsage: TokenUsage = { prompt: 0, completion: 0, total: 0, estimatedCostUSD: 0 };

  // --- Step 1: 检查缓存，收集未缓存的索引 ---
  const uncachedIndices: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const cached = cache.get(SummaryCache.makeKey(items[i]));
    if (cached !== undefined) {
      itemSummaries[i] = cached;
    } else {
      uncachedIndices.push(i);
    }
  }

  // --- Step 2: 批量处理未缓存的条目 ---
  if (uncachedIndices.length > 0) {
    const uncachedItems = uncachedIndices.map((idx) => items[idx]);

    for (let start = 0; start < uncachedItems.length; start += options.batchSize) {
      const batchItems = uncachedItems.slice(start, start + options.batchSize);
      const batchIndices = uncachedIndices.slice(start, start + options.batchSize);

      const prompt = buildBatchPrompt(
        batchItems.map((item) => ({
          id: item.id,
          category: item.category,
          originalText: item.originalText,
        })),
      );

      const result = await client.complete([
        { role: "system", content: buildSystemPrompt() },
        { role: "user", content: prompt },
      ]);

      // 累计 token 用量
      totalUsage.prompt += result.tokenUsage.prompt;
      totalUsage.completion += result.tokenUsage.completion;
      totalUsage.total += result.tokenUsage.total;
      totalUsage.estimatedCostUSD =
        (totalUsage.estimatedCostUSD ?? 0) + (result.tokenUsage.estimatedCostUSD ?? 0);

      // 解析响应："条目 N：<摘要>" 格式
      const lines = result.content.split("\n").filter((l) => l.trim());
      const parsed: string[] = [];
      for (const line of lines) {
        const match = line.match(/条目\s*\d+\s*[：:]\s*(.+)/);
        if (match) parsed.push(match[1].trim());
      }

      // 赋值并缓存
      for (let i = 0; i < batchItems.length; i++) {
        const summary = parsed[i] ?? batchItems[i].originalText.slice(0, 50);
        const globalIdx = batchIndices[i];
        itemSummaries[globalIdx] = summary;
        cache.set(SummaryCache.makeKey(items[globalIdx]), summary);
      }
    }
  }

  // --- Step 3: 生成三句话摘要 ---
  const riskSummText = buildRiskSummary(items);
  const threeSentencePrompt = buildThreeSentencePrompt(options.docTitle || "", riskSummText);

  const summaryResult = await client.complete([
    { role: "system", content: buildSystemPrompt() },
    { role: "user", content: threeSentencePrompt },
  ]);

  totalUsage.prompt += summaryResult.tokenUsage.prompt;
  totalUsage.completion += summaryResult.tokenUsage.completion;
  totalUsage.total += summaryResult.tokenUsage.total;
  totalUsage.estimatedCostUSD =
    (totalUsage.estimatedCostUSD ?? 0) + (summaryResult.tokenUsage.estimatedCostUSD ?? 0);

  return {
    itemSummaries,
    threeSentenceSummary: summaryResult.content.trim(),
    mode: LLMMode.ENABLED,
    tokenUsage: totalUsage,
  };
}

// ===== Facade =====

/**
 * 生成风险条目的通俗摘要（主入口）
 *
 * 自动选择路径：
 * - 传入可用的 LLMClient → 调用 LLM API（含缓存和批处理）
 * - 无可用客户端或 API 失败 → 降级为规则模板
 *
 * @param items   风险条目列表（来自规则引擎）
 * @param client  可选的 LLMClient 实例；不传或未启用则使用降级模式
 * @param options 可选参数
 * @returns       SummarizedResult
 */
export async function summarize(
  items: RiskItem[],
  client?: LLMClient,
  options?: SummarizeOptions,
): Promise<SummarizedResult> {
  // 空列表快速返回
  if (!items || items.length === 0) {
    return {
      itemSummaries: [],
      threeSentenceSummary: "该文档未识别出风险条目。",
      mode: LLMMode.FALLBACK,
    };
  }

  const opts = {
    batchSize: 10,
    enableCache: true,
    includeFallbackNote: true,
    docTitle: "",
    ...options,
  };

  // LLM 模式：客户端可用时尝试调用
  if (client?.isEnabled) {
    try {
      return await summarizeWithLLM(client, items, {
        batchSize: opts.batchSize,
        enableCache: opts.enableCache,
        docTitle: opts.docTitle,
      });
    } catch (err) {
      getLogger().warn(
        { event: "llm_fallback", error: (err as Error).message },
        "LLM API 调用失败，自动降级为规则模式: " + (err as Error).message,
      );
      // 失败后自动降级
    }
  }

  // 降级模式
  return generateFallbackSummary(items, {
    docTitle: opts.docTitle,
    hospitalName: options?.hospitalName,
    includeFallbackNote: opts.includeFallbackNote,
  });
}

/**
 * 从 AppConfig 创建 LLMClient 并生成摘要
 *
 * 便利函数，适用于已有全局配置的场景。
 *
 * @param items   风险条目列表
 * @param config  应用配置（含 LLM 设置）
 * @param options 可选的 summarize 参数
 * @returns       SummarizedResult
 */
export async function summarizeFromConfig(
  items: RiskItem[],
  config: Pick<AppConfig, "llm">,
  options?: SummarizeOptions,
): Promise<SummarizedResult> {
  const client = createLLMClientFromConfig({ llm: config.llm });
  return summarize(items, client, options);
}

// ===== Cache Management =====

/**
 * 清空全局摘要缓存
 */
export function clearCache(): void {
  globalCache.clear();
}

/**
 * 当前缓存条目数（用于日志/调试）
 */
export function cacheSize(): number {
  return globalCache.size;
}

// ===== Re-exports =====

export { LLMClient, createLLMClientFromConfig } from "./client.js";
export type { LLMClientConfig, ChatMessage, CompletionResult } from "./client.js";
export { generateFallbackSummary, isFallbackSummary } from "./fallback.js";
export {
  buildItemPrompt,
  buildBatchPrompt,
  buildThreeSentencePrompt,
  buildSystemPrompt,
} from "./prompts.js";
