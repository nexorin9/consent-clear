/**
 * 配置管理系统
 *
 * 职责：
 * 1. 加载 .env 文件的环境变量（手动 dotenv 实现，无外部依赖）
 * 2. 将环境变量映射为 AppConfig 类型
 * 3. 验证配置合法性（端口范围、必需字段等）
 * 4. 支持运行时配置热重载（基于时间间隔检查）
 */

import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "./types/index.js";
import { LLMMode, LogLevel, RiskSortBy } from "./types/index.js";

// ===== 全局状态 =====

let cachedConfig: AppConfig | null = null;
let configLoadTime = 0;
const CONFIG_RELOAD_INTERVAL_MS = 5000;

// ===== .env 文件解析 =====

/**
 * 从 .env 文件内容解析键值对
 *
 * 支持格式：
 *   KEY=VALUE
 *   export KEY=VALUE
 *   KEY='quoted value'
 *   KEY="quoted value"
 *   # 注释（整行）
 *   行尾内联注释（值后空格+ #）
 *
 * 不支持：
 *   值内换行（多行值）
 *   ${VAR} 变量替换
 */
export function parseEnvFile(content: string): Record<string, string> {
  const env: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    // 跳过空行和注释
    if (!line || line.startsWith("#")) continue;

    // 匹配 KEY=VALUE，可选 "export " 前缀
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;

    const key = match[1];
    let value = match[2].trim();

    // 处理引号包裹的值
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      // 非引号值：移除行尾内联注释（空格后跟 #）
      const hashIdx = value.indexOf(" #");
      if (hashIdx >= 0) {
        value = value.slice(0, hashIdx).trimEnd();
      }
    }

    env[key] = value;
  }

  return env;
}

/**
 * 从文件系统加载 .env 文件到 process.env
 *
 * 搜索顺序（按目录）：
 *   1. 当前工作目录
 *   2. 父目录（当 cwd 是子目录时）
 *
 * 每个目录下搜索顺序：
 *   .env → .env.local（后者优先级更高）
 *
 * 不会覆盖 process.env 中已有的值。
 */
export function loadEnvFile(cwd?: string): void {
  const dirs = [
    path.resolve(cwd || process.cwd()),
  ];

  // 尝试父目录（当工作在项目子目录时）
  const parent = path.resolve(cwd || process.cwd(), "..");
  if (parent !== dirs[0]) {
    dirs.push(parent);
  }

  const seen = new Set<string>();

  for (const dir of dirs) {
    for (const name of [".env.local", ".env"]) {
      const filePath = path.join(dir, name);
      if (seen.has(filePath) || !fs.existsSync(filePath)) continue;
      seen.add(filePath);

      try {
        const content = fs.readFileSync(filePath, "utf-8");
        const parsed = parseEnvFile(content);

        for (const [key, value] of Object.entries(parsed)) {
          if (!(key in process.env)) {
            process.env[key] = value;
          }
        }
      } catch {
        // 静默忽略无法读取的 .env 文件
      }
    }
  }
}

// ===== 配置加载 =====

export interface ConfigOptions {
  /** 不自动加载 .env 文件 */
  noEnvFile?: boolean;
  /** 自定义工作目录（用于 .env 搜索） */
  cwd?: string;
  /** 配置覆盖（优先级最高） */
  overrides?: Partial<AppConfig>;
}

/**
 * 创建默认配置
 */
export function createDefaultConfig(): AppConfig {
  return {
    port: 3000,
    llm: {
      mode: LLMMode.AUTO,
      apiKey: undefined,
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      maxTokens: 2048,
      temperature: 0.3,
      timeoutMs: 30000,
      retryCount: 2,
    },
    card: {
      showOriginal: true,
      showSummary: true,
      includeSignature: true,
      sortBy: RiskSortBy.SEVERITY,
    },
    logLevel: LogLevel.INFO,
    upload: {
      maxFileSizeMB: 50,
      allowedExtensions: [".pdf", ".docx", ".doc", ".txt", ".text"],
    },
  };
}

