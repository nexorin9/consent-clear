/**
 * 渲染模块 Facade
 *
 * 组装卡片渲染 + PDF 导出的完整链路。
 * 统一暴露 render() 接口，返回包含 HTML 和可选 PDF Buffer 的 RenderResult。
 */

import { renderCard, type RenderCardOptions } from "./card.js";
import {
  renderHtmlToPdf,
  generatePdfFilename,
  type PdfExportOptions,
} from "./pdf.js";
import type {
  RiskItem,
  SummarizedResult,
  RenderResult,
} from "../types/index.js";

// ===== Facade Types =====

export interface RenderOptions {
  /** 卡片渲染配置（与 renderCard 的 options 相同） */
  card?: RenderCardOptions;
  /** PDF 导出选项（若提供则同时生成 PDF Buffer） */
  pdf?: PdfExportOptions;
  /** 是否生成 PDF（默认 false，设为 true 时使用默认 PDF 设置） */
  generatePdf?: boolean;
  /** 是否仅返回 PDF 不返回 HTML（默认 false） */
  pdfOnly?: boolean;
}

export interface RenderFacadeResult extends RenderResult {
  /** PDF 文件名（若生成） */
  pdfFilename?: string;
  /** 渲染耗时（ms） */
  renderingTimeMs: number;
}

// ===== Facade =====

/**
 * 渲染模块主入口：组装卡片渲染 → PDF 导出的完整链路
 *
 * 1. 调用 renderCard 生成 HTML 卡片
 * 2. 若启用了 PDF 导出，调用 renderHtmlToPdf 生成 PDF Buffer
 * 3. 返回完整的 RenderFacadeResult
 *
 * @param items    风险条目列表
 * @param summary  LLM/降级摘要结果
 * @param title    卡片标题
 * @param options  渲染选项
 * @returns        RenderFacadeResult
 */
export async function render(
  items: RiskItem[],
  summary: SummarizedResult,
  title: string,
  options?: RenderOptions,
): Promise<RenderFacadeResult> {
  const startTime = Date.now();

  // ---------- 1. 生成 HTML 卡片 ----------
  const cardResult = renderCard(items, summary, title, options?.card);

  let pdfBuffer: Buffer | undefined;
  let pdfFilename: string | undefined;

  // ---------- 2. 可选 PDF 导出 ----------
  const shouldGeneratePdf = options?.generatePdf || !!options?.pdf;

  if (shouldGeneratePdf) {
    pdfFilename = generatePdfFilename(title);
    pdfBuffer = await renderHtmlToPdf(cardResult.html, options?.pdf);
  }

  const renderingTimeMs = Date.now() - startTime;

  // ---------- 3. 返回 ----------
  if (options?.pdfOnly && pdfBuffer) {
    return {
      html: "",
      pdfBuffer,
      pdfFilename,
      title,
      renderingTimeMs,
    };
  }

  return {
    html: cardResult.html,
    pdfBuffer,
    pdfFilename,
    title,
    renderingTimeMs,
  };
}

/**
 * 仅生成 PDF（快捷方法）
 *
 * @param items    风险条目列表
 * @param summary  LLM/降级摘要结果
 * @param title    卡片标题
 * @param options  卡片和 PDF 选项
 * @returns        PDF Buffer
 */
export async function renderToPdf(
  items: RiskItem[],
  summary: SummarizedResult,
  title: string,
  options?: RenderOptions,
): Promise<Buffer> {
  const result = await render(items, summary, title, {
    ...options,
    generatePdf: true,
    pdfOnly: true,
  });
  return result.pdfBuffer!;
}

/**
 * 同步快捷方法：仅返回 HTML（不生成 PDF）
 *
 * @param items    风险条目列表
 * @param summary  LLM/降级摘要结果
 * @param title    卡片标题
 * @param options  卡片选项
 * @returns        HTML 字符串
 */
export function renderToHtml(
  items: RiskItem[],
  summary: SummarizedResult,
  title: string,
  options?: RenderCardOptions,
): string {
  return renderCard(items, summary, title, options).html;
}

// ===== Re-exports =====

export type { RenderCardOptions } from "./card.js";
export type { PdfExportOptions, PdfMargin } from "./pdf.js";
export {
  renderCard,
  clearTemplateCache,
} from "./card.js";
export {
  renderHtmlToPdf,
  renderHtmlToPdfFile,
  generatePdfFilename,
  checkPuppeteerAvailable,
} from "./pdf.js";
