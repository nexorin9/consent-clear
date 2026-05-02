# ConsentClear — Informed Consent "At-a-Glance" Risk Card Generator

## Problem

Pre-operative informed consent forms are often lengthy, dense with legal terminology, and list numerous risk items. After a doctor's verbal explanation, patients find it difficult to accurately recall key points, leading to frequent disputes post-surgery over "what risks were I told about?" Confirming comprehension item-by-item is both a regulatory requirement and a fundamental need in doctor-patient communication.

**ConsentClear** transforms informed consent from "sign a document you don't understand" into "read a card you can check off."

## Solution

Deconstruct an informed consent document into a **checkable, confirmable, at-a-glance** risk-item comparison card:

1. **Parse**: Extract structured text from PDF / DOCX / TXT
2. **Split**: Break into individual risk items by sentence and numbered lists
3. **Classify**: Auto-tag into 10 categories including "Surgical Risk", "Anesthesia Risk", "Complication", "Sequelae", "Alternative Treatments"
4. **Tag Severity**: High (red) / Medium (yellow) / Low (green) — three levels
5. **Summarize** (optional LLM): Generate a plain-language summary for each risk item + a "three-sentence summary" of the entire document
6. **Present**: Generate an HTML/PDF risk comparison card that doctors can show patients during consultation for item-by-item confirmation

Core design principle: **Original text preserved, summaries do not alter content, confirmation is recorded**.

## Technical Architecture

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

### Module Overview

| Module | Responsibility | Key Files |
|--------|---------------|-----------|
| **Parser** | Multi-format document parsing, auto-detect file type (PDF/DOCX/TXT), extract structured text | `src/parser/` |
| **Engine** | Rule engine core: sentence splitting → risk classification → severity tagging, no LLM dependency | `src/engine/` |
| **LLM** | AI-assisted summarization: OpenAI-compatible API client, prompt templates, auto-degrade mode | `src/llm/` |
| **Renderer** | Card rendering + PDF export: self-contained HTML templates, A4 print styles, Puppeteer PDF | `src/renderer/` |
| **API** | Express REST service: 5 route endpoints, Session management, error handling middleware | `src/api/` |
| **CLI** | Command-line batch processing: parse / render / export subcommands | `src/cli/` |
| **Web** | Three-page interactive Web frontend: upload → analyze & edit → card preview & export | `web/` |
| **Config** | Configuration management: .env loading, env var mapping, validation, hot-reload | `src/config.ts` |
| **Logger** | Structured logging: pino framework, console + file output, request/LLM call logging | `src/logger.ts` |

## Quick Start

### Setup

```bash
cd consent-clear
npm install
npm run build
```

### Configuration (Optional)

```bash
cp .env.example .env
# Edit .env: set LLM_API_KEY (skip if LLM summarization is not needed)
```

No configuration is required to start — it runs in rule-based degrade mode automatically when no API key is set.

### Run Web Server

```bash
npm run dev
# Visit http://localhost:3000
```

### CLI Mode

```bash
# Parse and display risk item listing
npx ts-node src/cli/index.ts parse samples/sample01_thyroidectomy.txt

# Generate HTML risk comparison card
npx ts-node src/cli/index.ts render samples/sample01_thyroidectomy.txt -o card.html

# Export PDF with LLM-assisted summarization
npx ts-node src/cli/index.ts export samples/sample01_thyroidectomy.txt --llm -o card.pdf

# Export analysis results as JSON
npx ts-node src/cli/index.ts parse samples/sample02_anesthesia.txt --output result.json
```

Or use the compiled version:

```bash
node dist/cli/index.js parse samples/sample01_thyroidectomy.txt
```

## Web Interface Usage

ConsentClear provides a three-page interactive workflow suitable for use on department computers or mobile devices.

### Step 1: Upload File

1. Open `http://localhost:3000` to access the upload page
2. Drag and drop an informed consent file (PDF/DOCX/TXT) onto the dashed area, or click to select a file
3. Confirm the file info and click "Upload & Parse"
4. A real-time progress bar is shown during upload; after parsing completes, document metadata (title, format, duration) is displayed
5. Click "Start Risk Analysis →" to proceed

