# ConsentClear —— 知情同意「一眼懂」风险条生成器

## 痛点

手术前签署的知情同意书往往篇幅冗长、法律术语密集、罗列大量风险项。医生口头交代后，患者难以准确记住要点，术后对「当初被告知了哪些风险」常有争议。而逐条确认理解——是医疗合规的要求，也是医患沟通的刚需。

**ConsentClear** 致力于把知情同意从「签一份看不懂的文件」变成「看一张能打勾的卡片」。

## 解决思路

将一份知情同意书拆解为 **可勾选、可确认、一目了然** 的风险条对照卡：

1. **解析**：从 PDF / DOCX / TXT 中提取结构化文本
2. **拆分**：按句子和编号列表拆分为独立风险条目
3. **分类**：自动标注「手术风险」「麻醉风险」「并发症」「后遗症」「替代方案」等 10 个类别
4. **标记严重程度**：高（红色）/ 中（黄色）/ 低（绿色）三级
5. **摘要**（可选 LLM）：生成每条风险的通俗摘要 + 整篇「三句话摘要」
6. **呈现**：生成 HTML/PDF 风险条对照卡，医生谈话时可展示给患者逐条勾选确认

核心设计原则：**原文不丢失、摘要不篡改、确认有记录**。

## 技术架构

```
┌─────────────────────────────────────────────────────────┐
│                    ConsentClear                          │
├────────────┬──────────┬──────────┬──────────────────────┤
│  Web UI    │  REST    │   CLI    │    Card Templates    │
│ (index.html│  API     │(commander)│   (HTML+CSS+JS)     │
│ analyze.html│(Express) │          │                      │
│ card.html) │          │          │                      │
├────────────┴──────────┴──────────┴──────────────────────┤
│                      Facade Layer                        │
│  ┌────────┐  ┌────────┐  ┌────────┐  ┌────────────────┐ │
│  │Parser  │  │ Engine │  │  LLM   │  │   Renderer     │ │
│  │Facade  │  │ Facade │  │ Facade │  │   Facade       │ │
│  └───┬────┘  └───┬────┘  └───┬────┘  └───────┬────────┘ │
├──────┼───────────┼───────────┼───────────────┼──────────┤
│  ┌───┴────┐ ┌────┴────┐ ┌───┴────┐  ┌───────┴────────┐ │
│  │PDF    │ │ Splitter│ │Client  │  │   Card Render  │ │
│  │DOCX   │ │Classifier│ │Prompts │  │   PDF Export   │ │
│  │TXT    │ │ Severity │ │Fallback│  │                │ │
│  └───────┘ └─────────┘ └────────┘  └────────────────┘ │
├─────────────────────────────────────────────────────────┤
│                    Config / Logger                       │
└─────────────────────────────────────────────────────────┘
```

### 模块说明

| 模块 | 职责 | 核心文件 |
|------|------|----------|
| **Parser** | 多格式文档解析，自动检测文件类型（PDF/DOCX/TXT），提取结构化文本 | `src/parser/` |
| **Engine** | 规则引擎核心：句级拆分 → 风险分类 → 严重程度标记，不依赖 LLM | `src/engine/` |
| **LLM** | AI 辅助摘要：OpenAI 兼容 API 客户端、提示词模板、自动降级模式 | `src/llm/` |
| **Renderer** | 卡片渲染 + PDF 导出：自包含 HTML 模板、A4 打印样式、Puppeteer PDF | `src/renderer/` |
| **API** | Express REST 服务：5 个路由端点、Session 管理、错误处理中间件 | `src/api/` |
| **CLI** | 命令行批处理模式：parse / render / export 三个子命令 | `src/cli/` |
| **Web** | 三页面交互式 Web 前端：上传 → 分析编辑 → 卡片预览导出 | `web/` |
| **Config** | 配置管理：.env 加载、环境变量映射、校验、热重载 | `src/config.ts` |
| **Logger** | 结构化日志：pino 框架、控制台+文件输出、请求/LLM 调用日志 | `src/logger.ts` |

## 快速开始

### 安装

```bash
cd consent-clear
npm install
npm run build
```

### 配置（可选）

```bash
cp .env.example .env
# 编辑 .env：设置 LLM_API_KEY（若无需 LLM 摘要可跳过）
```

无需任何配置即可启动——无 API key 时自动使用规则降级模式运行。

### 运行 Web 服务

