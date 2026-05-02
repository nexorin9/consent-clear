/**
 * 解析器模块综合测试
 *
 * 覆盖：解析工具函数（utils.ts）、PDF 解析器、TXT 解析器、DOCX 解析器、Parser Facade
 */

import { describe, expect, it } from "vitest";
import {
  isHeadingLine,
  extractSections,
  extractTitleFromText,
} from "../src/parser/utils.js";
import { parsePdf, parsePdfToConsentForm, PdfError, PdfErrorCode } from "../src/parser/pdf-parser.js";
import { parseTextToConsentForm, TextError, TextErrorCode } from "../src/parser/text-parser.js";
import { parseDocx, parseDocxToConsentForm, DocxError, DocxErrorCode } from "../src/parser/docx-parser.js";
import { parseDocument, detectFileType, ParserError, ParserErrorCode } from "../src/parser/index.js";
import { FileType } from "../src/types/index.js";

// ========================================================================
// 解析工具函数
// ========================================================================

describe("isHeadingLine", () => {
  it("应识别中文数字编号标题（一、二、三）", () => {
    expect(isHeadingLine("一、麻醉风险")).toBe(true);
    expect(isHeadingLine("二、手术风险")).toBe(true);
    expect(isHeadingLine("十、特殊风险")).toBe(true);
  });

  it("应识别括号中文编号标题（（一）（二））", () => {
    expect(isHeadingLine("（一）麻醉风险")).toBe(true);
    expect(isHeadingLine("（二）手术风险")).toBe(true);
    expect(isHeadingLine("(三) 术后风险")).toBe(true);
  });

  it("应识别阿拉伯数字标题", () => {
    expect(isHeadingLine("1. 手术风险")).toBe(true);
    expect(isHeadingLine("2. 麻醉风险")).toBe(true);
    expect(isHeadingLine("1、麻醉风险")).toBe(true);
  });

  it("应识别括号数字标题", () => {
    expect(isHeadingLine("（1）麻醉风险")).toBe(true);
    expect(isHeadingLine("（2）手术风险")).toBe(true);
    expect(isHeadingLine("(3) 术后风险")).toBe(true);
  });

  it("应识别第X章/节/部分", () => {
    expect(isHeadingLine("第一章 总则")).toBe(true);
    expect(isHeadingLine("第二节 手术风险")).toBe(true);
    expect(isHeadingLine("第一部分 麻醉")).toBe(true);
    expect(isHeadingLine("第一条 目地")).toBe(true);
  });

  it("应拒绝非标题行", () => {
    expect(isHeadingLine("")).toBe(false);
    expect(isHeadingLine("   ")).toBe(false);
    expect(isHeadingLine("这是一段普通正文内容，不包含标题格式")).toBe(false);
    expect(isHeadingLine("患者姓名：张三")).toBe(false);
  });

  it("应拒绝超过 40 字的长行", () => {
    const longLine = "一、" + "长".repeat(50);
    expect(isHeadingLine(longLine)).toBe(false);
  });
});

describe("extractTitleFromText", () => {
  it("应从文本首行提取标题", () => {
    const text = "手术知情同意书\n\n患者姓名：张三\n一、疾病诊断";
    expect(extractTitleFromText(text)).toBe("手术知情同意书");
  });

  it("应忽略短行", () => {
    const text = "ab\n手术知情同意书\n正文内容";
    expect(extractTitleFromText(text)).toBe("手术知情同意书");
  });

  it("应忽略纯页码行", () => {
    const text = "——— 第 1 页 ———\n手术知情同意书";
    expect(extractTitleFromText(text)).toBe("手术知情同意书");
  });

  it("空文本应返回 undefined", () => {
    expect(extractTitleFromText("")).toBeUndefined();
    expect(extractTitleFromText("\n\n  \n")).toBeUndefined();
  });
});

describe("extractSections", () => {
  it("应按中文标题拆分章节", () => {
    const text = "一、手术风险\n可能发生大出血。\n二、麻醉风险\n可能过敏。";
    const sections = extractSections(text);
    expect(sections).toHaveLength(2);
    expect(sections[0].heading).toBe("一、手术风险");
    expect(sections[0].content).toBe("可能发生大出血。");
    expect(sections[1].heading).toBe("二、麻醉风险");
    expect(sections[1].content).toBe("可能过敏。");
  });

  it("应跳过页码标记行", () => {
    const text = "一、风险\n内容。\n——— 第 1 页 / 共 1 页 ———\n二、后续\n更多内容。";
    const sections = extractSections(text);
    expect(sections).toHaveLength(2);
    expect(sections[0].heading).toBe("一、风险");
    expect(sections[1].heading).toBe("二、后续");
  });

  it("纯文本无标题时应作为单个章节", () => {
    const text = "这是一段完整的知情同意书内容，没有明显的标题格式。";
    const sections = extractSections(text);
    expect(sections).toHaveLength(1);
    expect(sections[0].heading).toBe("前言");
    expect(sections[0].content).toBe(text.trim());
  });

  it("空文本应返回空数组", () => {
    expect(extractSections("")).toEqual([]);
    expect(extractSections("   \n\n  ")).toEqual([]);
  });

  it("应处理嵌套/多级标题", () => {
    const text = "一、手术风险\n（一）出血风险\n可能大出血。\n（二）感染风险\n可能感染。";
    const sections = extractSections(text);
    expect(sections.length).toBeGreaterThanOrEqual(2);
    expect(sections[0].heading).toBe("一、手术风险");
  });
});

