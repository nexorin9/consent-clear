/**
 * 结构化日志系统
 *
 * 基于 pino（低开销 JSON logger），支持：
 * - 分级日志（debug/info/warn/error/fatal）
 * - 控制台输出（开发环境带 pino-pretty 美化）
 * - 文件输出（可选，支持按大小轮转）
 * - HTTP 请求日志中间件
 * - LLM API 调用日志辅助函数
 */

import pino from "pino";
import type { Request, Response, NextFunction } from "express";
import fs from "node:fs";
import path from "node:path";

// ===== 类型 =====

export interface LoggerOptions {
  /** 日志级别（默认从环境变量 LOG_LEVEL 读取，兜底 info） */
  level?: string;
  /** 日志目录（默认 logs/） */
  logDir?: string;
  /** 是否启用文件日志（默认自动：LOG_FILE=true 或 LOG_DIR 有值时启用） */
  enableFileLogging?: boolean;
  /** 是否启用控制台日志（默认 true） */
  enableConsoleLogging?: boolean;
  /** 单文件最大字节数（默认 10MB） */
  maxFileSize?: number;
  /** 保留的轮转文件数（默认 5） */
  maxFiles?: number;
  /** 应用名称（默认 consent-clear） */
  name?: string;
}

// ===== 默认值 =====

function defaultOptions(): LoggerOptions {
  return {
    level: process.env.LOG_LEVEL || "info",
    logDir: process.env.LOG_DIR || "logs",
    enableFileLogging:
      process.env.LOG_FILE === "true" || process.env.LOG_DIR !== undefined,
    enableConsoleLogging: true,
    maxFileSize: 10 * 1024 * 1024, // 10MB
    maxFiles: 5,
    name: "consent-clear",
  };
}

// ===== logger 单例 =====

let _logger: pino.Logger | null = null;
let _currentOptions: LoggerOptions = {};

/**
 * 创建 pino logger 实例
 *
 * 输出策略：
 * - 控制台：NODE_ENV=production 时输出 JSON，否则带 pino-pretty 美化
 * - 文件：若 enableFileLogging=true，写入 {logDir}/consent-clear.log
 */
export function createLogger(options?: LoggerOptions): pino.Logger {
  const opts = { ...defaultOptions(), ...options };
  _currentOptions = opts;
  const level = opts.level || "info";

  // 构建 transport targets
  const targets: pino.TransportTargetOptions[] = [];

  // 控制台输出
  if (opts.enableConsoleLogging !== false) {
    const isProd = process.env.NODE_ENV === "production";
    targets.push({
      target: isProd ? "pino/file" : "pino-pretty",
      options: isProd
        ? { destination: 1 }
        : { destination: 1, colorize: true, translateTime: "SYS:HH:MM:ss" },
      level,
    });
  }

  // 文件输出（可选）
  if (opts.enableFileLogging && opts.logDir) {
    const logDir = path.resolve(process.cwd(), opts.logDir);
    if (!fs.existsSync(logDir)) {
      try {
        fs.mkdirSync(logDir, { recursive: true });
      } catch { /* 目录创建失败时仅使用控制台 */ }
    }

    if (fs.existsSync(logDir)) {
      const logFile = path.join(logDir, "consent-clear.log");
      targets.push({
        target: "pino/file",
        options: { destination: logFile, mkdir: true },
        level,
      });
    }
  }

  // 兜底：至少有一个输出
  if (targets.length === 0) {
    targets.push({
      target: "pino/file",
      options: { destination: 1 },
      level,
    });
  }

  return pino({
    name: opts.name,
    level,
    transport: { targets },
  });
}

/**
 * 获取 logger 单例
 */
export function getLogger(): pino.Logger {
  if (!_logger) {
    _logger = createLogger();
  }
  return _logger;
}

/**
 * 替换 logger 实例（用于测试或自定义配置）
 */
export function setLogger(logger: pino.Logger): void {
  _logger = logger;
}

/**
 * 获取当前 LoggerOptions
 */
export function getLoggerOptions(): LoggerOptions {
  return { ..._currentOptions };
}

// ===== 快捷函数 =====

export function debug(msg: string, ...args: unknown[]): void {
  getLogger().debug(args.length > 0 ? args[0] : undefined, msg);
}

export function info(msg: string, ...args: unknown[]): void {
  getLogger().info(args.length > 0 ? args[0] : undefined, msg);
}

export function warn(msg: string, ...args: unknown[]): void {
  getLogger().warn(args.length > 0 ? args[0] : undefined, msg);
}

export function error(msg: string, ...args: unknown[]): void {
  getLogger().error(args.length > 0 ? args[0] : undefined, msg);
}

export function fatal(msg: string, ...args: unknown[]): void {
  getLogger().fatal(args.length > 0 ? args[0] : undefined, msg);
}

// ===== Express 请求日志中间件 =====

/**
 * Express 请求日志中间件
 *
 * 自动记录：
 * - 请求开始（debug 级别）
 * - 请求完成（info/warn/error 级别，取决于状态码）
 * - 耗时（毫秒）
 */