```bash
npm run dev
# 访问 http://localhost:3000
```

### CLI 模式

```bash
# 解析并展示风险条目清单
npx ts-node src/cli/index.ts parse samples/sample01_thyroidectomy.txt

# 生成 HTML 风险条对照卡
npx ts-node src/cli/index.ts render samples/sample01_thyroidectomy.txt -o card.html

# 启用 LLM 辅助摘要导出 PDF
npx ts-node src/cli/index.ts export samples/sample01_thyroidectomy.txt --llm -o card.pdf

# 导出分析结果为 JSON
npx ts-node src/cli/index.ts parse samples/sample02_anesthesia.txt --output result.json
```

或使用编译后的版本：

```bash
node dist/cli/index.js parse samples/sample01_thyroidectomy.txt
```

## Web 界面使用流程

ConsentClear 提供三页面交互流程，适合在科室电脑或移动设备上使用。

### 第 1 步：上传文件

1. 打开 `http://localhost:3000` 进入上传页面
2. 拖拽知情同意书文件（PDF/DOCX/TXT）到虚线区域，或点击选择文件
3. 确认文件信息后点击「上传并解析」
4. 上传过程中显示实时进度条，解析完成后自动显示文档元信息（标题、格式、耗时）
5. 点击「开始风险分析 →」进入下一步

界面功能：
- 拖拽上传和点击选择双通道
- 文件类型自动校验（仅接受 .pdf/.docx/.doc/.txt/.text）
- 实时上传进度条
- 支持移除文件重新选择

### 第 2 步：风险分析

1. 页面自动调用分析 API，展示所有提取的风险条目
2. **统计概览**：顶部卡片显示总条目数、高危 / 中危 / 低危计数
3. **条目表格**：每条风险显示序号、类别徽章、原文摘要、严重程度标签
4. **编辑功能**：
   - 点击类别下拉框可修改风险分类（10 个类别可选）
   - 点击严重程度下拉框可修改严重程度（高/中/低）
   - 超长原文可点击「展开」查看全文
   - 已修改的条目自动计数显示
   - 修改后统计概览实时更新
5. 确认无误后点击「生成风险条对照卡 →」进入卡片预览

### 第 3 步：卡片预览与导出

1. 页面展示完整的知情同意风险条对照卡
2. 卡片结构：
   - **头部**：同意书标题、元信息
   - **三句话摘要**：蓝色高亮区，LLM 模式或规则降级模式生成
   - **风险条列表**：逐条展示，左侧勾选框 + 类别色标 + 严重程度色标 + 通俗摘要
   - **原文对照**：每条风险旁可点击「查看原文对照」展开/收起原文
   - **签名区**：医生签名 + 患者签名 + 见证人 + 日期
3. 交互功能：
   - 逐条勾选确认（Enter/Space 键盘支持）
   - 实时勾选进度条
   - 点击「查看原文对照」可折叠展开原文
4. 导出选项：
   - **导出 PDF**：调用服务端生成 A4 PDF 并下载
   - **打印**：浏览器打印，适配 A4 纸张样式
   - **复制摘要**：一键复制三句话摘要 + 风险清单到剪贴板

## API 文档

### 基础信息

- **Base URL**：`http://localhost:3000/api`
- **Content-Type**：`application/json`（除文件上传外）
- **认证**：无需认证（LLM API key 通过服务端环境变量配置）

### 错误响应格式

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "请求参数校验失败",
    "details": [
      { "field": "items", "message": "items 不能为空" }
    ]
  }
}
```

**通用错误码**：

| 状态码 | errorCode | 说明 |
|--------|-----------|------|
| 400 | VALIDATION_ERROR | 请求参数校验失败 |
| 400 | NO_FILE | 未提供文件 |
| 400 | EMPTY_FILE | 文件内容为空 |
| 400 | FILE_TOO_LARGE | 文件超出大小限制 |
| 400 | INVALID_FILE_TYPE | 不支持的文件格式 |
| 404 | SESSION_NOT_FOUND | 会话已过期或不存在 |
| 404 | NOT_FOUND | 请求的资源不存在 |
| 500 | INTERNAL_ERROR | 服务器内部错误 |
| 503 | PDF_UNAVAILABLE | PDF 导出功能不可用（Puppeteer 未安装） |

---

### POST /api/parse

上传知情同意书文件并解析为结构化文本。

**请求**：`multipart/form-data`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| file | File | 是 | 知情同意书文件（PDF/DOCX/TXT，最大 50MB） |

**示例**：

```bash
curl -X POST http://localhost:3000/api/parse \
  -F "file=@samples/sample01_thyroidectomy.txt"