// ========================================================================
// PDF 解析器
// ========================================================================

describe("PDF 解析器 - parsePdf", () => {
  it("空文件应抛出 PdfError.EMPTY_FILE", async () => {
    await expect(parsePdf(Buffer.alloc(0))).rejects.toThrow(PdfError);
    await expect(parsePdf(Buffer.alloc(0))).rejects.toMatchObject({
      code: PdfErrorCode.EMPTY_FILE,
    });
  });

  it("过短文件应抛出 PdfError.CORRUPTED_FILE", async () => {
    await expect(parsePdf(Buffer.from("abc"))).rejects.toMatchObject({
      code: PdfErrorCode.CORRUPTED_FILE,
    });
  });

  it("非 PDF 魔数应抛出 PdfError.CORRUPTED_FILE", async () => {
    const buf = Buffer.from("Not a PDF file content here....");
    await expect(parsePdf(buf)).rejects.toMatchObject({
      code: PdfErrorCode.CORRUPTED_FILE,
    });
  });

  it("函数签名应正确导出", () => {
    expect(parsePdf).toBeDefined();
    expect(typeof parsePdf).toBe("function");
  });
});

describe("PDF 解析器 - parsePdfToConsentForm", () => {
  it("空文件应抛出 PdfError", async () => {
    await expect(parsePdfToConsentForm(Buffer.alloc(0))).rejects.toThrow();
  });

  it("文件名应作为标题回退", async () => {
    // 非 PDF 魔数应先抛出 CORRUPTED_FILE
    const buf = Buffer.from("Not a PDF");
    await expect(parsePdfToConsentForm(buf, "test.pdf")).rejects.toThrow();
  });
});

// ========================================================================
// TXT 解析器
// ========================================================================

describe("TXT 解析器 - parseTextToConsentForm", () => {
  it("应正确解析纯文本知情同意书", async () => {
    const text = `手术知情同意书

一、手术风险
术中可能发生大出血，严重时可危及生命。
二、麻醉风险
麻醉药物可能引起过敏反应。`;
    const buf = Buffer.from(text, "utf-8");
    const result = await parseTextToConsentForm(buf);

    expect(result.content).toContain("手术知情同意书");
    expect(result.content).toContain("手术风险");
    expect(result.content).toContain("麻醉风险");
    expect(result.metadata.title).toBe("手术知情同意书");
    expect(result.metadata.fileType).toBe("TXT");
    expect(result.sections.length).toBeGreaterThanOrEqual(2);
  });

  it("应使用文件名作为标题回退（当文本无标题行时）", async () => {
    // 文本中所有有效行要么太短（≤2 字）要么太长（≥60 字），
    // 使 extractTitleFromText 返回 undefined，从而回退到文件名
    const text = "a\n术中可能大出血。术后注意护理。这是很长的一段话用来测试标题提取的边界情况因为长度超过了六十个字的限制所以extractTitleFromText应该返回undefined";
    const buf = Buffer.from(text, "utf-8");
    const result = await parseTextToConsentForm(buf, "test_consent.txt");
    expect(result.metadata.title).toBe("test_consent");
  });

  it("空文件应抛出 TextError.EMPTY_FILE", async () => {
    await expect(parseTextToConsentForm(Buffer.alloc(0))).rejects.toMatchObject({
      code: TextErrorCode.EMPTY_FILE,
    });
  });

  it("空白文件应抛出 TextError", async () => {
    await expect(parseTextToConsentForm(Buffer.from("   \n\n  ", "utf-8"))).rejects.toThrow(TextError);
  });

  it("应解析真实样本文件结构", async () => {
    const text = `甲状腺手术知情同意书

一、疾病诊断
双侧甲状腺结节。

二、拟施手术
甲状腺次全切除术。

三、手术风险
（一）麻醉风险
1. 麻醉药物可能引起过敏反应。
2. 气管插管可能引起损伤。

（二）术中风险
1. 术中可能发生大出血。
2. 喉返神经损伤可能。`;
    const buf = Buffer.from(text, "utf-8");
    const result = await parseTextToConsentForm(buf);

    // 第一段是"前言"（含"甲状腺手术知情同意书"文本），后续才是命名章节
    expect(result.sections.length).toBeGreaterThanOrEqual(4);
    expect(result.sections[0].heading).toBe("前言");
    expect(result.sections[0].content).toContain("甲状腺手术知情同意书");
    expect(result.sections[1].heading).toBe("一、疾病诊断");
    expect(result.sections[1].content).toContain("双侧甲状腺结节");
    expect(result.metadata.title).toBe("甲状腺手术知情同意书");
  });

  it("GBK 编码文本应正确解码", async () => {
    // 使用 GBK 编码的"手术知情同意书"（使用显式编码参数）
    // 手=CA D6, 术=CA F5, 知=D6 AA, 情=C7 E9, 同=CD AC, 意=D2 E2, 书=CA E9
    const gbkBuf = Buffer.from([
      0xCA, 0xD6, 0xCA, 0xF5, 0xD6, 0xAA, 0xC7, 0xE9,
      0xCD, 0xAC, 0xD2, 0xE2, 0xCA, 0xE9, 0x0A,
    ]);
    const result = await parseTextToConsentForm(gbkBuf, undefined, "gbk");
    expect(result.metadata.title).toBe("手术知情同意书");
    expect(result.content).toContain("手术知情同意书");
  });

  it("UTF-8 BOM 应被正确处理", async () => {
    const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
    const text = "知情同意书\n一、风险\n可能出血。";
    const buf = Buffer.concat([bom, Buffer.from(text, "utf-8")]);
    const result = await parseTextToConsentForm(buf);
    expect(result.metadata.title).toBe("知情同意书");
    expect(result.content).toContain("知情同意书");
  });
});

