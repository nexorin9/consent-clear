/**
 * API 路由 —— 文件上传、解析、分析、摘要、渲染
 *
 * 路由清单：
 *   POST /api/parse     — 上传知情同意书并解析结构化文本（Task 20）
 *   POST /api/analyze   — 风险拆分与分类（Task 21）
 *   POST /api/summarize — AI 摘要生成（Task 22）
 *   POST /api/render    — 卡片渲染（Task 23）
 *   GET /api/export/:id/pdf — PDF 导出（Task 23）
 */

import { Router } from "express";
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

import { parseDocument } from "../parser/index.js";
import { process as analyzeText, processConsentForm } from "../engine/index.js";
import { summarize } from "../llm/index.js";
import { LLMClient } from "../llm/client.js";
import { renderCard } from "../renderer/card.js";
import {
  renderHtmlToPdf,
  generatePdfFilename,
  checkPuppeteerAvailable,
} from "../renderer/pdf.js";
import { LLMMode } from "../types/index.js";
import type { ParseResult, RiskItem, SummarizedResult } from "../types/index.js";
import type { CardConfig } from "../types/index.js";

import { asyncHandler, AppError, validate, analyzeSchema, summarizeSchema, renderSchema } from "./middleware.js";
import { logAnalyzeResult, logSummarizeResult } from "../logger.js";

// ===== 常量 =====

const MAX_FILE_SIZE_BYTES = (parseInt(process.env.MAX_FILE_SIZE_MB || "50", 10))
  * 1024 * 1024;

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".doc", ".txt", ".text"];

// ===== Session 存储 =====

interface SessionEntry {
  parseResult: ParseResult;
  createdAt: number;
}

const sessions = new Map<string, SessionEntry>();

/** 创建 Session ID */
function createSessionId(): string {
  return crypto.randomUUID();
}

/** Session 过期时间（30 分钟） */
const SESSION_TTL_MS = 30 * 60 * 1000;

/** 清理过期 Session */
function cleanExpiredSessions(): void {
  const now = Date.now();
  for (const [id, entry] of sessions) {
    if (now - entry.createdAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
}

// 每 5 分钟清理一次过期 session
setInterval(cleanExpiredSessions, 5 * 60 * 1000);

// ===== Multer 配置 =====

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      cb(new Error(`不支持的文件格式: ${ext}，仅支持 PDF/DOCX/TXT`));
      return;
    }
    cb(null, true);
  },
});

// ===== Router =====

const router = Router();

// ===== POST /api/parse =====

/**
 * POST /api/parse — 上传知情同意书文件，解析为结构化文本
 *
 * 请求：multipart/form-data，字段名 file
 * 响应：
 *   success: true
 *   data: { form, parsingTimeMs, fileType, sessionId }
 */
router.post(
  "/parse",
  (req: Request, res: Response, next: NextFunction) => {
    upload.single("file")(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === "LIMIT_FILE_SIZE") {
            next(new AppError(413, "FILE_TOO_LARGE", `文件大小超过限制（最大 ${process.env.MAX_FILE_SIZE_MB || "50"} MB）`));
            return;
          }
          next(new AppError(400, "UPLOAD_ERROR", err.message));
          return;
        }
        // fileFilter 错误
        next(new AppError(400, "INVALID_FILE_TYPE", err.message));
        return;
      }
      next();
    });
  },
  asyncHandler(async (req: Request, res: Response) => {
    // 1. 校验文件存在
    const file = req.file;
    if (!file) {
      throw new AppError(400, "NO_FILE", "请上传知情同意书文件（PDF/DOCX/TXT）");
    }

    // 2. 校验文件非空
    if (file.buffer.length === 0) {
      throw new AppError(400, "EMPTY_FILE", "上传的文件内容为空");
    }

    // 3. 解析文档
    const parseResult = await parseDocument(file.buffer, {
      fileName: file.originalname,
      mimeType: file.mimetype,
    });

    // 4. 创建 session 存储解析结果
    const sessionId = createSessionId();
    sessions.set(sessionId, {
      parseResult,
      createdAt: Date.now(),
    });

    // 5. 返回结果
    res.json({
      success: true,
      data: {
        form: parseResult.form,
        parsingTimeMs: parseResult.parsingTimeMs,
        fileType: parseResult.fileType,
        sessionId,
      },
    });
  }),
);

// ===== POST /api/analyze =====

/**
 * POST /api/analyze — 对文本进行风险拆分、分类和严重程度标记
 *
 * 请求：JSON body { text?: string, sessionId?: string }
 *   text      — 直接传入文本内容（与 sessionId 二选一）
 *   sessionId — 上一步 /api/parse 返回的会话 ID（与 text 二选一）
 *
 * 响应：
 *   success: true
 *   data: { items, statistics, processingTimeMs }
 */