```

**响应**：

```json
{
  "success": true,
  "data": {
    "sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "fileType": "txt",
    "parsingTimeMs": 12,
    "form": {
      "title": "手术知情同意书",
      "sections": [
        { "heading": "一、疾病诊断", "content": "双侧甲状腺多发结节..." },
        { "heading": "二、拟施手术名称", "content": "甲状腺次全切除术..." }
      ]
    }
  }
}
```

---

### POST /api/analyze

对知情同意书文本进行风险拆分、分类和严重程度标记。

**请求**：`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| text | string | 互斥 | 直接传入知情同意书全文 |
| sessionId | string | 互斥 | 引用上一步 parse 返回的会话 ID |

**示例**（使用 sessionId）：

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}'
```

**示例**（直接传入文本）：

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text": "手术知情同意书\n\n一、手术风险\n1. 术中可能发生大出血...\n2. 感染风险..."}'
```

**响应**：

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。",
        "summary": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。",
        "checked": false,
        "confidence": 0.95,
        "position": { "sectionIndex": 2, "offset": 30, "length": 42 }
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。",
        "summary": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。",
        "checked": false,
        "confidence": 0.85,
        "position": { "sectionIndex": 4, "offset": 15, "length": 38 }
      }
    ],
    "statistics": {
      "total": 19,
      "byCategory": { "SURGERY_RISK": 5, "ANESTHESIA": 4, "COMPLICATION": 4, "SEQUELAE": 4, "ALTERNATIVE": 2 },
      "bySeverity": { "HIGH": 6, "MEDIUM": 8, "LOW": 5 },
      "unclassified": 0
    },
    "processingTimeMs": 45
  }
}
```

---

### POST /api/summarize

为风险条目生成通俗易懂的摘要（支持 LLM 模式或规则降级模式）。

**请求**：`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| items | RiskItem[] | 是 | 上一步分析返回的风险条目数组（至少 1 条，每条需含 id 和 originalText） |
| docTitle | string | 否 | 知情同意书标题，用于三句话摘要的上下文 |

**示例**：

```bash
curl -X POST http://localhost:3000/api/summarize \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml，需输血治疗。"
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "术后感染：切口感染率约1-3%，表现为红肿、渗液，需抗感染治疗和换药。"
      }
    ],
    "docTitle": "手术知情同意书"
  }'
```

**响应**：

```json
{
  "success": true,
  "data": {
    "itemSummaries": [
      "手术中可能出血较多，最多可达1000ml，必要时需要输血。",
      "手术后伤口有感染可能（发生率约1-3%），表现为红肿、渗液，需要用药和换药处理。"
    ],
    "threeSentenceSummary": "[未使用AI摘要，以下为规则模板生成]\n本同意书涉及的手术为：手术知情同意书。\n共识别 2 项风险，其中高危 1 项，中危 1 项，低危 0 项。\n请在签署前逐条确认理解，如有疑问请向医生咨询。",
    "mode": "FALLBACK",
    "tokenUsage": {
      "prompt": 580,
      "completion": 120,
      "total": 700
    },
    "qualityCheck": {
      "totalItems": 2,
      "summarizedCount": 2,
      "emptySummaries": 0,
      "veryShortSummaries": 0,
      "allSummarized": true
    }
  }
}
```

> **注**：未配置 LLM_API_KEY 时自动使用规则降级模式生成摘要，输出中的 `mode` 字段标识当前模式（`ENABLED` 或 `FALLBACK`），`tokenUsage` 仅在 LLM 模式下返回。

---

### POST /api/render

将风险条目和摘要渲染为 HTML 卡片（可选择同时生成 PDF）。

