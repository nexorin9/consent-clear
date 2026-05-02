/**
 * PDF 解析器 —— 从知情同意书 PDF 文件中提取结构化文本
 *
 * 核心功能：
 * 1. 使用 pdf-parse v2 提取页面文本（含页码标记）
 * 2. 根据中文标题模式将文本拆分为章节
 * 3. 错误处理（文件损坏、空内容、密码保护等）
 */
import { PDFParse, VerbosityLevel } from "pdf-parse";
import type { DocumentSection } from "../types/index.js";
import { extractSections, extractTitleFromText } from "./utils.js";

// ===== Public Types =====

/** PDF 文本提取结果 */
export interface PdfParseResult {
  /** 所有页面拼接的完整文本（含页码分隔标记） */
  text: string;
  /** 按页拆分的文本列表 */
  pages: Array<{ num: number; text: string }>;
  /** 文档元信息 */
  metadata?: {
    title?: string;
    author?: string;
    totalPages?: number;
  };
}

/** PDF 解析异常类型 */
export enum PdfErrorCode {
  EMPTY_FILE = "EMPTY_FILE",
  CORRUPTED_FILE = "CORRUPTED_FILE",
  PASSWORD_PROTECTED = "PASSWORD_PROTECTED",
  PARSE_ERROR = "PARSE_ERROR",
}

/** PDF 解析异常 */
export class PdfError extends Error {
  constructor(
    public readonly code: PdfErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PdfError";
  }
}

// ===== Constants =====

/** 页码分隔模板 */
const PAGE_JOINER_TEMPLATE = "\n——— 第 {page_number} 页 / 共 {total_number} 页 ———\n";

// ===== Implementation =====

/**
 * 从 PDF Buffer 中提取文本内容
 *
 * @param buffer  PDF 文件二进制数据
 * @returns       解析结果（含完整文本、页面列表、元信息）
 * @throws PdfError 当文件为空、损坏或无法解析时
 */
export async function parsePdf(buffer: Buffer): Promise<PdfParseResult> {
  // 1. 前置校验
  if (!buffer || buffer.length === 0) {
    throw new PdfError(PdfErrorCode.EMPTY_FILE, "PDF 文件内容为空");
  }

  if (buffer.length < 10) {
    throw new PdfError(
      PdfErrorCode.CORRUPTED_FILE,
      "PDF 文件过短，可能已损坏",
    );
  }

  // 2. 基本魔数校验（PDF 以 "%PDF-" 开头）
  const header = buffer.slice(0, 5).toString("ascii");
  if (header !== "%PDF-") {
    throw new PdfError(
      PdfErrorCode.CORRUPTED_FILE,
      `无效的 PDF 文件头（期望 "%PDF-"，实际 "${header}"）`,
    );
  }

  // 3. 创建解析器
  const parser = new PDFParse({
    data: buffer,
    verbosity: VerbosityLevel.ERRORS,
    // 禁用字体加载（文本提取不需要字体）
    disableFontFace: true,
    // 禁用范围请求（本地文件不需要）
    disableRange: true,
    disableStream: true,
    disableAutoFetch: true,
    // Node.js 下使用系统字体
    useSystemFonts: true,
  });

  try {
    // 4. 提取文本 — 页面之间插入中文页码标记
    const textResult = await parser.getText({
      pageJoiner: PAGE_JOINER_TEMPLATE,
      lineEnforce: true,
      lineThreshold: 4.6,
    });

    // 5. 提取元信息（失败不中断流程）
    let metadata: PdfParseResult["metadata"];
    try {
      const infoResult = await parser.getInfo();
      metadata = {
        title: infoResult.info?.Title || undefined,
        author: infoResult.info?.Author || undefined,
        totalPages: infoResult.total,
      };
    } catch {
      // 元信息提取可选，不影响主流程
    }

    return {
      text: textResult.text,
      pages: textResult.pages.map((p) => ({
        num: p.num,
        text: p.text,
      })),
      metadata,
    };
  } catch (err) {
    // 将 pdf.js 的错误映射为业务异常
    const message = err instanceof Error ? err.message : String(err);

    if (
      message.includes("password") ||
      message.includes("Password") ||
      message.includes("encrypted")
    ) {
      throw new PdfError(
        PdfErrorCode.PASSWORD_PROTECTED,
        "PDF 文件受密码保护，无法提取文本",
      );
    }
    if (
      message.includes("corrupt") ||
      message.includes("invalid") ||
      message.includes("Invalid") ||
      message.includes("parse error")
    ) {
      throw new PdfError(
        PdfErrorCode.CORRUPTED_FILE,
        `PDF 文件损坏或格式异常: ${message}`,
      );
    }

    throw new PdfError(
      PdfErrorCode.PARSE_ERROR,
      `PDF 解析失败: ${message}`,
    );
  } finally {
    // 6. 始终释放资源
    await parser.destroy().catch(() => {
      /* 忽略析构异常 */
    });
  }
}

/**
 * 从 PDF 中提取并结构化知情同意书内容
 *
 * 在 parsePdf 的基础上增加：
 *   - 按中文标题自动拆分章节
 *   - 返回符合 ConsentForm 结构的数据
 *
 * @param buffer            PDF 文件二进制数据
 * @param originalFileName  原始文件名（可选）
 * @returns                 结构化内容、章节列表、文档元信息
 */
export async function parsePdfToConsentForm(
  buffer: Buffer,
  originalFileName?: string,
): Promise<{
  content: string;
  sections: DocumentSection[];
  metadata: {
    title: string;
    pageCount?: number;
    originalFileName?: string;
    fileType: string;
  };
}> {
  const result = await parsePdf(buffer);

  const title =
    result.metadata?.title ||
    originalFileName?.replace(/\.pdf$/i, "") ||
    "知情同意书";

  // 尝试从文本中提取文档标题（第一行非空白、非页码的内容）
  let effectiveTitle = title;
  if (!result.metadata?.title) {
    const detected = extractTitleFromText(result.text);
    if (detected) effectiveTitle = detected;
  }

  const sections = extractSections(result.text);

  return {
    content: result.text,
    sections,
    metadata: {
      title: effectiveTitle,
      pageCount: result.metadata?.totalPages,
      originalFileName,
      fileType: "PDF",
    },
  };
}