router.post("/analyze", validate(analyzeSchema), asyncHandler(async (req: Request, res: Response) => {
    const { text, sessionId } = req.body as {
      text?: string;
      sessionId?: string;
    };

    // 执行分析
    let result;

    if (typeof text === "string") {
      result = analyzeText(text);
    } else if (sessionId) {
      const sessionEntry = sessions.get(sessionId);
      if (!sessionEntry) {
        throw new AppError(404, "SESSION_NOT_FOUND", "会话不存在或已过期（有效期为 30 分钟）");
      }
      result = processConsentForm(sessionEntry.parseResult.form);
    } else {
      throw new AppError(400, "MISSING_INPUT", "请提供 text 或 sessionId");
    }

    // 记录分析日志
    logAnalyzeResult({
      totalItems: result.items.length,
      highCount: result.statistics.bySeverity.HIGH,
      mediumCount: result.statistics.bySeverity.MEDIUM,
      lowCount: result.statistics.bySeverity.LOW,
      processingTimeMs: result.processingTimeMs,
    });

    // 返回结果
    res.json({
      success: true,
      data: {
        items: result.items,
        statistics: result.statistics,
        processingTimeMs: result.processingTimeMs,
      },
    });
  }),
);

// ===== POST /api/summarize =====

/**
 * POST /api/summarize — 对风险条目生成通俗摘要（LLM 或规则降级）
 *
 * 请求：JSON body { items: RiskItem[], docTitle?: string }
 *   items    — 风险条目列表（来自 /api/analyze 的输出）
 *   docTitle — 可选，文档标题（用于三句话摘要的上下文）
 *
 * 响应：
 *   success: true
 *   data: { itemSummaries, threeSentenceSummary, mode, tokenUsage, qualityCheck }
 */
router.post("/summarize", validate(summarizeSchema), asyncHandler(async (req: Request, res: Response) => {
    const { items, docTitle } = req.body as {
      items: RiskItem[];
      docTitle?: string;
    };

    // 创建 LLM 客户端（从环境变量读取配置，无 key 自动降级）
    const llmApiKey = process.env.LLM_API_KEY;
    const llmClient = llmApiKey
      ? new LLMClient({
          apiKey: llmApiKey,
          baseUrl: process.env.LLM_BASE_URL || "https://api.openai.com/v1",
          model: process.env.LLM_MODEL || "gpt-4o",
          maxTokens: parseInt(process.env.LLM_MAX_TOKENS || "2048", 10),
          temperature: 0.3,
          timeoutMs: parseInt(process.env.LLM_TIMEOUT_MS || "30000", 10),
          retryCount: 2,
        })
      : new LLMClient({ apiKey: undefined });

    // 执行摘要生成
    const result = await summarize(items, llmClient, {
      docTitle: docTitle || "",
      includeFallbackNote: true,
    });

    // 摘要质量自检
    const emptySummaries = result.itemSummaries.filter((s) => !s || s.trim().length === 0).length;
    const veryShortSummaries = result.itemSummaries.filter(
      (s) => s && s.trim().length > 0 && s.trim().length < 10,
    ).length;

    const qualityCheck = {
      totalItems: items.length,
      summarizedCount: result.itemSummaries.length,
      emptySummaries,
      veryShortSummaries,
      mode: result.mode,
      allSummarized: result.itemSummaries.length === items.length,
    };

    // 记录日志
    logSummarizeResult({
      totalItems: items.length,
      summarizedCount: result.itemSummaries.length,
      mode: result.mode,
      emptySummaries,
      veryShortSummaries,
    });

    // 返回结果
    res.json({
      success: true,
      data: {
        itemSummaries: result.itemSummaries,
        threeSentenceSummary: result.threeSentenceSummary,
        mode: result.mode,
        tokenUsage: result.tokenUsage,
        qualityCheck,
      },
    });
  }),
);

// ===== Render Session 存储 =====

interface RenderSessionEntry {
  html: string;
  title: string;
  createdAt: number;
}

const renderSessions = new Map<string, RenderSessionEntry>();

/** Render Session 过期时间（30 分钟） */
const RENDER_SESSION_TTL_MS = 30 * 60 * 1000;

/** 清理过期 Render Session */
function cleanExpiredRenderSessions(): void {
  const now = Date.now();
  for (const [id, entry] of renderSessions) {
    if (now - entry.createdAt > RENDER_SESSION_TTL_MS) {
      renderSessions.delete(id);
    }
  }
}

// 每 5 分钟清理一次过期 render session
setInterval(cleanExpiredRenderSessions, 5 * 60 * 1000);

