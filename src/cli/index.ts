#!/usr/bin/env node

/**
 * ConsentClear 命令行界面
 *
 * 提供三种子命令：
 *   consent-clear parse <file>   — 解析知情同意书，列出风险条目
 *   consent-clear render <file>  — 生成 HTML 风险条对照卡
 *   consent-clear export <file>  — 导出 PDF 风险条对照卡
 *
 * 全局选项：
 *   --output, -o  指定输出路径
 *   --llm         启用 LLM API 辅助摘要（需配置 LLM_API_KEY 环境变量）
 */

import { Command } from "commander";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.js";
import { parseDocument } from "../parser/index.js";
import { processConsentForm } from "../engine/index.js";
import { summarizeFromConfig } from "../llm/index.js";
import { render, renderToHtml } from "../renderer/index.js";
import type { AppConfig, RiskItem, ProcessResult, SummarizedResult } from "../types/index.js";
import { RiskCategory, RiskSeverity, LLMMode } from "../types/index.js";

// ===== Types =====

interface CliOptions {
  output?: string;
  llm?: boolean;
}

// ===== Color helpers for console output =====

const colors = {
  reset: "\x1b[0m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
};

/** 严重程度对应的控制台颜色 */
function severityColor(severity: RiskSeverity): string {
  switch (severity) {
    case RiskSeverity.HIGH: return colors.red;
    case RiskSeverity.MEDIUM: return colors.yellow;
    case RiskSeverity.LOW: return colors.green;
  }
}

/** 风险类别中文标签 */
function categoryLabel(cat: RiskCategory): string {
  const labels: Record<RiskCategory, string> = {
    [RiskCategory.SURGERY_RISK]: "手术风险",
    [RiskCategory.ANESTHESIA]: "麻醉风险",
    [RiskCategory.COMPLICATION]: "并发症",
    [RiskCategory.SEQUELAE]: "后遗症",
    [RiskCategory.ALTERNATIVE]: "替代方案",
    [RiskCategory.INTRAOPERATIVE]: "术中风险",
    [RiskCategory.POSTOPERATIVE]: "术后风险",
    [RiskCategory.SPECIAL]: "特殊风险",
    [RiskCategory.FORCE_MAJEURE]: "不可抗力",
    [RiskCategory.OTHER]: "未分类",
  };
  return labels[cat] ?? cat;
}

/** 严重程度中文标签 */
function severityLabel(severity: RiskSeverity): string {
  switch (severity) {
    case RiskSeverity.HIGH: return "高危";
    case RiskSeverity.MEDIUM: return "中危";
    case RiskSeverity.LOW: return "低危";
  }
}

// ===== Pipeline helpers =====

/**
 * 读取文件并加载配置
 */
function resolveInputFile(filePath: string): { buffer: Buffer; fileName: string } {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    console.error(`错误: 文件不存在: ${resolved}`);
    process.exit(1);
  }
  const stat = fs.statSync(resolved);
  if (stat.size === 0) {
    console.error("错误: 文件为空");
    process.exit(1);
  }
  return {
    buffer: fs.readFileSync(resolved),
    fileName: path.basename(resolved),
  };
}

/**
 * 执行完整处理管线：解析 → 分析 → 摘要
 */
async function runPipeline(
  buffer: Buffer,
  fileName: string,
  config: AppConfig,
  enableLlm: boolean,
): Promise<{
  title: string;
  result: ProcessResult;
  summary: SummarizedResult;
}> {
  // 1. 解析文档
  const parseResult = await parseDocument(buffer, { fileName });
  const title = parseResult.form.title || path.basename(fileName, path.extname(fileName));
  console.log(`${colors.dim}📄 文档: ${title}${colors.reset}`);

  // 2. 风险分析
  const result = processConsentForm(parseResult.form);
  const itemCount = result.items.length;

  if (itemCount === 0) {
    console.log(`${colors.yellow}⚠ 未从文档中识别出风险条目${colors.reset}`);
  }

  // 3. LLM 摘要（如需）
  let summary: SummarizedResult;
  if (enableLlm && config.llm.apiKey) {
    console.log(`${colors.dim}🤖 AI 摘要中…${colors.reset}`);
    summary = await summarizeFromConfig(result.items, config, {
      docTitle: title,
      includeFallbackNote: false,
    });
  } else {
    summary = await summarizeFromConfig(result.items, config, {
      docTitle: title,
      includeFallbackNote: true,
    });
  }

  return { title, result, summary };
}