/**
 * 从环境变量加载配置
 *
 * 使用 createDefaultConfig() 的默认值，然后被环境变量覆盖。
 * 仅处理已知的环境变量键名。
 */
export function loadConfigFromEnv(): AppConfig {
  const config = createDefaultConfig();

  // --- 端口 ---
  const portRaw = process.env.PORT;
  if (portRaw) {
    const port = parseInt(portRaw, 10);
    if (!isNaN(port) && Number.isInteger(port) && port >= 1 && port <= 65535) {
      config.port = port;
    }
  }

  // --- LLM 配置 ---
  if (process.env.LLM_API_KEY) {
    config.llm.apiKey = process.env.LLM_API_KEY;
  }
  if (process.env.LLM_BASE_URL) {
    config.llm.baseUrl = process.env.LLM_BASE_URL.replace(/\/+$/, "");
  }
  if (process.env.LLM_MODEL) {
    config.llm.model = process.env.LLM_MODEL;
  }
  if (process.env.LLM_MAX_TOKENS) {
    const v = parseInt(process.env.LLM_MAX_TOKENS, 10);
    if (!isNaN(v) && v > 0) config.llm.maxTokens = v;
  }
  if (process.env.LLM_TEMPERATURE) {
    const v = parseFloat(process.env.LLM_TEMPERATURE);
    if (!isNaN(v) && v >= 0 && v <= 2) config.llm.temperature = v;
  }
  if (process.env.LLM_TIMEOUT_MS) {
    const v = parseInt(process.env.LLM_TIMEOUT_MS, 10);
    if (!isNaN(v) && v >= 1000) config.llm.timeoutMs = v;
  }
  if (process.env.LLM_RETRY_COUNT) {
    const v = parseInt(process.env.LLM_RETRY_COUNT, 10);
    if (!isNaN(v) && v >= 0 && v <= 10) config.llm.retryCount = v;
  }
  if (process.env.LLM_MODE) {
    const mode = process.env.LLM_MODE.toUpperCase();
    if (mode === "ENABLED" || mode === "FALLBACK" || mode === "AUTO") {
      config.llm.mode = mode as LLMMode;
    }
  }

  // --- 卡片配置 ---
  if (process.env.CARD_SHOW_ORIGINAL !== undefined) {
    config.card.showOriginal = process.env.CARD_SHOW_ORIGINAL !== "false" &&
      process.env.CARD_SHOW_ORIGINAL !== "0";
  }
  if (process.env.CARD_SHOW_SUMMARY !== undefined) {
    config.card.showSummary = process.env.CARD_SHOW_SUMMARY !== "false" &&
      process.env.CARD_SHOW_SUMMARY !== "0";
  }
  if (process.env.CARD_INCLUDE_SIGNATURE !== undefined) {
    config.card.includeSignature = process.env.CARD_INCLUDE_SIGNATURE !== "false" &&
      process.env.CARD_INCLUDE_SIGNATURE !== "0";
  }
  if (process.env.CARD_SORT_BY) {
    const sortBy = process.env.CARD_SORT_BY.toUpperCase();
    if (sortBy === "SEVERITY" || sortBy === "CATEGORY" || sortBy === "ORIGINAL_ORDER") {
      config.card.sortBy = sortBy as RiskSortBy;
    }
  }
  if (process.env.CARD_HOSPITAL_NAME) {
    config.card.hospitalName = process.env.CARD_HOSPITAL_NAME;
  }

  // --- 日志级别 ---
  if (process.env.LOG_LEVEL) {
    const level = process.env.LOG_LEVEL.toLowerCase();
    if (level === "debug" || level === "info" || level === "warn" || level === "error") {
      config.logLevel = level as LogLevel;
    }
  }

  // --- 上传配置 ---
  if (process.env.MAX_FILE_SIZE_MB) {
    const v = parseInt(process.env.MAX_FILE_SIZE_MB, 10);
    if (!isNaN(v) && v >= 1 && v <= 500) config.upload.maxFileSizeMB = v;
  }
  if (process.env.ALLOWED_EXTENSIONS) {
    config.upload.allowedExtensions = process.env.ALLOWED_EXTENSIONS
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.startsWith(".") && s.length > 1);
  }

  return config;
}

