/**
 * LLM API 客户端
 *
 * 支持 OpenAI 兼容格式的 LLM API 调用（兼容 Claude、DeepSeek、智谱等主流服务）。
 * 功能：可配置端点/模型/密钥、自动重试、超时控制、Token 用量统计、开关控制。
 */

import type { TokenUsage, AppConfig, LLMMode } from "../types/index.js";
import { getLogger } from "../logger.js";

// ===== Types =====

/** LLM 客户端配置（与 AppConfig.llm 结构对齐，支持独立覆盖） */
export interface LLMClientConfig {
  apiKey?: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  retryCount: number;
}

/** 聊天消息 */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** 聊天补全请求 */
export interface ChatCompletionRequest {
  messages: ChatMessage[];
  model?: string;
  max_tokens?: number;
  temperature?: number;
  stream?: boolean;
}

/** OpenAI 兼容的 Chat Completion 响应 */
interface OpenAIResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    message: {
      role: string;
      content: string;
    };
    finish_reason: string;
  }[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/** 补全结果 */
export interface CompletionResult {
  content: string;
  tokenUsage: TokenUsage;
  model: string;
  finishReason: string;
}

// ===== Client =====

/**
 * OpenAI 兼容格式的 LLM API 客户端
 *
 * 使用方法：
 * ```ts
 * const client = new LLMClient({ apiKey: "sk-xxx", model: "claude-sonnet-4-20250506" });
 * const result = await client.complete([
 *   { role: "system", content: "你是一个医疗助手。" },
 *   { role: "user", content: "请总结以下风险..." }
 * ]);
 * ```
 */
export class LLMClient {
  private config: LLMClientConfig;
  private enabled: boolean;

  constructor(config: Partial<LLMClientConfig> = {}, mode?: LLMMode) {
    this.config = {
      apiKey: config.apiKey,
      baseUrl: config.baseUrl ?? "https://api.openai.com/v1",
      model: config.model ?? "gpt-4o",
      maxTokens: config.maxTokens ?? 2048,
      temperature: config.temperature ?? 0.3,
      timeoutMs: config.timeoutMs ?? 30000,
      retryCount: config.retryCount ?? 2,
    };

    // LLM 启用判断：无 key 则强制降级
    this.enabled = !!this.config.apiKey;
    if (mode === "ENABLED" && !this.config.apiKey) {
      getLogger().warn({ event: "llm_config" }, "mode=ENABLED but no apiKey provided; client will return fallback responses");
      this.enabled = false;
    } else if (mode === "FALLBACK") {
      this.enabled = false;
    } else if (mode === "AUTO") {
      this.enabled = !!this.config.apiKey;
    }
  }

  /** 客户端是否可用（有 API key） */
  get isEnabled(): boolean {
    return this.enabled;
  }

  /** 当前模型名称 */
  get model(): string {
    return this.config.model;
  }

  /** 当前使用的 base URL */
  get baseUrl(): string {
    return this.config.baseUrl;
  }

  /**
   * 发送聊天补全请求
   * @param messages 消息列表
   * @param overrides 可选覆盖参数（model / max_tokens / temperature）
   */
  async complete(
    messages: ChatMessage[],
    overrides?: Partial<Pick<ChatCompletionRequest, "model" | "max_tokens" | "temperature">>,
  ): Promise<CompletionResult> {
    if (!this.enabled) {
      throw new LLMNotEnabledError("LLM client is disabled (no API key or mode=FALLBACK)");
    }

    const requestBody: ChatCompletionRequest = {
      messages,
      model: overrides?.model ?? this.config.model,
      max_tokens: overrides?.max_tokens ?? this.config.maxTokens,
      temperature: overrides?.temperature ?? this.config.temperature,
    };

    const url = `${this.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const lastError: Error[] = [];
    const startTime = Date.now();

    for (let attempt = 0; attempt <= this.config.retryCount; attempt++) {
      try {
        const result = await this.makeRequest(url, requestBody);
        const durationMs = Date.now() - startTime;
        getLogger().info(
          {
            event: "llm_call",
            model: result.model,
            durationMs,
            promptTokens: result.tokenUsage.prompt,
            completionTokens: result.tokenUsage.completion,
            totalTokens: result.tokenUsage.total,
          },
          `LLM ${result.model} ${durationMs}ms (${result.tokenUsage.total} tokens)`,
        );
        return result;
      } catch (err) {
        lastError.push(err instanceof Error ? err : new Error(String(err)));

        // 最后一次尝试后不再等待
        if (attempt < this.config.retryCount) {
          const delay = this.computeBackoff(attempt);
          getLogger().warn(
            { event: "llm_retry", attempt: attempt + 1, retryAfterMs: delay, error: String(err) },
            `LLM API attempt ${attempt + 1} failed, retrying in ${delay}ms`,
          );
          await sleep(delay);
        }
      }
    }

    const durationMs = Date.now() - startTime;
    getLogger().error(
      {
        event: "llm_call",
        model: this.config.model,
        durationMs,
        error: `Failed after ${this.config.retryCount + 1} attempts`,
        attemptCount: this.config.retryCount + 1,
      },
      `LLM ${this.config.model} 调用失败 (${this.config.retryCount + 1} 次尝试后)`,
    );

    throw new LLMRequestError(
      `LLM API request failed after ${this.config.retryCount + 1} attempts`,
      lastError,
    );
  }

  // ===== Private =====

  private async makeRequest(url: string, body: ChatCompletionRequest): Promise<CompletionResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        throw new LLMRequestError(
          `LLM API responded with status ${response.status}: ${errorBody.slice(0, 300)}`,
        );
      }

      const data = (await response.json()) as OpenAIResponse;

      const content = data.choices?.[0]?.message?.content ?? "";
      const finishReason = data.choices?.[0]?.finish_reason ?? "unknown";

      const tokenUsage: TokenUsage = {
        prompt: data.usage?.prompt_tokens ?? 0,
        completion: data.usage?.completion_tokens ?? 0,
        total: data.usage?.total_tokens ?? 0,
        estimatedCostUSD: this.estimateCost(
          data.usage?.prompt_tokens ?? 0,
          data.usage?.completion_tokens ?? 0,
          data.model ?? body.model ?? this.config.model,
        ),
      };

      return {
        content,
        tokenUsage,
        model: data.model ?? body.model ?? this.config.model,
        finishReason,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * 指数退避 + 随机抖动
   * 退避序列：~1s, ~2s, ~4s ...
   */
  private computeBackoff(attempt: number): number {
    const baseMs = 1000;
    const maxJitter = 500;
    const exponential = Math.min(baseMs * Math.pow(2, attempt), 15000);
    const jitter = Math.floor(Math.random() * maxJitter);
    return exponential + jitter;
  }

  /**
   * 根据模型和 token 用量估算成本（美元）
   *
   * 参考价（2025–2026 常见模型，仅供参考，非精确计费）：
   * - GPT-4o / Claude Sonnet 4: ~$3/M input, ~$15/M output
   * - Claude Haiku 3.5: ~$0.8/M input, ~$4/M output
   * - DeepSeek-V3: ~$0.27/M input, ~$1.1/M output
   * - 其他：按 GPT-4o 价格估算
   */
  private estimateCost(promptTokens: number, completionTokens: number, model: string): number {
    const m = model.toLowerCase();
    let inputPricePerM = 3;
    let outputPricePerM = 15;

    if (m.includes("haiku")) {
      inputPricePerM = 0.8;
      outputPricePerM = 4;
    } else if (m.includes("deepseek") || m.includes("ds-")) {
      inputPricePerM = 0.27;
      outputPricePerM = 1.1;
    } else if (m.includes("gpt-4o-mini")) {
      inputPricePerM = 0.15;
      outputPricePerM = 0.6;
    } else if (m.includes("claude-sonnet")) {
      inputPricePerM = 3;
      outputPricePerM = 15;
    } else if (m.includes("claude-opus")) {
      inputPricePerM = 15;
      outputPricePerM = 75;
    } else if (m.includes("gpt-4")) {
      inputPricePerM = 2.5;
      outputPricePerM = 10;
    }

    const inputCost = (promptTokens / 1_000_000) * inputPricePerM;
    const outputCost = (completionTokens / 1_000_000) * outputPricePerM;
    return Number((inputCost + outputCost).toFixed(6));
  }
}

// ===== Factory =====

/**
 * 从 AppConfig 创建 LLMClient 实例
 * @param config 应用配置
 * @returns LLMClient 实例
 */
export function createLLMClientFromConfig(config: Pick<AppConfig, "llm">): LLMClient {
  return new LLMClient(
    {
      apiKey: config.llm.apiKey,
      baseUrl: config.llm.baseUrl,
      model: config.llm.model,
      maxTokens: config.llm.maxTokens,
      temperature: config.llm.temperature,
      timeoutMs: config.llm.timeoutMs,
      retryCount: config.llm.retryCount,
    },
    config.llm.mode,
  );
}

// ===== Error Types =====

/** LLM 客户端未启用（无 API key 或降级模式） */
export class LLMNotEnabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LLMNotEnabledError";
  }
}

/** LLM API 请求失败 */
export class LLMRequestError extends Error {
  /** 各次尝试的原始错误 */
  public readonly errors: Error[];

  constructor(message: string, errors?: Error[]) {
    super(message);
    this.name = "LLMRequestError";
    this.errors = errors ?? [];
  }
}

// ===== Utilities =====

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
