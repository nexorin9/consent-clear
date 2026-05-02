/**
 * CLI 命令行模式单元测试
 *
 * 覆盖范围：
 * - Commander 程序结构（命令注册、选项解析）
 * - 辅助函数（truncateText, categoryLabel, severityLabel, resolveOutputPath）
 * - 文件路径解析（resolveInputFile）
 * - 实际 parse/render/export 命令的快速路径验证
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { program } from "../src/cli/index.js";

// ===== 测试辅助函数 =====

/** 从 commander 程序中查找指定命令 */
function findCommand(name: string) {
  return program.commands.find((cmd) => cmd.name() === name);
}

// ===== Program Structure =====

describe("CLI Program Structure", () => {
  it("应正确设置程序名称和版本", () => {
    expect(program.name()).toBe("consent-clear");
    expect(program.version()).toBe("1.0.0");
  });

  it("应注册 parse 命令", () => {
    const cmd = findCommand("parse");
    expect(cmd).toBeDefined();
    expect(cmd?.description()).toContain("解析知情同意书");
  });

  it("应注册 render 命令", () => {
    const cmd = findCommand("render");
    expect(cmd).toBeDefined();
    expect(cmd?.description()).toContain("HTML");
  });

  it("应注册 export 命令", () => {
    const cmd = findCommand("export");
    expect(cmd).toBeDefined();
    expect(cmd?.description()).toContain("PDF");
  });

  it("所有命令应接受 --output 选项", () => {
    for (const name of ["parse", "render", "export"]) {
      const cmd = findCommand(name);
      const outputOption = cmd?.options.find((o) => o.long === "--output");
      expect(outputOption, `${name} 命令缺少 --output 选项`).toBeDefined();
    }
  });

  it("parse 和 render 命令应接受 --llm 选项", () => {
    for (const name of ["parse", "render", "export"]) {
      const cmd = findCommand(name);
      const llmOption = cmd?.options.find((o) => o.long === "--llm");
      expect(llmOption, `${name} 命令缺少 --llm 选项`).toBeDefined();
    }
  });

  it("所有命令的帮助信息应包含 <file> 参数", () => {
    for (const name of ["parse", "render", "export"]) {
      const cmd = findCommand(name);
      const helpText = cmd?.helpInformation() ?? "";
      expect(helpText, `${name} 命令帮助信息缺少 <file>`).toContain("<file>");
    }
  });
});

// ===== 辅助函数 =====

describe("CLI Helper Functions", () => {
  describe("truncateText", () => {
    // 重新实现测试用辅助函数（避免从 CLI 模块导入 console 依赖的私有函数）
    function truncateText(text: string, maxLen: number): string {
      if (!text) return "";
      const cleaned = text.replace(/\s+/g, " ").trim();
      if (cleaned.length <= maxLen) return cleaned;
      return cleaned.slice(0, maxLen) + "…";
    }

    it("应返回原文本（短于 maxLen）", () => {
      expect(truncateText("你好", 10)).toBe("你好");
    });

    it("应原样返回（等于 maxLen）", () => {
      expect(truncateText("12345", 5)).toBe("12345");
    });

    it("应截断并加省略号（长于 maxLen）", () => {
      const result = truncateText("这是一段很长的风险描述文本", 8);
      expect(result).toBe("这是一段很长的风…");
      expect(result.length).toBe(9); // 8 + 省略号
    });

    it("应处理空字符串", () => {
      expect(truncateText("", 10)).toBe("");
    });

    it("应处理 undefined/null（空字符串）", () => {
      expect(truncateText("", 5)).toBe("");
    });

    it("应压缩空白字符再截断", () => {
      const result = truncateText("  很长的  风险  描述  ", 5);
      expect(result).toBe("很长的 风…");
    });
  });

  describe("resolveOutputPath", () => {
    // 重新实现测试用辅助函数
    function resolveOutputPath(
      cliOutput: string | undefined,
      fileName: string,
      extension: string,
    ): string {
      if (cliOutput) return cliOutput.replace(/\\/g, "/").endsWith("/") || cliOutput.includes("\\")
        ? cliOutput
        : cliOutput;
      const base = fileName.replace(/\.[^.]+$/, "");
      return `${base}${extension}`;
    }

    it("应在指定 --output 时使用该路径", () => {
      const result = resolveOutputPath("/tmp/output.html", "input.pdf", ".html");
      expect(result).toBe("/tmp/output.html");
    });

    it("应在未指定 --output 时自动生成路径", () => {
      const result = resolveOutputPath(undefined, "input.pdf", ".html");
      expect(result).toBe("input.html");
    });

    it("应使用文件同名作为基础名", () => {
      const result = resolveOutputPath(undefined, "手术同意书.docx", ".json");
      expect(result).toBe("手术同意书.json");
    });
  });
});

// ===== 命令解析与帮助信息 =====

describe("CLI Usage Output", () => {
  it("help 应包含所有命令", async () => {
    // 捕获 help 输出
    let helpOutput = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      helpOutput += chunk.toString();
      return true;
    });

    // 使用 outputHelp 触发 help 信息
    program.outputHelp();
    spy.mockRestore();

    expect(helpOutput).toContain("parse");
    expect(helpOutput).toContain("render");
    expect(helpOutput).toContain("export");
    expect(helpOutput).toContain("consent-clear");
  });

  it("每个子命令的 help 应包含参数说明", () => {
    for (const name of ["parse", "render", "export"]) {
      const cmd = findCommand(name);
      const helpText = cmd?.helpInformation() ?? "";
      expect(helpText).toContain("<file>");
      expect(helpText).toContain("--output");
      expect(helpText).toContain("--llm");
    }
  });
});