**请求**：`application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| items | RiskItem[] | 是 | 风险条目数组 |
| summary | object | 否 | 摘要结果（来自 /api/summarize 的 data） |
| config | object | 否 | 卡片配置选项 |
| config.showOriginal | boolean | 否 | 显示/隐藏原文对照，默认 true |
| config.showSummary | boolean | 否 | 显示/隐藏三句话摘要，默认 true |
| config.includeSignature | boolean | 否 | 包含/隐藏签名区，默认 true |
| config.sortBy | string | 否 | 排序方式：SEVERITY/CATEGORY/ORIGINAL_ORDER |
| generatePdf | boolean | 否 | 是否同时生成 PDF（需 Puppeteer 可用） |
| patientName | string | 否 | 患者姓名 |
| department | string | 否 | 科室名称 |
| date | string | 否 | 日期 |
| title | string | 否 | 卡片标题（默认取自风险数据） |

**示例**：

```bash
curl -X POST http://localhost:3000/api/render \
  -H "Content-Type: application/json" \
  -d '{
    "items": [{
      "id": "risk_0",
      "category": "SURGERY_RISK",
      "severity": "HIGH",
      "originalText": "术中可能发生大出血，出血量可达500-1000ml。"
    }],
    "summary": {
      "itemSummaries": ["手术中可能出血较多。"],
      "threeSentenceSummary": "三句话摘要文本",
      "mode": "FALLBACK"
    },
    "config": { "showOriginal": true, "showSummary": true, "includeSignature": true },
    "patientName": "李四",
    "department": "普外科"
  }'
```

**响应**：

```json
{
  "success": true,
  "data": {
    "html": "<!DOCTYPE html><html>...完整HTML卡片...",
    "title": "术中可能发生大出血，出血量可达500",
    "sessionId": "render_abc123",
    "renderingTimeMs": 23,
    "pdfAvailable": false,
    "pdfBase64": null
  }
}
```

---

### GET /api/export/:id/pdf

导出已渲染的 HTML 卡片为 PDF 文件。

**参数**：

| 参数 | 类型 | 说明 |
|------|------|------|
| id | string | render 端点返回的 sessionId |

**示例**：

```bash
# 先渲染生成 sessionId
curl -s -X POST http://localhost:3000/api/render -H "Content-Type: application/json" \
  -d '{"items":[...],"summary":{...}}' | jq -r '.data.sessionId' > session.txt

# 导出 PDF
curl -o card.pdf http://localhost:3000/api/export/$(cat session.txt)/pdf
```

**响应**：`application/pdf` 文件下载，文件名格式：`{标题}_{日期}.pdf`

### GET /api/health

健康检查端点。

**示例**：

```bash
curl http://localhost:3000/api/health
```

**响应**：

```json
{
  "status": "ok",
  "version": "1.0.0",
  "uptime": 123.45,
  "llmAvailable": false,
  "llmModel": "gpt-4o",
  "maxFileSizeMB": 50
}
```

## CLI 使用详解

### 全局选项

| 选项 | 简写 | 说明 |
|------|------|------|
| `--llm` | | 启用 LLM 辅助摘要（需配置 LLM_API_KEY） |
| `--output <path>` | `-o` | 指定输出路径 |
| `--help` | | 显示帮助信息 |

### parse —— 解析并展示风险条目

```bash
# 基本用法：解析并展示风险条目的控制台表格
consent-clear parse samples/sample01_thyroidectomy.txt

# 启用 LLM 摘要
consent-clear parse samples/sample02_anesthesia.txt --llm

# 导出为 JSON
consent-clear parse samples/sample03_lung_biopsy.txt --output analysis.json
```

输出内容：
- 文档标题和元信息
- 风险条目表格（序号 + 类别徽章 + 原文摘要 + 严重程度）
- 分类统计汇总
- 三句话摘要

### render —— 生成 HTML 风险条对照卡

```bash
# 基本用法
consent-clear render samples/sample01_thyroidectomy.txt -o card.html

# 启用 LLM 摘要
consent-clear render samples/sample02_anesthesia.txt --llm -o card-llm.html
```

生成的 HTML 文件为自包含页面（内联 CSS，无外部依赖），可直接在浏览器中打开、打印。

### export —— 导出 PDF

```bash
consent-clear export samples/sample01_thyroidectomy.txt -o card.pdf
```

需 Puppeteer 可用（首次运行会自动下载 Chromium）。

## 示例数据和处理结果

项目内置 3 份模拟知情同意书，覆盖常见手术场景：

### 样本 1：甲状腺次全切除术同意书

```
文件: samples/sample01_thyroidectomy.txt
场景: 普通外科手术，52 岁女性，双侧甲状腺结节
风险: 19 条，覆盖 7 个类别（手术/麻醉/并发症/后遗症/替代方案/术中/术后/特殊/不可抗力）
```

**处理结果提要**：

运行 `consent-clear parse samples/sample01_thyroidectomy.txt` 会输出：

```
━━━ 知情同意书分析结果 ━━━━
标题: 手术知情同意书