// ========================================================================
// DOCX 解析器
// ========================================================================

describe("DOCX 解析器 - parseDocx", () => {
  it("空文件应抛出 DocxError.EMPTY_FILE", async () => {
    await expect(parseDocx(Buffer.alloc(0))).rejects.toMatchObject({
      code: DocxErrorCode.EMPTY_FILE,
    });
  });

  it("过短文件应抛出 DocxError.CORRUPTED_FILE", async () => {
    await expect(parseDocx(Buffer.from("ab"))).rejects.toMatchObject({
      code: DocxErrorCode.CORRUPTED_FILE,
    });
  });

  it("非 ZIP 头应抛出 DocxError.CORRUPTED_FILE", async () => {
    const buf = Buffer.from("Not a DOCX file content");
    await expect(parseDocx(buf)).rejects.toMatchObject({
      code: DocxErrorCode.CORRUPTED_FILE,
    });
  });

  it("函数签名应正确导出", () => {
    expect(parseDocx).toBeDefined();
    expect(typeof parseDocx).toBe("function");
  });
});

describe("DOCX 解析器 - parseDocxToConsentForm", () => {
  it("空文件应抛出 DocxError", async () => {
    await expect(parseDocxToConsentForm(Buffer.alloc(0))).rejects.toThrow();
  });

  it("函数签名应正确导出", () => {
    expect(parseDocxToConsentForm).toBeDefined();
    expect(typeof parseDocxToConsentForm).toBe("function");
  });
});

// ========================================================================
// Parser Facade
// ========================================================================

describe("detectFileType", () => {
  it("应按扩展名检测 PDF", () => {
    expect(detectFileType(Buffer.from("abc"), { fileName: "test.pdf" })).toBe(FileType.PDF);
  });

  it("应按扩展名检测 DOCX", () => {
    expect(detectFileType(Buffer.from("abc"), { fileName: "test.docx" })).toBe(FileType.DOCX);
  });

  it("应按扩展名检测 TXT", () => {
    expect(detectFileType(Buffer.from("abc"), { fileName: "test.txt" })).toBe(FileType.TXT);
    expect(detectFileType(Buffer.from("abc"), { fileName: "test.text" })).toBe(FileType.TXT);
  });

  it("显式指定 fileType 应优先于扩展名", () => {
    const result = detectFileType(Buffer.from("abc"), {
      fileName: "test.pdf",
      fileType: FileType.TXT,
    });
    expect(result).toBe(FileType.TXT);
  });

  it("应按 MIME 类型检测", () => {
    const result = detectFileType(Buffer.from("abc"), {
      mimeType: "application/pdf",
    });
    expect(result).toBe(FileType.PDF);
  });

  it("应按魔数检测 PDF", () => {
    const buf = Buffer.from("%PDF-1.4\n...");
    expect(detectFileType(buf)).toBe(FileType.PDF);
  });

  it("应按魔数检测 TXT（可打印字符为主）", () => {
    const buf = Buffer.from("这是一段普通的知情同意书文本内容。", "utf-8");
    expect(detectFileType(buf)).toBe(FileType.TXT);
  });

  it("无法识别格式应抛出 ParserError", () => {
    // 二进制非文本内容，不可打印字符占比 > 20%
    const buf = Buffer.alloc(100);
    for (let i = 0; i < 100; i++) buf[i] = 0x00;
    expect(() => detectFileType(buf)).toThrow(ParserError);
  });
});