Features:
- Drag-and-drop and click-to-select dual upload modes
- Automatic file type validation (only accepts .pdf/.docx/.doc/.txt/.text)
- Real-time upload progress bar
- Supports removing and re-selecting files

### Step 2: Risk Analysis

1. The page automatically calls the analysis API and displays all extracted risk items
2. **Statistics Overview**: Top cards show total item count, high / medium / low severity counts
3. **Item Table**: Each risk shows index number, category badge, original excerpt, severity label
4. **Editing**:
   - Click the category dropdown to modify risk classification (10 categories available)
   - Click the severity dropdown to modify severity (High/Medium/Low)
   - Long original text can be expanded by clicking "Expand"
   - Modified items are counted and displayed
   - Statistics overview updates in real-time after modifications
5. When satisfied, click "Generate Risk Card →" to proceed to card preview

### Step 3: Card Preview & Export

1. The page displays the complete informed consent risk comparison card
2. Card structure:
   - **Header**: Consent title, metadata
   - **Three-sentence Summary**: Blue highlighted area, generated via LLM or rule-based degrade mode
   - **Risk List**: Item-by-item display with checkbox, category color code, severity color code, and plain-language summary
   - **Original Text Reference**: Each risk item has a "View Original" toggle to expand/collapse the original text
   - **Signature Area**: Doctor signature + Patient signature + Witness + Date
3. Interactive features:
   - Check off items one by one (Enter/Space keyboard support)
   - Real-time check-off progress bar
   - "View Original" toggle to expand/collapse original text
4. Export options:
   - **Export PDF**: Server-side A4 PDF generation for download
   - **Print**: Browser printing with A4 page style
   - **Copy Summary**: One-click copy of three-sentence summary + risk list to clipboard

## API Documentation

### Basics

- **Base URL**: `http://localhost:3000/api`
- **Content-Type**: `application/json` (except file upload)
- **Authentication**: None (LLM API key is configured via server-side environment variables)

### Error Response Format

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request parameter validation failed",
    "details": [
      { "field": "items", "message": "items must not be empty" }
    ]
  }
}
```

**Common Error Codes**:

| Status | errorCode | Description |
|--------|-----------|-------------|
| 400 | VALIDATION_ERROR | Request parameter validation failed |
| 400 | NO_FILE | No file provided |
| 400 | EMPTY_FILE | File content is empty |
| 400 | FILE_TOO_LARGE | File exceeds size limit |
| 400 | INVALID_FILE_TYPE | Unsupported file format |
| 404 | SESSION_NOT_FOUND | Session expired or does not exist |
| 404 | NOT_FOUND | Requested resource not found |
| 500 | INTERNAL_ERROR | Internal server error |
| 503 | PDF_UNAVAILABLE | PDF export unavailable (Puppeteer not installed) |

---

### POST /api/parse

Upload an informed consent document and parse it into structured text.

**Request**: `multipart/form-data`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| file | File | Yes | Informed consent document (PDF/DOCX/TXT, max 50MB) |

**Example**:

```bash
curl -X POST http://localhost:3000/api/parse \
  -F "file=@samples/sample01_thyroidectomy.txt"
```

**Response**:

```json
{
  "success": true,
  "data": {
    "sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "fileType": "txt",
    "parsingTimeMs": 12,
    "form": {
      "title": "Surgical Informed Consent",
      "sections": [
        { "heading": "1. Diagnosis", "content": "Bilateral multiple thyroid nodules..." },
        { "heading": "2. Proposed Surgery", "content": "Subtotal thyroidectomy..." }
      ]
    }
  }
}
```

---

### POST /api/analyze

Perform risk splitting, classification, and severity tagging on informed consent text.

**Request**: `application/json`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| text | string | mutually exclusive | Pass the full informed consent text directly |
| sessionId | string | mutually exclusive | Reference the session ID from the previous parse response |

**Example** (using sessionId):

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"}'
```