/**
 * 在控制台打印风险条目列表
 */
function printRiskItems(items: RiskItem[]): void {
  if (items.length === 0) return;

  console.log(`\n${colors.bold}风险条目清单 (共 ${items.length} 项):${colors.reset}`);

  // 表头
  console.log(
    `  ${colors.dim}${"#".padEnd(3)} ${"类别".padEnd(12)} ${"严重程度".padEnd(8)} ${"风险描述"}${colors.reset}`,
  );
  console.log(`  ${colors.dim}${"-".repeat(60)}${colors.reset}`);

  // 每行
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const num = `${i + 1}`.padEnd(3);
    const cat = categoryLabel(item.category).padEnd(12);
    const sevColor = severityColor(item.severity);
    const sev = `${severityLabel(item.severity)}`.padEnd(8);
    const text = truncateText(item.summary || item.originalText, 50);
    console.log(`  ${num} ${cat} ${sevColor}${sev}${colors.reset} ${text}`);
  }
}

/**
 * 在控制台打印分类统计
 */
function printStatistics(result: ProcessResult): void {
  const stats = result.statistics;
  console.log(`\n${colors.bold}📊 风险统计:${colors.reset}`);
  console.log(`  总条目: ${colors.bold}${stats.total}${colors.reset}`);

  const severityOrder = [RiskSeverity.HIGH, RiskSeverity.MEDIUM, RiskSeverity.LOW];
  for (const sev of severityOrder) {
    const count = stats.bySeverity[sev] ?? 0;
    if (count > 0) {
      const c = severityColor(sev);
      console.log(`  ${c}●${colors.reset} ${severityLabel(sev)}: ${count} 项`);
    }
  }
}

/** 截断文本到指定长度 */
function truncateText(text: string, maxLen: number): string {
  if (!text) return "";
  // 去除换行
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen) + "…";
}

/** 根据输出选项决定输出路径 */
function resolveOutputPath(
  cliOutput: string | undefined,
  fileName: string,
  extension: string,
): string {
  if (cliOutput) return path.resolve(cliOutput);
  const base = path.basename(fileName, path.extname(fileName));
  return path.resolve(`${base}${extension}`);
}

// ===== Commander Setup =====

const program = new Command();

program
  .name("consent-clear")
  .description("知情同意「一眼懂」风险条生成器")
  .version("1.0.0");