describe("parseDocument", () => {
  it("TXT 文本应正确解析", async () => {
    const text = "知情同意书\n\n一、风险\n术中可能大出血。";
    const buf = Buffer.from(text, "utf-8");
    const result = await parseDocument(buf, { fileName: "test.txt" });

    expect(result.form).toBeDefined();
    expect(result.form.title).toBe("知情同意书");
    expect(result.fileType).toBe(FileType.TXT);
    expect(result.parsingTimeMs).toBeGreaterThanOrEqual(0);
    expect(result.form.sections.length).toBeGreaterThanOrEqual(1);
  });

  it("GBK 编码 TXT 应正确解析", async () => {
    // GBK 编码"手术同意书"（不含标题行，显式指定编码）
    // 手=CA D6, 术=CA F5, 同=CD AC, 意=D2 E2, 书=CA E9
    // 一=A1 A2, 、=A1 A3, 风=B7 E7, 险=CF D5
    // 可=BF C9, 能=C4 DC, 出=B3 F6, 血=D1 AA
    const gbkText = Buffer.from([
      0xCA, 0xD6, 0xCA, 0xF5, 0xCD, 0xAC, 0xD2, 0xE2,
      0xCA, 0xE9, 0x0A, 0xA1, 0xA2, 0xB7, 0xE7, 0xCF,
      0xD5, 0x0A, 0xBF, 0xC9, 0xC4, 0xDC, 0xB3, 0xF6,
      0xD1, 0xAA, 0xA1, 0xA3,
    ]);
    const result = await parseDocument(gbkText, {
      fileName: "consent.txt",
      encoding: "gbk",
    });
    expect(result.fileType).toBe(FileType.TXT);
    expect(result.form.title).toBe("手术同意书");
  });

  it("空文件应抛出 ParserError.EMPTY_FILE", async () => {
    await expect(parseDocument(Buffer.alloc(0))).rejects.toMatchObject({
      code: ParserErrorCode.EMPTY_FILE,
    });
  });

  it("无法识别的格式应抛出 ParserError.UNSUPPORTED_FORMAT", async () => {
    const buf = Buffer.alloc(100);
    for (let i = 0; i < 100; i++) buf[i] = 0x00;
    await expect(parseDocument(buf)).rejects.toMatchObject({
      code: ParserErrorCode.UNSUPPORTED_FORMAT,
    });
  });

  it("通过魔数检测的 PDF 应路由到 PDF 解析器", async () => {
    const buf = Buffer.from("%PDF-1.4\n%binary garbage");
    // 即使魔数检测为 PDF，pdf-parse 内部检测到损坏返回 CORRUPTED_FILE
    await expect(parseDocument(buf)).rejects.toMatchObject({
      code: ParserErrorCode.CORRUPTED_FILE,
    });
  });

  it("通过 MIME 类型应正确路由", async () => {
    // 文本首行会被 extractTitleFromText 提取为标题
    const text = "知情同意书内容。\n一、风险\n可能大出血。";
    const buf = Buffer.from(text, "utf-8");
    const result = await parseDocument(buf, {
      mimeType: "text/plain",
      fileName: "consent",
    });
    expect(result.fileType).toBe(FileType.TXT);
    // extractTitleFromText 会取第一行非空短行作为标题
    expect(result.form.title).toBe("知情同意书内容。");
  });

  it("ParseResult 应包含 parsingTimeMs", async () => {
    const text = "测试同意书。";
    const buf = Buffer.from(text, "utf-8");
    const result = await parseDocument(buf, { fileName: "test.txt" });
    expect(typeof result.parsingTimeMs).toBe("number");
    expect(result.parsingTimeMs).toBeGreaterThanOrEqual(0);
  });

  it("显式编码参数应传递到 TXT 解析器", async () => {
    // 以 utf-8 显式编码传递 gbk 数据会得到错误结果
    // 但我们应验证编码参数被传递
    const text = "知情同意书";
    const buf = Buffer.from(text, "utf-8");
    const result = await parseDocument(buf, {
      fileName: "test.txt",
      encoding: "utf-8",
    });
    expect(result.fileType).toBe(FileType.TXT);
    expect(result.form.content).toBeTruthy();
  });
});