**Example** (direct text):

```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text": "Surgical Informed Consent\n\n1. Surgical Risks\n1.1 Significant blood loss may occur during surgery...\n2. Infection risk..."}'
```

**Response**:

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "Significant blood loss may occur during surgery; the thyroid gland is highly vascularized, with blood loss potentially reaching 500-1000ml, requiring blood transfusion.",
        "summary": "Significant blood loss may occur during surgery; the thyroid gland is highly vascularized, with blood loss potentially reaching 500-1000ml, requiring blood transfusion.",
        "checked": false,
        "confidence": 0.95,
        "position": { "sectionIndex": 2, "offset": 30, "length": 42 }
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "Post-operative infection: incision infection rate approximately 1-3%, presenting as redness and exudate, requiring antibiotic treatment and dressing changes.",
        "summary": "Post-operative infection: incision infection rate approximately 1-3%, presenting as redness and exudate, requiring antibiotic treatment and dressing changes.",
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

Generate plain-language summaries for risk items (supports LLM mode or rule-based degrade mode).

**Request**: `application/json`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| items | RiskItem[] | Yes | Array of risk items from the analysis step (at least 1 item, each must include id and originalText) |
| docTitle | string | No | Informed consent title, used as context for the three-sentence summary |

**Example**:

```bash
curl -X POST http://localhost:3000/api/summarize \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "id": "risk_0_10",
        "category": "SURGERY_RISK",
        "severity": "HIGH",
        "originalText": "Significant blood loss may occur during surgery; the thyroid gland is highly vascularized, with blood loss potentially reaching 500-1000ml, requiring blood transfusion."
      },
      {
        "id": "risk_0_25",
        "category": "COMPLICATION",
        "severity": "MEDIUM",
        "originalText": "Post-operative infection: incision infection rate approximately 1-3%, presenting as redness and exudate, requiring antibiotic treatment and dressing changes."
      }
    ],
    "docTitle": "Surgical Informed Consent"
  }'
```

**Response**:

```json
{
  "success": true,
  "data": {
    "itemSummaries": [
      "Possible significant bleeding during surgery, up to 1000ml, may require a blood transfusion.",
      "The surgical wound may become infected (approximately 1-3% chance), with redness and discharge, requiring medication and dressing changes."
    ],
    "threeSentenceSummary": "[No AI summary used, generated by rule template]\nThis consent form covers: Surgical Informed Consent.\n2 risks identified, including 1 high-risk, 1 medium-risk, 0 low-risk.\nPlease confirm your understanding of each item before signing. Consult your doctor if you have any questions.",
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

> **Note**: When LLM_API_KEY is not configured, the system automatically uses rule-based degrade mode for summarization. The `mode` field indicates the current mode (`ENABLED` or `FALLBACK`), and `tokenUsage` is only returned in LLM mode.

---

### POST /api/render

Render risk items and summaries into an HTML card (optionally generate PDF simultaneously).

**Request**: `application/json`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| items | RiskItem[] | Yes | Array of risk items |
| summary | object | No | Summary result (data from /api/summarize) |
| config | object | No | Card configuration options |
| config.showOriginal | boolean | No | Show/hide original text, default true |
| config.showSummary | boolean | No | Show/hide three-sentence summary, default true |
| config.includeSignature | boolean | No | Include/hide signature area, default true |
| config.sortBy | string | No | Sort order: SEVERITY/CATEGORY/ORIGINAL_ORDER |
| generatePdf | boolean | No | Whether to also generate PDF (requires Puppeteer) |
| patientName | string | No | Patient name |
| department | string | No | Department name |
| date | string | No | Date |
| title | string | No | Card title (defaults to risk data) |

**Example**:

```bash
curl -X POST http://localhost:3000/api/render \
  -H "Content-Type: application/json" \
  -d '{
    "items": [{
      "id": "risk_0",
      "category": "SURGERY_RISK",
      "severity": "HIGH",
      "originalText": "Significant blood loss may occur during surgery, up to 500-1000ml."
    }],
    "summary": {
      "itemSummaries": ["Possible significant bleeding during surgery."],
      "threeSentenceSummary": "Three-sentence summary text.",
      "mode": "FALLBACK"
    },
    "config": { "showOriginal": true, "showSummary": true, "includeSignature": true },
    "patientName": "John Doe",
    "department": "General Surgery"
  }'
