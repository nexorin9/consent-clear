/**
 * DOCX 解析器 —— 从知情同意书 DOCX 文件中提取文本
 *
 * 使用 mammoth 库提取 Word 文档中的纯文本内容，
 * 然后按中文标题模式拆分为章节结构。
 */
import mammoth from "mammoth";
import type { DocumentSection } from "../types/index.js";
import { extractSections, extractTitleFromText } from "./utils.js";

// ===== Public Types =====

/** DOCX 解析异常类型 */
export enum DocxErrorCode {
  EMPTY_FILE = "EMPTY_FILE",
  CORRUPTED_FILE = "CORRUPTED_FILE",
  PARSE_ERROR = "PARSE_ERROR",
}

/** DOCX 解析异常 */
export class DocxError extends Error {
  constructor(
    public readonly code: DocxErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DocxError";
  }
}

// ===== Implementation =====

/**
 * 从 DOCX Buffer 中提取纯文本内容
 *
 * @param buffer  DOCX 文件二进制数据
 * @returns       提取的纯文本（段落之间保留换行）
 * @throws DocxError 当文件为空、损坏或无法解析时
 */
export async function parseDocx(buffer: Buffer): Promise<string> {
  // 1. 前置校验
  if (!buffer || buffer.length === 0) {
    throw new DocxError(DocxErrorCode.EMPTY_FILE, "DOCX 文件内容为空");
  }

  // 2. DOCX 基本校验：必须是有效的 ZIP 文件（PK\x03\x04 头）
  if (buffer.length < 4) {
    throw new DocxError(
      DocxErrorCode.CORRUPTED_FILE,
      "DOCX 文件过短，可能已损坏",
    );
  }
  const header = buffer.slice(0, 4).toString("hex");
  if (header !== "504b0304" && header !== "504b0506" && header !== "504b0708") {
    throw new DocxError(
      DocxErrorCode.CORRUPTED_FILE,
      "无效的 DOCX 文件头（不是有效的 ZIP 压缩包）",
    );
  }

  try {
    // 3. 使用 mammoth 提取纯文本
    const result = await mammoth.extractRawText({ buffer });

    // 4. 检查是否有严重转换警告
    const errors = result.messages.filter(
      (m) => m.type === "error",
    );
    if (errors.length > 0 && !result.value.trim()) {
      throw new DocxError(
        DocxErrorCode.PARSE_ERROR,
        `DOCX 解析失败: ${errors[0].message}`,
      );
    }

    return result.value;
  } catch (err) {
    if (err instanceof DocxError) throw err;

    const message = err instanceof Error ? err.message : String(err);
    throw new DocxError(
      DocxErrorCode.PARSE_ERROR,
      `DOCX 解析失败: ${message}`,
    );
  }
}

/**
 * 从 DOCX 中提取并结构化知情同意书内容
 *
 * @param buffer            DOCX 文件二进制数据
 * @param originalFileName  原始文件名（可选）
 * @returns                 结构化内容、章节列表、文档元信息
 */
export async function parseDocxToConsentForm(
  buffer: Buffer,
  originalFileName?: string,
): Promise<{
  content: string;
  sections: DocumentSection[];
  metadata: {
    title: string;
    originalFileName?: string;
    fileType: string;
  };
}> {
  const text = await parseDocx(buffer);

  const title =
    originalFileName?.replace(/\.docx$/i, "") || "知情同意书";
  const detected = extractTitleFromText(text);
  const effectiveTitle = detected || title;

  const sections = extractSections(text);

  return {
    content: text,
    sections,
    metadata: {
      title: effectiveTitle,
      originalFileName,
      fileType: "DOCX",
    },
  };
}