风险条目（共 19 项）:
 1. [麻醉风险][高危] 麻醉药物可能引起过敏反应，重者可发生过敏性休克，危及生命。
 2. [术中风险][高危] 术中可能发生大出血，甲状腺血供丰富，出血量可达500-1000ml。
 3. [并发症][中危] 术后感染：切口感染率约1-3%，需抗感染治疗和换药。
 4. [后遗症][高危] 永久性声音嘶哑：喉返神经永久性损伤导致的声音改变，难以完全恢复。
 ...

━━━ 分类统计 ━━━━
 手术风险: 5 | 麻醉风险: 4 | 并发症: 4 | 后遗症: 4 | 替代方案: 2
 高危: 6 | 中危: 8 | 低危: 5
```

### 样本 2：麻醉知情同意书

```
文件: samples/sample02_anesthesia.txt
场景: 全身麻醉，68 岁男性，合并冠心病/糖尿病/COPD
风险: 21 条，覆盖麻醉药物/气道管理/心血管/神经/术后镇痛/特殊/替代方案等
```

### 样本 3：CT 引导肺穿刺活检同意书

```
文件: samples/sample03_lung_biopsy.txt
场景: 有创操作，45 岁女性，肺占位性病变
风险: 16 条，覆盖出血/感染/穿刺操作/特殊/替代方案/不可抗力等
```

## 环境变量参考

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000` | 服务端口 |
| `LLM_API_KEY` | — | LLM API 密钥（留空自动降级） |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | API 地址（兼容 OpenAI 格式） |
| `LLM_MODEL` | `gpt-4o` | 模型名称 |
| `LLM_MAX_TOKENS` | `2048` | 最大输出 Token 数 |
| `LLM_TEMPERATURE` | `0.3` | 生成温度 |
| `LLM_TIMEOUT_MS` | `30000` | 请求超时（毫秒） |
| `LLM_RETRY_COUNT` | `2` | 失败重试次数 |
| `LLM_MODE` | `AUTO` | ENABLED / FALLBACK / AUTO |
| `CARD_SHOW_ORIGINAL` | `true` | 卡片显示原文对照 |
| `CARD_SHOW_SUMMARY` | `true` | 卡片显示三句话摘要 |
| `CARD_INCLUDE_SIGNATURE` | `true` | 卡片包含签名区 |
| `CARD_SORT_BY` | `SEVERITY` | 风险条排序方式 |
| `CARD_HOSPITAL_NAME` | — | 医院名称（卡片头部） |
| `LOG_LEVEL` | `info` | 日志级别 |
| `LOG_DIR` | `logs` | 日志文件目录 |
| `LOG_FILE` | `false` | 启用文件日志 |
| `MAX_FILE_SIZE_MB` | `50` | 上传文件大小上限 |
| `ALLOWED_EXTENSIONS` | `.pdf,.docx,.doc,.txt,.text` | 允许的文件扩展名 |

## 核心功能

| 功能 | 说明 |
|------|------|
| 多格式解析 | PDF / DOCX / TXT 自动识别，编码自动检测（UTF-8/GBK） |
| 句级拆分 | 按中文标点和编号列表拆分为独立条目，智能合并承接句 |
| 风险分类 | 10 个类别：手术风险、麻醉风险、并发症、后遗症、替代方案、术中风险、术后风险、特殊风险、不可抗力、其他 |
| 严重程度标记 | 高（红色）/ 中（黄色）/ 低（绿色）三级，基于 130+ 关键词和正则模式 |
| 通俗摘要 | LLM 辅助摘要（OpenAI 兼容 API）或规则降级模式，自动切换 |
| 三句话摘要 | 「这是什么操作 → 主要风险 → 患者需要做什么」三段式极简总结 |
| 风险条卡片 | 可勾选确认、可打印、原文可对照折叠、A4 纸张适配 |
| PDF 导出 | 服务端 Puppeteer 渲染，A4 格式，支持中文 |
| 交互式 Web UI | 三步流程：上传文件 → 编辑风险 → 预览卡片导出 |
| CLI 批处理 | 适合科室批量处理多个文件，支持 JSON 输出 |
| 降级模式 | 未配置 LLM key 时纯规则运行，功能完整 |
| 错误处理 | 统一错误码，输入校验，敏感信息过滤 |