```

**Response**:

```json
{
  "success": true,
  "data": {
    "html": "<!DOCTYPE html><html>...full HTML card...",
    "title": "Significant blood loss may occur",
    "sessionId": "render_abc123",
    "renderingTimeMs": 23,
    "pdfAvailable": false,
    "pdfBase64": null
  }
}
```

---

### GET /api/export/:id/pdf

Export a rendered HTML card as a PDF file.

**Parameters**:

| Parameter | Type | Description |
|-----------|------|-------------|
| id | string | sessionId returned by the render endpoint |

**Example**:

```bash
# First render to get a sessionId
curl -s -X POST http://localhost:3000/api/render -H "Content-Type: application/json" \
  -d '{"items":[...],"summary":{...}}' | jq -r '.data.sessionId' > session.txt

# Export PDF
curl -o card.pdf http://localhost:3000/api/export/$(cat session.txt)/pdf
```

**Response**: `application/pdf` file download, filename format: `{title}_{date}.pdf`

### GET /api/health

Health check endpoint.

**Example**:

```bash
curl http://localhost:3000/api/health
```

**Response**:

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

## CLI Usage

### Global Options

| Option | Short | Description |
|--------|-------|-------------|
| `--llm` | | Enable LLM-assisted summarization (requires LLM_API_KEY) |
| `--output <path>` | `-o` | Output path |
| `--help` | | Display help information |

### parse — Parse and Display Risk Items

```bash
# Basic usage: parse and display risk items in a console table
consent-clear parse samples/sample01_thyroidectomy.txt

# Enable LLM summarization
consent-clear parse samples/sample02_anesthesia.txt --llm

# Export as JSON
consent-clear parse samples/sample03_lung_biopsy.txt --output analysis.json
```

Output:
- Document title and metadata
- Risk item table (index + category badge + original excerpt + severity)
- Category statistics summary
- Three-sentence summary

### render — Generate HTML Risk Comparison Card

```bash
# Basic usage
consent-clear render samples/sample01_thyroidectomy.txt -o card.html

# Enable LLM summarization
consent-clear render samples/sample02_anesthesia.txt --llm -o card-llm.html
```

The generated HTML file is self-contained (inline CSS, no external dependencies) and can be directly opened in a browser or printed.

### export — Export PDF

```bash
consent-clear export samples/sample01_thyroidectomy.txt -o card.pdf
```

Requires Puppeteer (Chromium will be downloaded automatically on first run).

## Sample Data and Processing Results

The project includes 3 sample informed consent documents covering common surgical scenarios:

### Sample 1: Thyroid Subtotal Resection Consent

```
File: samples/sample01_thyroidectomy.txt
Scenario: General surgery, 52-year-old female, bilateral thyroid nodules
Risks: 19 items across 7 categories (surgery/anesthesia/complications/sequelae/alternatives/intra-op/post-op/special/force majeure)
```

**Processing Summary**:

Running `consent-clear parse samples/sample01_thyroidectomy.txt` outputs:

```
━━━ Informed Consent Analysis Results ━━━━
Title: Surgical Informed Consent

Risk Items (19 total):
 1. [Anesthesia][HIGH] Anesthetic drugs may cause allergic reactions, potentially leading to anaphylactic shock and life-threatening conditions.
 2. [Intra-op][HIGH] Significant blood loss may occur during surgery; the thyroid gland is highly vascularized, with blood loss potentially reaching 500-1000ml.
 3. [Complication][MEDIUM] Post-operative infection: incision infection rate approximately 1-3%, requiring antibiotic treatment and dressing changes.
 4. [Sequelae][HIGH] Permanent hoarseness: permanent injury to the recurrent laryngeal nerve resulting in voice changes that are difficult to fully recover.
 ...

