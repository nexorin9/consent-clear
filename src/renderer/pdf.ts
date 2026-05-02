/**
 * PDF 导出模块
 *
 * 使用 Puppeteer 将 HTML 卡片渲染为 A4 PDF。
 * 支持自定义边距、页眉页脚、缩放等配置。
 */

import puppeteer from "puppeteer";
import type { LaunchOptions } from "puppeteer";

// ===== Types =====

export interface PdfExportOptions {
  /** A4 纸张边距（mm），默认 { top: 15, bottom: 15, left: 10, right: 10 } */
  margin?: PdfMargin;
  /** 是否显示页眉页脚（默认 false） */
  displayHeaderFooter?: boolean;
  /** 是否打印背景颜色和图片（默认 true） */
  printBackground?: boolean;
  /** 页面缩放比例（默认 1） */
  scale?: number;
  /** 自定义页眉模板（HTML，仅当 displayHeaderFooter=true 时生效） */
  headerTemplate?: string;
  /** 自定义页脚模板（HTML，仅当 displayHeaderFooter=true 时生效） */
  footerTemplate?: string;
  /** Puppeteer launch 选项覆盖（如 executablePath） */
  launchOptions?: LaunchOptions;
}

export interface PdfMargin {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// ===== Defaults =====

const DEFAULT_MARGIN: PdfMargin = {
  top: 15,
  bottom: 15,
  left: 10,
  right: 10,
};

// ===== Core =====

/**
 * 将 HTML 字符串渲染为 A4 PDF Buffer
 *
 * @param html    自包含 HTML 字符串（含内联 CSS）
 * @param options PDF 导出选项
 * @returns       PDF 文件的 Buffer
 */
export async function renderHtmlToPdf(
  html: string,
  options?: PdfExportOptions,
): Promise<Buffer> {
  const margin = options?.margin ?? DEFAULT_MARGIN;
  const puppeteerOptions: LaunchOptions = {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
    ...options?.launchOptions,
  };

  const browser = await puppeteer.launch(puppeteerOptions);

  try {
    const page = await browser.newPage();

    // 设置内容并等待网络和字体加载完成
    await page.setContent(html, {
      waitUntil: ["load", "networkidle0"],
    });

    const pdfBuffer = await page.pdf({
      format: "A4",
      margin: {
        top: `${margin.top}mm`,
        bottom: `${margin.bottom}mm`,
        left: `${margin.left}mm`,
        right: `${margin.right}mm`,
      },
      displayHeaderFooter: options?.displayHeaderFooter ?? false,
      headerTemplate: options?.headerTemplate,
      footerTemplate: options?.footerTemplate,
      printBackground: options?.printBackground ?? true,
      scale: options?.scale ?? 1,
      preferCSSPageSize: true,
    });

    return Buffer.from(pdfBuffer);
  } finally {
    await browser.close();
  }
}

/**
 * 将 HTML 字符串渲染为 PDF 并写入文件
 *
 * @param html     自包含 HTML 字符串
 * @param filePath 输出文件路径
 * @param options  PDF 导出选项
 * @returns        写入的文件路径
 */
export async function renderHtmlToPdfFile(
  html: string,
  filePath: string,
  options?: PdfExportOptions,
): Promise<string> {
  const pdfBuffer = await renderHtmlToPdf(html, options);
  const fs = await import("node:fs");
  fs.writeFileSync(filePath, pdfBuffer);
  return filePath;
}

// ===== Filename Helpers =====

/**
 * 根据同意书标题和当前日期生成 PDF 文件名
 *
 * 规则：标题（去特殊字符）_YYYY-MM-DD.pdf
 *
 * @param title 同意书标题
 * @returns     文件名（如 "普通外科手术知情同意书_2026-05-02.pdf"）
 */
export function generatePdfFilename(title: string): string {
  const sanitized = title
    .replace(/[\/\\?%*:|"<>]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 80);

  const date = new Date().toISOString().slice(0, 10);
  return sanitized ? `${sanitized}_${date}.pdf` : `同意书_${date}.pdf`;
}

// ===== Sanity Check =====

/**
 * 快速检测 Puppeteer 是否能正常启动
 *
 * 可用于启动时检查运行环境是否支持 PDF 导出。
 *
 * @returns 是否可用
 */
export async function checkPuppeteerAvailable(): Promise<boolean> {
  try {
    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}
