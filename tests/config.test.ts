/**
 * 配置管理系统测试
 *
 * 覆盖：
 * - .env 解析（parseEnvFile）
 * - 默认配置（createDefaultConfig）
 * - 环境变量加载（loadConfigFromEnv）
 * - 配置校验（validateConfig）
 * - 加载主入口（loadConfig）
 * - 热重载（getConfig / reloadConfig / resetConfigCache）
 * - 配置摘要（configSummary）
 * - 边界情况和错误处理
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  parseEnvFile,
  loadConfigFromEnv,
  createDefaultConfig,
  validateConfig,
  loadConfig,
  getConfig,
  reloadConfig,
  resetConfigCache,
  configSummary,
  getConfigLoadTime,
} from "../src/config.js";
import { LLMMode, LogLevel, RiskSortBy } from "../src/types/index.js";

// ===== 辅助：保存/恢复环境变量 =====

const ENV_KEYS = [
  "PORT",
  "LLM_API_KEY",
  "LLM_BASE_URL",
  "LLM_MODEL",
  "LLM_MAX_TOKENS",
  "LLM_TEMPERATURE",
  "LLM_TIMEOUT_MS",
  "LLM_RETRY_COUNT",
  "LLM_MODE",
  "CARD_SHOW_ORIGINAL",
  "CARD_SHOW_SUMMARY",
  "CARD_INCLUDE_SIGNATURE",
  "CARD_SORT_BY",
  "CARD_HOSPITAL_NAME",
  "LOG_LEVEL",
  "MAX_FILE_SIZE_MB",
  "ALLOWED_EXTENSIONS",
];

let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  // 保存相关环境变量
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
  resetConfigCache();
});

function restoreEnv(): void {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
}

function clearEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

// ===== 1. .env 解析 =====

describe("parseEnvFile", () => {
  it("解析基本 KEY=VALUE", () => {
    const result = parseEnvFile("PORT=3000\nLOG_LEVEL=debug");
    expect(result).toEqual({ PORT: "3000", LOG_LEVEL: "debug" });
  });

  it("跳过注释和空行", () => {
    const result = parseEnvFile(
      "# 这是注释\n\nPORT=3000\n\n# 另一个注释\nLOG_LEVEL=info\n",
    );
    expect(result).toEqual({ PORT: "3000", LOG_LEVEL: "info" });
  });

  it("支持 export 前缀", () => {
    const result = parseEnvFile("export PORT=3000\nexport LOG_LEVEL=debug");
    expect(result).toEqual({ PORT: "3000", LOG_LEVEL: "debug" });
  });

  it("支持引号包裹的值", () => {
    const result = parseEnvFile(
      'LLM_MODEL="gpt-4o"\nLLM_BASE_URL=\'https://api.openai.com/v1\'\nEMPTY=""',
    );
    expect(result).toEqual({
      LLM_MODEL: "gpt-4o",
      LLM_BASE_URL: "https://api.openai.com/v1",
      EMPTY: "",
    });
  });

  it("处理行尾内联注释", () => {
    const result = parseEnvFile(
      'LLM_MODEL=gpt-4o # 模型名称\nPORT=3000 # 端口',
    );
    expect(result).toEqual({
      LLM_MODEL: "gpt-4o",
      PORT: "3000",
    });
  });

  it("忽略无效行（无等号、无 key）", () => {
    const result = parseEnvFile("=value\nKEY\nPORT=3000");
    expect(result).toEqual({ PORT: "3000" });
  });

  it("处理值中包含等号的情况", () => {
    const result = parseEnvFile('LLM_BASE_URL=https://api.openai.com/v1?test=true');
    expect(result).toEqual({
      LLM_BASE_URL: "https://api.openai.com/v1?test=true",
    });
  });

  it("处理 Windows 换行符 (CRLF)", () => {
    const result = parseEnvFile("PORT=3000\r\nLOG_LEVEL=debug\r\n");
    expect(result).toEqual({ PORT: "3000", LOG_LEVEL: "debug" });
  });

  it("处理空内容", () => {
    expect(parseEnvFile("")).toEqual({});
    expect(parseEnvFile("# only comment")).toEqual({});
    expect(parseEnvFile("\n\n  \n")).toEqual({});
  });
});

// ===== 2. 默认配置 =====

describe("createDefaultConfig", () => {
  it("返回合理的默认值", () => {
    const config = createDefaultConfig();
    expect(config.port).toBe(3000);
    expect(config.llm.mode).toBe(LLMMode.AUTO);
    expect(config.llm.baseUrl).toBe("https://api.openai.com/v1");
    expect(config.llm.model).toBe("gpt-4o");
    expect(config.llm.maxTokens).toBe(2048);
    expect(config.llm.temperature).toBe(0.3);
    expect(config.llm.timeoutMs).toBe(30000);
    expect(config.llm.retryCount).toBe(2);
    expect(config.card.showOriginal).toBe(true);
    expect(config.card.showSummary).toBe(true);
    expect(config.card.includeSignature).toBe(true);
    expect(config.card.sortBy).toBe(RiskSortBy.SEVERITY);
    expect(config.logLevel).toBe(LogLevel.INFO);
    expect(config.upload.maxFileSizeMB).toBe(50);
    expect(config.upload.allowedExtensions).toContain(".pdf");
    expect(config.llm.apiKey).toBeUndefined();
  });

  it("每次返回新对象（不会被引用修改影响）", () => {
    const a = createDefaultConfig();
    const b = createDefaultConfig();
    a.port = 9999;
    expect(b.port).toBe(3000);
  });
});

// ===== 3. 环境变量加载 =====

describe("loadConfigFromEnv", () => {
  beforeEach(() => {
    clearEnv();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("无环境变量时返回默认配置", () => {
    const config = loadConfigFromEnv();
    expect(config.port).toBe(3000);
    expect(config.llm.model).toBe("gpt-4o");
  });

  it("读取端口环境变量", () => {
    process.env.PORT = "8080";
    const config = loadConfigFromEnv();
    expect(config.port).toBe(8080);
  });

  it("忽略无效端口值", () => {
    process.env.PORT = "abc";
    const config = loadConfigFromEnv();
    expect(config.port).toBe(3000);
  });

  it("读取 LLM 配置", () => {
    process.env.LLM_API_KEY = "sk-test-key";
    process.env.LLM_BASE_URL = "https://api.example.com/v1";
    process.env.LLM_MODEL = "claude-sonnet-4-20260506";
    process.env.LLM_MAX_TOKENS = "4096";
    process.env.LLM_TEMPERATURE = "0.7";
    process.env.LLM_TIMEOUT_MS = "60000";
    process.env.LLM_RETRY_COUNT = "3";
    process.env.LLM_MODE = "ENABLED";

    const config = loadConfigFromEnv();
    expect(config.llm.apiKey).toBe("sk-test-key");
    expect(config.llm.baseUrl).toBe("https://api.example.com/v1");
    expect(config.llm.model).toBe("claude-sonnet-4-20260506");
    expect(config.llm.maxTokens).toBe(4096);
    expect(config.llm.temperature).toBe(0.7);
    expect(config.llm.timeoutMs).toBe(60000);
    expect(config.llm.retryCount).toBe(3);
    expect(config.llm.mode).toBe(LLMMode.ENABLED);
  });

  it("读取卡片配置", () => {
    process.env.CARD_SHOW_ORIGINAL = "false";
    process.env.CARD_SHOW_SUMMARY = "0";
    process.env.CARD_INCLUDE_SIGNATURE = "true";
    process.env.CARD_SORT_BY = "CATEGORY";
    process.env.CARD_HOSPITAL_NAME = "市人民医院";

    const config = loadConfigFromEnv();
    expect(config.card.showOriginal).toBe(false);
    expect(config.card.showSummary).toBe(false);
    expect(config.card.includeSignature).toBe(true);
    expect(config.card.sortBy).toBe(RiskSortBy.CATEGORY);
    expect(config.card.hospitalName).toBe("市人民医院");
  });

  it("读取日志级别", () => {
    process.env.LOG_LEVEL = "debug";
    const config = loadConfigFromEnv();
    expect(config.logLevel).toBe(LogLevel.DEBUG);
  });

  it("忽略无效日志级别", () => {
    process.env.LOG_LEVEL = "trace";
    const config = loadConfigFromEnv();
    expect(config.logLevel).toBe(LogLevel.INFO);
  });

  it("读取上传配置", () => {
    process.env.MAX_FILE_SIZE_MB = "100";
    process.env.ALLOWED_EXTENSIONS = ".pdf,.txt,.jpg";
    const config = loadConfigFromEnv();
    expect(config.upload.maxFileSizeMB).toBe(100);
    expect(config.upload.allowedExtensions).toEqual([".pdf", ".txt", ".jpg"]);
  });
});

// ===== 4. 配置校验 =====

describe("validateConfig", () => {
  it("默认配置通过校验", () => {
    const config = createDefaultConfig();
    const errors = validateConfig(config);
    expect(errors).toHaveLength(0);
  });

  it("检测无效端口", () => {
    const config = createDefaultConfig();
    config.port = 0;
    expect(validateConfig(config).some((e) => e.field === "port")).toBe(true);
    config.port = 70000;
    expect(validateConfig(config).some((e) => e.field === "port")).toBe(true);
    config.port = 3.5;
    expect(validateConfig(config).some((e) => e.field === "port")).toBe(true);
  });

  it("检测空 URL", () => {
    const config = createDefaultConfig();
    config.llm.baseUrl = "";
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "llm.baseUrl")).toBe(true);
  });

  it("检测无效 maxTokens", () => {
    const config = createDefaultConfig();
    config.llm.maxTokens = -1;
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "llm.maxTokens")).toBe(true);
  });

  it("检测无效 temperature", () => {
    const config = createDefaultConfig();
    config.llm.temperature = 3;
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "llm.temperature")).toBe(true);
  });

  it("检测无效超时", () => {
    const config = createDefaultConfig();
    config.llm.timeoutMs = 500;
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "llm.timeoutMs")).toBe(true);
  });

  it("检测无效重试次数", () => {
    const config = createDefaultConfig();
    config.llm.retryCount = 20;
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "llm.retryCount")).toBe(true);
  });

  it("检测无效日志级别", () => {
    const config = createDefaultConfig();
    // 通过类型断言注入非法值
    (config as Record<string, unknown>).logLevel = "trace";
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "logLevel")).toBe(true);
  });

  it("检测超大上传限制", () => {
    const config = createDefaultConfig();
    config.upload.maxFileSizeMB = 999;
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "upload.maxFileSizeMB")).toBe(true);
  });

  it("检测空扩展名列表", () => {
    const config = createDefaultConfig();
    config.upload.allowedExtensions = [];
    const errors = validateConfig(config);
    expect(errors.some((e) => e.field === "upload.allowedExtensions")).toBe(true);
  });

  it("一次返回全部错误", () => {
    const config = createDefaultConfig();
    config.port = 99999;
    config.llm.maxTokens = 0;
    config.upload.maxFileSizeMB = 999;
    config.llm.timeoutMs = 100;
    config.upload.allowedExtensions = [];

    const errors = validateConfig(config);
    expect(errors.length).toBeGreaterThanOrEqual(4);
  });
});

// ===== 5. loadConfig 主入口 =====

describe("loadConfig", () => {
  beforeEach(() => {
    clearEnv();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("无选项时返回默认配置", () => {
    const config = loadConfig({ noEnvFile: true });
    expect(config.port).toBe(3000);
  });

  it("应用环境变量覆盖", () => {
    process.env.PORT = "8080";
    process.env.LOG_LEVEL = "warn";
    const config = loadConfig({ noEnvFile: true });
    expect(config.port).toBe(8080);
    expect(config.logLevel).toBe("warn");
  });

  it("应用 overrides（最高优先级）", () => {
    process.env.PORT = "8080";
    const config = loadConfig({
      noEnvFile: true,
      overrides: { port: 9090 },
    });
    // overrides 应覆盖环境变量
    expect(config.port).toBe(9090);
  });

  it("overrides 部分合并", () => {
    process.env.LOG_LEVEL = "error";
    const config = loadConfig({
      noEnvFile: true,
      overrides: { port: 5000 },
    });
    // port 被 override，logLevel 从环境变量读取
    expect(config.port).toBe(5000);
    expect(config.logLevel).toBe("error");
  });

  it("overrides 深层合并 LLM 配置", () => {
    process.env.LLM_MODEL = "gpt-4o";
    const config = loadConfig({
      noEnvFile: true,
      overrides: {
        llm: {
          mode: LLMMode.ENABLED,
          apiKey: "sk-override",
          baseUrl: "https://override.example.com/v1",
          model: "claude-opus",
          maxTokens: 8192,
          temperature: 0.5,
          timeoutMs: 60000,
          retryCount: 5,
        },
      },
    });
    expect(config.llm.mode).toBe(LLMMode.ENABLED);
    expect(config.llm.apiKey).toBe("sk-override");
    expect(config.llm.model).toBe("claude-opus");
  });
});

// ===== 6. 热重载 =====

describe("getConfig / reloadConfig", () => {
  beforeEach(() => {
    clearEnv();
    resetConfigCache();
  });

  afterEach(() => {
    restoreEnv();
    resetConfigCache();
  });

  it("首次调用加载配置", () => {
    const config = getConfig({ noEnvFile: true });
    expect(config.port).toBe(3000);
  });

  it("reloadConfig 重新读取环境变量", () => {
    const config1 = getConfig({ noEnvFile: true });
    expect(config1.port).toBe(3000);

    process.env.PORT = "5555";
    const config2 = reloadConfig();
    expect(config2.port).toBe(5555);
  });

  it("resetConfigCache 清除后重新加载", () => {
    process.env.PORT = "1234";
    const config1 = getConfig({ noEnvFile: true });
    expect(config1.port).toBe(1234);

    resetConfigCache();
    process.env.PORT = "5678";
    const config2 = getConfig({ noEnvFile: true });
    expect(config2.port).toBe(5678);
  });

  it("getConfigLoadTime 返回时间", () => {
    resetConfigCache();
    getConfig({ noEnvFile: true });
    const t = getConfigLoadTime();
    expect(t).toBeInstanceOf(Date);
    expect(t.getTime()).toBeGreaterThan(0);
  });
});

// ===== 7. configSummary =====

describe("configSummary", () => {
  it("返回脱敏后的配置摘要", () => {
    const config = createDefaultConfig();
    config.llm.apiKey = "sk-secret-key";
    const summary = configSummary(config);

    expect(summary.port).toBe(3000);
    expect(summary.logLevel).toBe("info");

    const llmSummary = summary.llm as Record<string, unknown>;
    expect(llmSummary.hasApiKey).toBe(true);
    // API key 不应出现在摘要中
    expect(JSON.stringify(summary)).not.toContain("sk-secret-key");

    expect(llmSummary.model).toBe("gpt-4o");
    expect(llmSummary.mode).toBe(LLMMode.AUTO);
  });

  it("无 API key 时 hasApiKey 为 false", () => {
    const config = createDefaultConfig();
    const summary = configSummary(config);
    expect((summary.llm as Record<string, unknown>).hasApiKey).toBe(false);
  });
});

// ===== 8. 边界情况 =====

describe("边界情况", () => {
  beforeEach(() => {
    clearEnv();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("超大上传限制被限制", () => {
    process.env.MAX_FILE_SIZE_MB = "99999";
    const config = loadConfigFromEnv();
    expect(config.upload.maxFileSizeMB).toBe(50);
  });

  it("负温度值限制", () => {
    process.env.LLM_TEMPERATURE = "-1";
    const config = loadConfigFromEnv();
    expect(config.llm.temperature).toBe(0.3);
  });

  it("ALLOWED_EXTENSIONS 过滤无效扩展名", () => {
    process.env.ALLOWED_EXTENSIONS = "pdf, .txt, , .docx";
    const config = loadConfigFromEnv();
    expect(config.upload.allowedExtensions).toEqual([".txt", ".docx"]);
  });

  it("LLM_BASE_URL 剔除尾部斜杠", () => {
    process.env.LLM_BASE_URL = "https://api.openai.com/v1/";
    const config = loadConfigFromEnv();
    expect(config.llm.baseUrl).toBe("https://api.openai.com/v1");
  });
});