export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const log = getLogger();
  const start = Date.now();

  log.debug({ method: req.method, path: req.path }, `--> ${req.method} ${req.path}`);

  res.on("finish", () => {
    const duration = Date.now() - start;
    const statusCode = res.statusCode;

    const logData = {
      method: req.method,
      path: req.path,
      statusCode,
      durationMs: duration,
    };

    if (statusCode >= 500) {
      log.error(logData, `${req.method} ${req.path} ${statusCode} ${duration}ms`);
    } else if (statusCode >= 400) {
      log.warn(logData, `${req.method} ${req.path} ${statusCode} ${duration}ms`);
    } else {
      log.info(logData, `${req.method} ${req.path} ${statusCode} ${duration}ms`);
    }
  });

  next();
}

// ===== LLM API 调用日志 =====

export interface LLMCallLogParams {
  /** 模型名称 */
  model: string;
  /** 提示词 token 数 */
  promptTokens?: number;
  /** 补全 token 数 */
  completionTokens?: number;
  /** 总 token 数 */
  totalTokens?: number;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 是否成功 */
  success: boolean;
  /** 错误信息（失败时） */
  error?: string;
}

/**
 * 记录 LLM API 调用日志
 */
export function logLLMCall(params: LLMCallLogParams): void {
  const log = getLogger();
  const base = {
    event: "llm_call",
    model: params.model,
    durationMs: params.durationMs,
  };

  if (params.totalTokens !== undefined) {
    Object.assign(base, {
      promptTokens: params.promptTokens,
      completionTokens: params.completionTokens,
      totalTokens: params.totalTokens,
    });
  }

  if (params.success) {
    log.info(
      base,
      `LLM ${params.model} ${params.durationMs}ms (${params.totalTokens ?? "?"} tokens)`,
    );
  } else {
    log.error(
      { ...base, error: params.error },
      `LLM ${params.model} 调用失败: ${params.error}`,
    );
  }
}

// ===== 服务器启动日志 =====

export interface ServerStartupInfo {
  port: number;
  logLevel: string;
  llmConfigured: boolean;
  llmModel: string;
  webDir: string;
}

/**
 * 输出服务器启动信息（对人类友好的格式）
 */
export function logServerStartup(info: ServerStartupInfo): void {
  const log = getLogger();
  log.info("=".repeat(40));
  log.info(`ConsentClear API Server v${process.env.npm_package_version || "1.0.0"}`);
  log.info("-".repeat(40));
  log.info(`Port:     ${info.port}`);
  log.info(`Web:      http://localhost:${info.port}`);
  log.info(`Health:   http://localhost:${info.port}/api/health`);
  log.info(`LogLevel: ${info.logLevel}`);
  log.info(`LogFile:  ${_currentOptions.enableFileLogging ? path.resolve(process.cwd(), _currentOptions.logDir || "logs", "consent-clear.log") : "disabled"}`);
  log.info(`LLM:      ${info.llmConfigured ? `configured (${info.llmModel})` : "not configured (fallback mode)"}`);
  log.info(`Web Dir:  ${info.webDir}`);
  log.info("=".repeat(40));
}

// ===== 分析结果日志 =====

export interface AnalyzeResultLog {
  totalItems: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  processingTimeMs: number;
}

/**
 * 记录风险分析完成日志
 */
export function logAnalyzeResult(result: AnalyzeResultLog): void {
  getLogger().info(
    {
      event: "analyze_complete",
      totalItems: result.totalItems,
      highCount: result.highCount,
      mediumCount: result.mediumCount,
      lowCount: result.lowCount,
      processingTimeMs: result.processingTimeMs,
    },
    `分析完成: ${result.totalItems} 条风险条目, ` +
    `高危 ${result.highCount} 条, ` +
    `中危 ${result.mediumCount} 条, ` +
    `低危 ${result.lowCount} 条, ` +
    `耗时 ${result.processingTimeMs}ms`,
  );
}

// ===== 摘要结果日志 =====

export interface SummarizeResultLog {
  totalItems: number;
  summarizedCount: number;
  mode: string;
  emptySummaries: number;
  veryShortSummaries: number;
}

/**
 * 记录摘要生成完成日志
 */
export function logSummarizeResult(result: SummarizeResultLog): void {
  getLogger().info(
    {
      event: "summarize_complete",
      totalItems: result.totalItems,
      summarizedCount: result.summarizedCount,
      mode: result.mode,
      emptySummaries: result.emptySummaries,
      veryShortSummaries: result.veryShortSummaries,
    },
    `摘要完成: ${result.summarizedCount} 条摘要, ` +
    `模式: ${result.mode}, ` +
    `空摘要: ${result.emptySummaries} 条` +
    (result.veryShortSummaries > 0 ? `, 简短摘要: ${result.veryShortSummaries} 条` : ""),
  );
}

// ===== 导出 =====

export default getLogger;