## 技术栈

- **语言**：TypeScript / Node.js
- **框架**：Express 5
- **核心**：规则引擎（拆分 + 分类 + 严重程度标记）+ 可选 LLM 辅助摘要
- **渲染**：HTML 卡片（自实现模板引擎，内联 CSS，A4 打印样式）+ Puppeteer PDF 导出
- **接口**：REST API（JSON）+ CLI（commander）+ Web UI（原生 HTML/CSS/JS，无框架依赖）
- **配置**：自实现 dotenv 风格配置加载 + 运行时热重载
- **日志**：pino 结构化日志
- **测试**：vitest，383+ 单元测试和集成测试

## 场景

- **科室谈话**：医生在平板上展示风险条卡片，逐条讲解，患者逐条确认勾选
- **术前签字**：打印卡片附在病历中，作为患者理解确认的凭证
- **纠纷溯源**：患者签过什么、哪些条目已确认，一目了然
- **培训演示**：用示例同意书练习风险沟通技巧
- **批量处理**：科室统一用 CLI 批量处理一批同意书，导出卡片归档

## 项目结构

```
consent-clear/
├── src/
│   ├── parser/          # PDF/DOCX/TXT 解析器（Facade 模式）
│   │   ├── index.ts     # Parser Facade —— 自动格式检测和解析
│   │   ├── pdf-parser.ts
│   │   ├── docx-parser.ts
│   │   ├── text-parser.ts
│   │   └── utils.ts     # 共享文本处理工具
│   ├── engine/          # 规则引擎（无 LLM 依赖）
│   │   ├── index.ts     # Engine Facade —— 完整处理链路
│   │   ├── splitter.ts  # 句级风险条目拆分
│   │   ├── classifier.ts# 风险类别分类
│   │   ├── severity.ts  # 严重程度标记
│   │   └── rules.ts     # 规则模板定义和扩展
│   ├── llm/             # LLM 辅助摘要
│   │   ├── index.ts     # LLM Facade —— 自动选择模式+缓存
│   │   ├── client.ts    # OpenAI 兼容 API 客户端
│   │   ├── prompts.ts   # 提示词模板
│   │   └── fallback.ts  # 纯规则降级模式
│   ├── renderer/        # 卡片渲染和 PDF 导出
│   │   ├── index.ts     # Renderer Facade
│   │   ├── card.ts      # HTML 卡片渲染（自实现模板引擎）
│   │   ├── pdf.ts       # PDF 导出（Puppeteer）
│   │   └── templates/   # HTML 卡片模板
│   ├── api/             # Express REST API
│   │   ├── index.ts     # 服务器入口
│   │   ├── routes.ts    # 路由定义（5 个端点）
│   │   └── middleware.ts# 错误处理、输入验证（Zod）
│   ├── cli/             # CLI 命令行模式
│   │   └── index.ts     # 三个子命令（commander）
│   ├── types/
│   │   └── index.ts     # TypeScript 类型定义
│   ├── config.ts        # 配置管理（.env + 环境变量 + 热重载）
│   └── logger.ts        # 结构化日志（pino）
├── web/                 # Web 前端页面
│   ├── index.html       # 第 1 步：文件上传
│   ├── analyze.html     # 第 2 步：风险分析编辑
│   └── card.html        # 第 3 步：卡片预览导出
├── samples/             # 示例知情同意书
│   ├── sample01_thyroidectomy.txt
│   ├── sample02_anesthesia.txt
│   ├── sample03_lung_biopsy.txt
│   └── __test_consent.txt
├── tests/               # 单元测试和集成测试
├── .env.example         # 环境配置模板
├── package.json
└── tsconfig.json
```

## 设计原则

- **原文不丢失**：卡片保留原始文本供对照，摘要内容不添加原文没有的信息
- **规则优先**：核心拆分和分类依赖确定性规则引擎，LLM 仅用于可选的通俗摘要
- **优雅降级**：LLM 不可用时自动切换为规则模板，功能不中断
- **隐私安全**：所有处理在服务端内存中完成，文件不写磁盘（除用户主动导出）
- **零外部依赖前端**：Web UI 使用原生 HTML/CSS/JS，无需 React/Vue 等框架

## License

MIT

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