━━━ Category Statistics ━━━━
 Surgical: 5 | Anesthesia: 4 | Complications: 4 | Sequelae: 4 | Alternatives: 2
 High: 6 | Medium: 8 | Low: 5
```

### Sample 2: Anesthesia Consent

```
File: samples/sample02_anesthesia.txt
Scenario: General anesthesia, 68-year-old male, with coronary artery disease/diabetes/COPD
Risks: 21 items covering anesthetic drugs/airway management/cardiovascular/neurological/post-op analgesia/special/alternatives
```

### Sample 3: CT-Guided Lung Biopsy Consent

```
File: samples/sample03_lung_biopsy.txt
Scenario: Invasive procedure, 45-year-old female, pulmonary space-occupying lesion
Risks: 16 items covering bleeding/infection/puncture procedure/special/alternatives/force majeure
```

## Environment Variables Reference

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Server port |
| `LLM_API_KEY` | — | LLM API key (leave empty for auto-degrade) |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | API base URL (OpenAI-compatible format) |
| `LLM_MODEL` | `gpt-4o` | Model name |
| `LLM_MAX_TOKENS` | `2048` | Maximum output tokens |
| `LLM_TEMPERATURE` | `0.3` | Generation temperature |
| `LLM_TIMEOUT_MS` | `30000` | Request timeout (milliseconds) |
| `LLM_RETRY_COUNT` | `2` | Number of retries on failure |
| `LLM_MODE` | `AUTO` | ENABLED / FALLBACK / AUTO |
| `CARD_SHOW_ORIGINAL` | `true` | Show original text on card |
| `CARD_SHOW_SUMMARY` | `true` | Show three-sentence summary on card |
| `CARD_INCLUDE_SIGNATURE` | `true` | Include signature area on card |
| `CARD_SORT_BY` | `SEVERITY` | Risk item sort order |
| `CARD_HOSPITAL_NAME` | — | Hospital name (card header) |
| `LOG_LEVEL` | `info` | Log level |
| `LOG_DIR` | `logs` | Log file directory |
| `LOG_FILE` | `false` | Enable file logging |
| `MAX_FILE_SIZE_MB` | `50` | Maximum upload file size |
| `ALLOWED_EXTENSIONS` | `.pdf,.docx,.doc,.txt,.text` | Allowed file extensions |

## Core Features

| Feature | Description |
|---------|-------------|
| Multi-format parsing | PDF / DOCX / TXT auto-detection, encoding auto-detection (UTF-8/GBK) |
| Sentence-level splitting | Split into individual items by Chinese punctuation and numbered lists, smart merging of continuations |
| Risk classification | 10 categories: Surgical Risk, Anesthesia Risk, Complication, Sequelae, Alternative, Intra-op Risk, Post-op Risk, Special Risk, Force Majeure, Other |
| Severity tagging | High (red) / Medium (yellow) / Low (green) — three levels, based on 130+ keywords and regex patterns |
| Plain-language summary | LLM-assisted summarization (OpenAI-compatible API) or rule-based degrade mode, auto-switching |
| Three-sentence summary | "What is this procedure → Main risks → What the patient needs to do" three-part minimal summary |
| Risk comparison card | Checkable, printable, collapsible original text reference, A4 page-optimized |
| PDF export | Server-side Puppeteer rendering, A4 format, Chinese language support |
| Interactive Web UI | Three-step flow: upload file → edit risks → preview & export card |
| CLI batch processing | Suitable for department-level batch processing of multiple files, supports JSON output |
| Degrade mode | Fully functional rule-only mode when no LLM key is configured |
| Error handling | Unified error codes, input validation, sensitive information filtering |

## Tech Stack

- **Language**: TypeScript / Node.js
- **Framework**: Express 5
- **Core**: Rule engine (splitting + classification + severity tagging) + optional LLM-assisted summarization
- **Rendering**: HTML cards (custom template engine, inline CSS, A4 print styles) + Puppeteer PDF export
- **Interface**: REST API (JSON) + CLI (commander) + Web UI (vanilla HTML/CSS/JS, no framework dependencies)
- **Configuration**: Custom dotenv-style config loading + runtime hot-reload
- **Logging**: pino structured logging
- **Testing**: vitest, 383+ unit and integration tests

## Scenarios

- **Department consultation**: Doctor shows the risk card on a tablet, explains item by item, patient checks off items to confirm understanding
- **Pre-operative signing**: Print the card and attach it to the medical record as proof of patient understanding and confirmation
- **Dispute tracing**: What the patient signed and which items were confirmed — all一目了然 (clear at a glance)
- **Training**: Use sample consent forms to practice risk communication skills
- **Batch processing**: Department uses CLI to batch process consent forms and export cards for archiving

## Project Structure

```
consent-clear/
├── src/
│   ├── parser/          # PDF/DOCX/TXT parsers (Facade pattern)
│   │   ├── index.ts     # Parser Facade — auto format detection and parsing
│   │   ├── pdf-parser.ts
│   │   ├── docx-parser.ts
│   │   ├── text-parser.ts
│   │   └── utils.ts     # Shared text processing utilities
│   ├── engine/          # Rule engine (no LLM dependency)
│   │   ├── index.ts     # Engine Facade — full processing pipeline
│   │   ├── splitter.ts  # Sentence-level risk item splitting
│   │   ├── classifier.ts# Risk category classification
│   │   ├── severity.ts  # Severity tagging
│   │   └── rules.ts     # Rule template definitions and extensions
│   ├── llm/             # LLM-assisted summarization
│   │   ├── index.ts     # LLM Facade — auto mode selection + caching
│   │   ├── client.ts    # OpenAI-compatible API client
│   │   ├── prompts.ts   # Prompt templates
│   │   └── fallback.ts  # Pure rule-based degrade mode
│   ├── renderer/        # Card rendering and PDF export
│   │   ├── index.ts     # Renderer Facade
│   │   ├── card.ts      # HTML card rendering (custom template engine)
│   │   ├── pdf.ts       # PDF export (Puppeteer)
│   │   └── templates/   # HTML card templates
│   ├── api/             # Express REST API
│   │   ├── index.ts     # Server entry point
│   │   ├── routes.ts    # Route definitions (5 endpoints)
│   │   └── middleware.ts# Error handling, input validation (Zod)
│   ├── cli/             # CLI command mode
│   │   └── index.ts     # Three subcommands (commander)
│   ├── types/
│   │   └── index.ts     # TypeScript type definitions
│   ├── config.ts        # Config management (.env + env vars + hot-reload)
│   └── logger.ts        # Structured logging (pino)
├── web/                 # Web frontend pages
│   ├── index.html       # Step 1: File upload
│   ├── analyze.html     # Step 2: Risk analysis & editing
│   └── card.html        # Step 3: Card preview & export
├── samples/             # Sample informed consent documents
│   ├── sample01_thyroidectomy.txt
│   ├── sample02_anesthesia.txt
│   ├── sample03_lung_biopsy.txt
│   └── __test_consent.txt
├── tests/               # Unit and integration tests
├── .env.example         # Environment config template
├── package.json
└── tsconfig.json
```

## Design Principles

- **Original text preserved**: Cards retain original text for reference; summaries do not add information not present in the original
- **Rule-first**: Core splitting and classification rely on deterministic rule engines; LLM is used only for optional plain-language summarization
- **Graceful degradation**: Automatically switches to rule-based templates when LLM is unavailable; functionality is not interrupted
- **Privacy & security**: All processing is done in server memory; files are not written to disk (except when the user explicitly exports)
- **Zero external dependency frontend**: Web UI uses vanilla HTML/CSS/JS, no React/Vue or other frameworks required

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
