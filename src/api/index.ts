/**
 * ConsentClear API Server
 *
 * Express 服务器入口。配置中间件、静态文件服务、路由挂载。
 *
 * 环境变量：
 *   PORT            — 服务端口（默认 3000）
 *   MAX_FILE_SIZE_MB — 上传文件大小上限（默认 50）
 *   LLM_API_KEY     — LLM API 密钥（用于健康检查报告 LLM 可用性）
 *   LLM_MODEL       — LLM 模型名称（默认 gpt-4o-mini）
 *   LLM_BASE_URL    — LLM API 地址（默认 https://api.openai.com/v1）
 *   LOG_LEVEL       — 日志级别（默认 info）
 *   LOG_DIR         — 日志文件目录（默认 logs/，设置后将自动启用文件日志）
 *   LOG_FILE        — 设为 true 启用文件日志（默认 false）
 */

import express from "express";
import type { Request, Response, NextFunction } from "express";
import path from "node:path";
import { errorHandler, notFoundHandler } from "./middleware.js";
import { requestLogger, logServerStartup } from "../logger.js";

// ===== 环境变量读取 =====

const PORT = parseInt(process.env.PORT || "3000", 10);
const MAX_FILE_SIZE_MB = parseInt(process.env.MAX_FILE_SIZE_MB || "50", 10);

// ===== 创建应用 =====

const app = express();

// ===== 基础中间件 =====

// JSON body parser（含大小限制）
app.use(express.json({ limit: `${MAX_FILE_SIZE_MB}mb` }));
app.use(express.urlencoded({ extended: true, limit: `${MAX_FILE_SIZE_MB}mb` }));

// CORS — 允许跨域访问（开发环境 + Web 前端）
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "86400");

  if (_req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// ===== 请求日志中间件 =====

app.use(requestLogger);

// ===== 静态文件服务 =====

// web/ 目录为前端静态资源
const webDir = path.resolve(__dirname, "../../web");
app.use(express.static(webDir));

// ===== 路由：健康检查 =====

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    version: "1.0.0",
    uptime: process.uptime(),
    llmAvailable: !!process.env.LLM_API_KEY,
    llmModel: process.env.LLM_MODEL || "gpt-4o-mini",
    maxFileSizeMB: MAX_FILE_SIZE_MB,
  });
});

// ===== 路由挂载 =====

import { apiRouter } from "./routes.js";
app.use("/api", apiRouter);

// ===== 404 + 错误处理 =====

app.use(notFoundHandler);
app.use(errorHandler);

// ===== 启动服务 =====

if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    logServerStartup({
      port: PORT,
      logLevel: process.env.LOG_LEVEL || "info",
      llmConfigured: !!process.env.LLM_API_KEY,
      llmModel: process.env.LLM_MODEL || "gpt-4o-mini",
      webDir,
    });
  });
}

export default app;