// ===== 配置校验 =====

export interface ValidationError {
  field: string;
  message: string;
}

const VALID_LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

/**
 * 校验配置合法性
 *
 * @param config 待校验的配置
 * @returns 错误列表（空数组表示通过）
 */
export function validateConfig(config: AppConfig): ValidationError[] {
  const errors: ValidationError[] = [];

  // 端口
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    errors.push({ field: "port", message: "端口号必须为 1–65535 的整数" });
  }

  // LLM 配置
  if (!config.llm.baseUrl || typeof config.llm.baseUrl !== "string") {
    errors.push({ field: "llm.baseUrl", message: "LLM API 地址不能为空" });
  }
  if (!config.llm.model || typeof config.llm.model !== "string") {
    errors.push({ field: "llm.model", message: "LLM 模型名称不能为空" });
  }
  if (!Number.isInteger(config.llm.maxTokens) || config.llm.maxTokens < 1) {
    errors.push({ field: "llm.maxTokens", message: "maxTokens 必须为正整数" });
  }
  if (typeof config.llm.temperature !== "number" || config.llm.temperature < 0 || config.llm.temperature > 2) {
    errors.push({ field: "llm.temperature", message: "temperature 必须为 0–2 的数值" });
  }
  if (!Number.isInteger(config.llm.timeoutMs) || config.llm.timeoutMs < 1000) {
    errors.push({ field: "llm.timeoutMs", message: "超时时间必须 ≥ 1000ms" });
  }
  if (!Number.isInteger(config.llm.retryCount) || config.llm.retryCount < 0 || config.llm.retryCount > 10) {
    errors.push({ field: "llm.retryCount", message: "重试次数必须为 0–10 的整数" });
  }

  // 日志级别
  if (!VALID_LOG_LEVELS.includes(config.logLevel as typeof VALID_LOG_LEVELS[number])) {
    errors.push({ field: "logLevel", message: `日志级别必须为 ${VALID_LOG_LEVELS.join("/")}` });
  }

  // 上传配置
  if (typeof config.upload.maxFileSizeMB !== "number" || config.upload.maxFileSizeMB <= 0 || config.upload.maxFileSizeMB > 500) {
    errors.push({ field: "upload.maxFileSizeMB", message: "上传大小上限必须为 1–500 MB" });
  }
  if (!Array.isArray(config.upload.allowedExtensions) || config.upload.allowedExtensions.length === 0) {
    errors.push({ field: "upload.allowedExtensions", message: "至少允许一种文件扩展名" });
  }

  return errors;
}

// ===== 配置加载主入口 =====

/**
 * 加载完整配置
 *
 * 加载顺序（后面的覆盖前面的）：
 *   1. 默认配置（createDefaultConfig）
 *   2. .env 文件（loadEnvFile）
 *   3. 已知环境变量映射（loadConfigFromEnv）
 *   4. 传入的 overrides
 *
 * @param options 加载选项
 * @returns 完整 AppConfig
 */
export function loadConfig(options?: ConfigOptions): AppConfig {
  if (!options?.noEnvFile) {
    loadEnvFile(options?.cwd);
  }

  const config = loadConfigFromEnv();

  if (options?.overrides) {
    mergeConfig(config, options.overrides);
  }

  return config;
}

/**
 * 部分合并配置（仅合并覆盖提供的字段，不重置未提供的字段）
 */