// ===== POST /api/render =====

/**
 * POST /api/render — 将风险条目渲染为 HTML 卡片
 *
 * 请求：JSON body { items, summary?, config?, title?, generatePdf? }
 *   items       — 风险条目列表（来自 /api/analyze 的输出）
 *   summary     — 可选，摘要结果（来自 /api/summarize 的输出）
 *   config      — 可选，卡片渲染配置
 *   title       — 可选，卡片标题（默认取第一条原文前 30 字）
 *   generatePdf — 可选，是否同时生成 PDF（默认 false）
 *
 * 响应：
 *   success: true
 *   data: { html, title, sessionId, renderingTimeMs, pdfAvailable }
 */
router.post("/render", validate(renderSchema), asyncHandler(async (req: Request, res: Response) => {
    const {
      items,
      summary,
      config,
      title: reqTitle,
      generatePdf,
      patientName,
      department,
      date,
    } = req.body as {
      items: RiskItem[];
      summary?: SummarizedResult;
      config?: Partial<CardConfig>;
      title?: string;
      generatePdf?: boolean;
      patientName?: string;
      department?: string;
      date?: string;
    };

    // 确定标题
    const title = reqTitle || (items[0]?.originalText?.slice(0, 30) || "知情同意风险条对照卡");

    // 构建空摘要（若未提供）
    const emptySummary: SummarizedResult = {
      itemSummaries: items.map((item) => item.summary || item.originalText.slice(0, 60)),
      threeSentenceSummary: "",
      mode: LLMMode.FALLBACK,
    };

    const activeSummary: SummarizedResult = summary || emptySummary;

    // 配置卡片元数据
    const renderOptions = {
      config: config || {},
      metadata: {
        hospitalName: typeof config === "object" && config && "hospitalName" in config
          ? (config as Record<string, unknown>).hospitalName as string
          : "",
        patientName: patientName || "",
        department: department || "",
        date: date || "",
      },
    };

    // 渲染 HTML 卡片
    const cardResult = renderCard(items, activeSummary, title, renderOptions);

    // 可选生成 PDF
    let pdfBuffer: Buffer | undefined;
    if (generatePdf) {
      try {
        const puppeteerOk = await checkPuppeteerAvailable();
        if (puppeteerOk) {
          pdfBuffer = await renderHtmlToPdf(cardResult.html);
        }
      } catch (pdfErr) {
        const logger = (await import("../logger.js")).getLogger();
        logger.warn({ err: pdfErr, event: "pdf_generation" }, "PDF 生成失败（不影响 HTML 返回）");
      }
    }

    // 保存渲染结果到 session
    const sessionId = createSessionId();
    renderSessions.set(sessionId, {
      html: cardResult.html,
      title,
      createdAt: Date.now(),
    });

    // 添加缓存控制
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");

    // 返回结果
    res.json({
      success: true,
      data: {
        html: cardResult.html,
        title,
        sessionId,
        renderingTimeMs: 0,
        pdfAvailable: !!pdfBuffer,
        pdfBase64: pdfBuffer ? pdfBuffer.toString("base64") : undefined,
      },
    });
  }),
);

// ===== GET /api/export/:id/pdf =====

/**
 * GET /api/export/:id/pdf — 根据 session ID 导出 PDF
 *
 * 参数：
 *   :id — /api/render 返回的 sessionId
 *
 * 响应：PDF 文件下载
 */
router.get("/export/:id/pdf", asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;

    // 查找渲染 session
    const sessionEntry = renderSessions.get(id);
    if (!sessionEntry) {
      throw new AppError(404, "SESSION_NOT_FOUND", "渲染会话不存在或已过期（有效期为 30 分钟）");
    }

    // 使用 Puppeteer 将 HTML 转为 PDF
    const puppeteerOk = await checkPuppeteerAvailable();
    if (!puppeteerOk) {
      throw new AppError(503, "PDF_UNAVAILABLE", "PDF 导出功能暂不可用（Puppeteer/Chrome 未就绪）");
    }

    const pdfBuffer = await renderHtmlToPdf(sessionEntry.html);
    const filename = generatePdfFilename(sessionEntry.title);

    // 设置响应头 — PDF 下载
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader("Content-Length", pdfBuffer.length.toString());
    res.setHeader("Cache-Control", "private, max-age=3600");

    // 返回 PDF
    res.send(pdfBuffer);
  }),
);

// ===== 辅助导出 =====

/**
 * 根据 sessionId 获取解析结果
 */
export function getSessionParseResult(sessionId: string): ParseResult | undefined {
  return sessions.get(sessionId)?.parseResult;
}

export { router as apiRouter };