// ----- parse 子命令 -----
program
  .command("parse")
  .description("解析知情同意书，提取并展示风险条目清单")
  .argument("<file>", "知情同意书文件路径（PDF/DOCX/TXT）")
  .option("-o, --output <path>", "输出 JSON 文件路径")
  .option("--llm", "启用 LLM 辅助摘要（需配置 LLM_API_KEY）")
  .action(async (file: string, options: CliOptions) => {
    const config = loadConfig();
    const { buffer, fileName } = resolveInputFile(file);

    try {
      const { title, result, summary } = await runPipeline(buffer, fileName, config, !!options.llm);
      printStatistics(result);
      printRiskItems(result.items);

      // 摘要展示
      if (summary.threeSentenceSummary) {
        const modeTag = summary.mode === LLMMode.ENABLED ? "AI 辅助" : "规则模板";
        console.log(`\n${colors.bold}📝 三句话摘要 [${modeTag}]:${colors.reset}`);
        console.log(`  ${summary.threeSentenceSummary}`);
      }

      // JSON 输出
      if (options.output) {
        const outputPath = resolveOutputPath(options.output, fileName, ".json");
        const output = {
          title,
          statistics: result.statistics,
          items: result.items.map((item) => ({
            category: categoryLabel(item.category),
            severity: severityLabel(item.severity),
            originalText: item.originalText,
            summary: item.summary,
          })),
          summary,
        };
        fs.mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true });
        fs.writeFileSync(outputPath, JSON.stringify(output, null, 2), "utf-8");
        console.log(`\n${colors.green}✓${colors.reset} JSON 已保存: ${outputPath}`);
      }

      console.log(`\n${colors.green}✓${colors.reset} 分析完成，耗时 ${result.processingTimeMs}ms`);
    } catch (err) {
      console.error(`${colors.red}✗ 解析失败:${colors.reset} ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ----- render 子命令 -----
program
  .command("render")
  .description("生成 HTML 风险条对照卡")
  .argument("<file>", "知情同意书文件路径（PDF/DOCX/TXT）")
  .option("-o, --output <path>", "输出 HTML 文件路径")
  .option("--llm", "启用 LLM 辅助摘要（需配置 LLM_API_KEY）")
  .action(async (file: string, options: CliOptions) => {
    const config = loadConfig();
    const { buffer, fileName } = resolveInputFile(file);

    try {
      const { title, result, summary } = await runPipeline(buffer, fileName, config, !!options.llm);
      printStatistics(result);

      // 渲染 HTML
      const html = renderToHtml(result.items, summary, title, {
        config: {
          showOriginal: true,
          showSummary: true,
          includeSignature: true,
        },
      });

      const outputPath = resolveOutputPath(options.output, fileName, ".html");
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, html, "utf-8");

      console.log(`\n${colors.green}✓${colors.reset} HTML 卡片已生成: ${outputPath}`);
      console.log(`  ${colors.dim}使用浏览器打开即可查看和打印${colors.reset}`);
    } catch (err) {
      console.error(`${colors.red}✗ 渲染失败:${colors.reset} ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ----- export 子命令 -----
program
  .command("export")
  .description("导出 PDF 风险条对照卡")
  .argument("<file>", "知情同意书文件路径（PDF/DOCX/TXT）")
  .option("-o, --output <path>", "输出 PDF 文件路径")
  .option("--llm", "启用 LLM 辅助摘要（需配置 LLM_API_KEY）")
  .action(async (file: string, options: CliOptions) => {
    const config = loadConfig();
    const { buffer, fileName } = resolveInputFile(file);

    try {
      const { title, result, summary } = await runPipeline(buffer, fileName, config, !!options.llm);
      printStatistics(result);

      // 渲染并导出 PDF
      const outputPath = resolveOutputPath(options.output, fileName, ".pdf");
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });

      const rendered = await render(result.items, summary, title, {
        generatePdf: true,
        pdf: {
          printBackground: true,
          margin: { top: 15, bottom: 15, left: 10, right: 10 },
        },
      });

      if (rendered.pdfBuffer) {
        fs.writeFileSync(outputPath, rendered.pdfBuffer);
        console.log(`\n${colors.green}✓${colors.reset} PDF 已导出: ${outputPath}`);
      } else {
        console.error(`${colors.red}✗ PDF 生成失败: Puppeteer 不可用${colors.reset}`);
        console.log(`  改用 ${colors.cyan}consent-clear render${colors.reset} 先生成 HTML，再通过浏览器打印为 PDF`);
        process.exit(1);
      }
    } catch (err) {
      console.error(`${colors.red}✗ 导出失败:${colors.reset} ${(err as Error).message}`);
      process.exit(1);
    }
  });

// ===== 主入口 =====

// 当直接运行时（非测试环境），解析命令行参数
// 使用 replaceAll 兼容 Windows 反斜杠路径
const entryPath = (process.argv[1] ?? "").replace(/\\/g, "/");
if (entryPath.endsWith("cli/index.ts") || entryPath.endsWith("cli/index.js")) {
  program.parseAsync(process.argv).catch((err) => {
    console.error(`${colors.red}致命错误:${colors.reset} ${(err as Error).message}`);
    process.exit(1);
  });
}

export { program };