function mergeConfig(base: AppConfig, override: Partial<AppConfig>): void {
  if (override.port !== undefined) base.port = override.port;
  if (override.logLevel !== undefined) base.logLevel = override.logLevel;

  if (override.llm) {
    if (override.llm.mode !== undefined) base.llm.mode = override.llm.mode;
    if (override.llm.apiKey !== undefined) base.llm.apiKey = override.llm.apiKey;
    if (override.llm.baseUrl !== undefined) base.llm.baseUrl = override.llm.baseUrl;
    if (override.llm.model !== undefined) base.llm.model = override.llm.model;
    if (override.llm.maxTokens !== undefined) base.llm.maxTokens = override.llm.maxTokens;
    if (override.llm.temperature !== undefined) base.llm.temperature = override.llm.temperature;
    if (override.llm.timeoutMs !== undefined) base.llm.timeoutMs = override.llm.timeoutMs;
    if (override.llm.retryCount !== undefined) base.llm.retryCount = override.llm.retryCount;
  }

  if (override.card) {
    if (override.card.showOriginal !== undefined) base.card.showOriginal = override.card.showOriginal;
    if (override.card.showSummary !== undefined) base.card.showSummary = override.card.showSummary;
    if (override.card.includeSignature !== undefined) base.card.includeSignature = override.card.includeSignature;
    if (override.card.sortBy !== undefined) base.card.sortBy = override.card.sortBy;
    if (override.card.hospitalName !== undefined) base.card.hospitalName = override.card.hospitalName;
    if (override.card.theme !== undefined) base.card.theme = override.card.theme;
  }

  if (override.upload) {
    if (override.upload.maxFileSizeMB !== undefined) base.upload.maxFileSizeMB = override.upload.maxFileSizeMB;
    if (override.upload.allowedExtensions !== undefined) base.upload.allowedExtensions = override.upload.allowedExtensions;
  }
}

// ===== 热重载支持 =====

/**
 * 获取配置（带缓存和自动热重载）
 *
 * 周期性检查配置是否需要热重载（基于时间间隔，非文件系统监听）。
 * 适用于长时间运行的服务器进程。
 *
 * @param options 加载选项（仅在首次加载时生效）
 * @returns AppConfig
 */
export function getConfig(options?: ConfigOptions): AppConfig {
  if (cachedConfig === null) {
    cachedConfig = loadConfig(options);
    configLoadTime = Date.now();
    return cachedConfig;
  }

  if (Date.now() - configLoadTime > CONFIG_RELOAD_INTERVAL_MS) {
    cachedConfig = loadConfigFromEnv();
    configLoadTime = Date.now();
  }

  return cachedConfig;
}

/**
 * 强制重新加载配置
 */
export function reloadConfig(): AppConfig {
  cachedConfig = loadConfigFromEnv();
  configLoadTime = Date.now();
  return cachedConfig;
}

/**
 * 获取配置缓存的上次加载时间
 */
export function getConfigLoadTime(): Date {
  return new Date(configLoadTime);
}

/**
 * 重置配置缓存（主要用于测试隔离）
 */
export function resetConfigCache(): void {
  cachedConfig = null;
  configLoadTime = 0;
}

// ===== 工具函数 =====

/**
 * 配置文件的内容摘要（用于日志/健康检查，不输出敏感字段）
 *
 * @param config 完整配置
 * @returns 脱敏后的配置摘要
 */
export function configSummary(config: AppConfig): Record<string, unknown> {
  return {
    port: config.port,
    logLevel: config.logLevel,
    llm: {
      mode: config.llm.mode,
      model: config.llm.model,
      baseUrl: config.llm.baseUrl,
      hasApiKey: !!config.llm.apiKey,
      maxTokens: config.llm.maxTokens,
    },
    card: {
      showOriginal: config.card.showOriginal,
      showSummary: config.card.showSummary,
      includeSignature: config.card.includeSignature,
      sortBy: config.card.sortBy,
    },
    upload: {
      maxFileSizeMB: config.upload.maxFileSizeMB,
      allowedExtensions: config.upload.allowedExtensions,
    },
  };
}
