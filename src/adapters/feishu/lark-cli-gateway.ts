import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type {
  InstalledSkillInfo,
  ToolExecutionRequest,
  ToolExecutionResult,
  ToolGateway,
  ToolGatewayStatus,
  ToolSpec,
} from "../../core/index.js";

const execFileAsync = promisify(execFile);

export const FEISHU_TOOL_SPECS: readonly ToolSpec[] = [
  // L1 Read tools
  {
    name: "feishu_doc_fetch",
    label: "读取飞书云文档 / Wiki",
    description: "读取指定飞书 Docx 或 Wiki URL/token 的 Markdown 正文与评论摘要",
    riskLevel: "L1_read",
    category: "doc",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_drive_search",
    label: "搜索飞书云空间",
    description: "按关键词搜索飞书云盘中的文档、表格、多维表格与幻灯片",
    riskLevel: "L1_read",
    category: "drive",
    supportsBotIdentity: false,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_wiki_spaces",
    label: "列出知识库空间",
    description: "查看当前身份可访问的飞书 Wiki 知识空间列表",
    riskLevel: "L1_read",
    category: "wiki",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_sheets_read",
    label: "读取电子表格",
    description: "读取飞书电子表格（Sheets）指定工作表或范围的数据",
    riskLevel: "L1_read",
    category: "sheets",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_base_tables",
    label: "查询多维表格结构",
    description: "列出飞书多维表格（Base）内的数据表清单",
    riskLevel: "L1_read",
    category: "base",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_base_records",
    label: "查询多维表格记录",
    description: "读取飞书多维表格（Base）指定数据表的记录",
    riskLevel: "L1_read",
    category: "base",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_whiteboard_read",
    label: "读取飞书画板节点",
    description: "导出飞书画板（流程图/架构图/思维导图）的节点结构",
    riskLevel: "L1_read",
    category: "whiteboard",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_calendar_agenda",
    label: "查看飞书日程",
    description: "查看指定日期范围的日程安排",
    riskLevel: "L1_read",
    category: "calendar",
    supportsBotIdentity: false,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_task_list",
    label: "查看飞书任务",
    description: "查询待办任务清单与状态",
    riskLevel: "L1_read",
    category: "task",
    supportsBotIdentity: false,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_contact_lookup",
    label: "查询通讯录姓名",
    description: "按 open_id 查询成员姓名与基本信息",
    riskLevel: "L1_read",
    category: "contact",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },

  // L2 Write tools (require confirmation card by default!)
  {
    name: "feishu_doc_create",
    label: "新建飞书云文档",
    description: "将 Markdown 内容创建为新的飞书云文档（Docx）",
    riskLevel: "L2_write",
    category: "doc",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_doc_append",
    label: "追加更新飞书云文档",
    description: "向已有飞书云文档或 Wiki 追加 Markdown 内容",
    riskLevel: "L2_write",
    category: "doc",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_sheets_write",
    label: "写入电子表格",
    description: "向飞书电子表格指定区域写入数据",
    riskLevel: "L2_write",
    category: "sheets",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_base_record_create",
    label: "新增多维表格记录",
    description: "向飞书多维表格新增一条事项/知识记录",
    riskLevel: "L2_write",
    category: "base",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_whiteboard_update",
    label: "更新飞书画板",
    description: "使用 Mermaid/DSL 更新飞书画板内容",
    riskLevel: "L2_write",
    category: "whiteboard",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
  {
    name: "feishu_task_create",
    label: "创建飞书待办任务",
    description: "在飞书任务中创建可跟进的待办任务",
    riskLevel: "L2_write",
    category: "task",
    supportsBotIdentity: true,
    supportsUserIdentity: true,
  },
];

export type ExecFileRunner = (
  binary: string,
  args: readonly string[],
  options: { readonly timeout: number; readonly maxBuffer: number; readonly env: NodeJS.ProcessEnv },
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

export interface LarkCliGatewayOptions {
  readonly binary?: string;
  readonly skillsDir?: string;
  readonly disableProxy?: boolean;
  readonly defaultTimeoutMs?: number;
  readonly runner?: ExecFileRunner;
}

function defaultRunner(
  binary: string,
  args: readonly string[],
  options: { readonly timeout: number; readonly maxBuffer: number; readonly env: NodeJS.ProcessEnv },
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  return execFileAsync(binary, [...args], {
    timeout: options.timeout,
    maxBuffer: options.maxBuffer,
    env: options.env,
  });
}

/**
 * Scans installed `lark-*` skills directory (read-only) to surface available Feishu skill metadata.
 */
export function scanInstalledLarkSkills(
  skillsDir = path.join(os.homedir(), ".agents", "skills"),
): InstalledSkillInfo[] {
  try {
    if (!fs.existsSync(skillsDir)) return [];
    const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
    const result: InstalledSkillInfo[] = [];
    for (const entry of entries) {
      if (!entry.name.startsWith("lark-")) continue;
      const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
      if (!fs.existsSync(skillFile)) continue;
      const raw = fs.readFileSync(skillFile, "utf8").slice(0, 1200);
      const descMatch = /^description:\s*"?([^"\n]+)"?/m.exec(raw);
      result.push({
        name: entry.name,
        description: descMatch?.[1]?.trim() ?? "Feishu skill",
      });
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function buildLarkCliArgv(request: ToolExecutionRequest): string[] {
  const id = request.identity;
  const a = request.args;
  const str = (key: string): string => {
    const v = a[key];
    return typeof v === "string" ? v.trim() : "";
  };

  switch (request.toolName) {
    case "feishu_doc_fetch": {
      const doc = str("doc");
      if (!doc) throw new Error("Missing required argument: doc");
      return ["docs", "+fetch", "--as", id, "--doc-format", "markdown", "--doc", doc];
    }
    case "feishu_drive_search": {
      const query = str("query");
      if (!query) throw new Error("Missing required argument: query");
      return ["drive", "+search", "--as", id, "--query", query];
    }
    case "feishu_wiki_spaces":
      return ["wiki", "spaces", "list", "--as", id];
    case "feishu_sheets_read": {
      const token = str("spreadsheetToken") || str("token");
      if (!token) throw new Error("Missing required argument: spreadsheetToken");
      const range = str("range");
      return [
        "sheets",
        "+read",
        "--as",
        id,
        "--spreadsheet-token",
        token,
        ...(range ? ["--range", range] : []),
      ];
    }
    case "feishu_base_tables": {
      const appToken = str("appToken") || str("token");
      if (!appToken) throw new Error("Missing required argument: appToken");
      return ["base", "+table-list", "--as", id, "--app-token", appToken];
    }
    case "feishu_base_records": {
      const appToken = str("appToken") || str("token");
      const tableId = str("tableId");
      if (!appToken || !tableId) {
        throw new Error("Missing required arguments: appToken and tableId");
      }
      return [
        "base",
        "+record-list",
        "--as",
        id,
        "--app-token",
        appToken,
        "--table-id",
        tableId,
      ];
    }
    case "feishu_whiteboard_read": {
      const wbId = str("whiteboardId") || str("token");
      if (!wbId) throw new Error("Missing required argument: whiteboardId");
      return ["whiteboard", "+export-nodes", "--as", id, "--whiteboard-id", wbId];
    }
    case "feishu_calendar_agenda":
      return ["calendar", "+agenda", "--as", id];
    case "feishu_task_list":
      return ["task", "+get-my-tasks", "--as", id];
    case "feishu_contact_lookup": {
      const openId = str("openId");
      if (!openId) throw new Error("Missing required argument: openId");
      return ["contact", "+user-get", "--as", id, "--open-id", openId];
    }
    case "feishu_doc_create": {
      const title = str("title");
      const markdown = str("markdown") || str("content");
      if (!title || !markdown) {
        throw new Error("Missing required arguments: title and markdown");
      }
      return ["docs", "+create", "--as", id, "--title", title, "--markdown", markdown];
    }
    case "feishu_doc_append": {
      const doc = str("doc");
      const markdown = str("markdown") || str("content");
      if (!doc || !markdown) {
        throw new Error("Missing required arguments: doc and markdown");
      }
      return [
        "docs",
        "+update",
        "--as",
        id,
        "--doc",
        doc,
        "--mode",
        "append",
        "--markdown",
        markdown,
      ];
    }
    case "feishu_sheets_write": {
      const token = str("spreadsheetToken") || str("token");
      const range = str("range");
      const valuesJson =
        typeof a.values === "string"
          ? a.values
          : JSON.stringify(a.values ?? []);
      if (!token || !range) {
        throw new Error("Missing required arguments: spreadsheetToken and range");
      }
      return [
        "sheets",
        "+write",
        "--as",
        id,
        "--spreadsheet-token",
        token,
        "--range",
        range,
        "--values",
        valuesJson,
      ];
    }
    case "feishu_base_record_create": {
      const appToken = str("appToken") || str("token");
      const tableId = str("tableId");
      const fieldsJson =
        typeof a.fields === "string"
          ? a.fields
          : JSON.stringify(a.fields ?? {});
      if (!appToken || !tableId) {
        throw new Error("Missing required arguments: appToken and tableId");
      }
      return [
        "base",
        "+record-create",
        "--as",
        id,
        "--app-token",
        appToken,
        "--table-id",
        tableId,
        "--fields",
        fieldsJson,
      ];
    }
    case "feishu_whiteboard_update": {
      const wbId = str("whiteboardId") || str("token");
      const dsl = str("dsl") || str("mermaid");
      if (!wbId || !dsl) {
        throw new Error("Missing required arguments: whiteboardId and dsl");
      }
      return [
        "whiteboard",
        "+update",
        "--as",
        id,
        "--whiteboard-id",
        wbId,
        "--dsl",
        dsl,
      ];
    }
    case "feishu_task_create": {
      const summary = str("summary") || str("title");
      if (!summary) throw new Error("Missing required argument: summary");
      const due = str("due");
      return [
        "task",
        "+create",
        "--as",
        id,
        "--summary",
        summary,
        ...(due ? ["--due", due] : []),
      ];
    }
    default:
      throw new Error(`Unsupported Feishu tool: ${request.toolName}`);
  }
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  const startIdx = trimmed.indexOf("{");
  if (startIdx < 0) return null;
  try {
    return JSON.parse(trimmed.slice(startIdx));
  } catch {
    return null;
  }
}

function extractTextExcerpt(toolName: string, parsed: unknown, rawStdout: string): string {
  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const data = obj.data as Record<string, unknown> | undefined;
    if (toolName === "feishu_doc_fetch") {
      const doc = data?.document as Record<string, unknown> | undefined;
      if (typeof doc?.content === "string") {
        return doc.content.slice(0, 6000);
      }
    }
    return JSON.stringify(data ?? obj, null, 2).slice(0, 4000);
  }
  return rawStdout.trim().slice(0, 4000);
}

/**
 * Parameterized `lark-cli` ToolGateway (execFile only — never invokes a shell).
 */
export class LarkCliToolGateway implements ToolGateway {
  private readonly binary: string;
  private readonly skillsDir: string | undefined;
  private readonly disableProxy: boolean;
  private readonly defaultTimeoutMs: number;
  private readonly runner: ExecFileRunner;

  constructor(options: LarkCliGatewayOptions = {}) {
    this.binary = options.binary ?? "lark-cli";
    this.skillsDir = options.skillsDir;
    this.disableProxy = options.disableProxy ?? true;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.runner = options.runner ?? defaultRunner;
  }

  listTools(): readonly ToolSpec[] {
    return FEISHU_TOOL_SPECS;
  }

  private buildEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    // Ensure HOME is always populated (minimal systemd units often omit HOME, preventing lark-cli from finding ~/.lark-cli/config.json).
    if (!env.HOME) {
      env.HOME = os.homedir();
    }
    if (this.disableProxy) {
      env.LARK_CLI_NO_PROXY = "1";
      env.LARK_CLI_NO_PROXY_WARN = "1";
      delete env.HTTP_PROXY;
      delete env.HTTPS_PROXY;
      delete env.http_proxy;
      delete env.https_proxy;
    }
    return env;
  }

  async getStatus(): Promise<ToolGatewayStatus> {
    const installedSkills = scanInstalledLarkSkills(this.skillsDir);
    try {
      const { stdout } = await this.runner(this.binary, ["--version"], {
        timeout: 5_000,
        maxBuffer: 256 * 1024,
        env: this.buildEnv(),
      });
      return {
        available: true,
        binary: this.binary,
        version: stdout.trim(),
        installedSkills,
      };
    } catch (err) {
      return {
        available: false,
        binary: this.binary,
        reason: err instanceof Error ? err.message : String(err),
        installedSkills,
      };
    }
  }

  async execute(request: ToolExecutionRequest): Promise<ToolExecutionResult> {
    let argv: string[];
    try {
      argv = buildLarkCliArgv(request);
    } catch (err) {
      return {
        ok: false,
        toolName: request.toolName,
        identityUsed: request.identity,
        summary: "工具参数校验失败",
        error: err instanceof Error ? err.message : String(err),
      };
    }

    try {
      const { stdout } = await this.runner(this.binary, argv, {
        timeout: request.timeoutMs ?? this.defaultTimeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        env: this.buildEnv(),
      });
      const parsed = tryParseJson(stdout);
      const parsedObj =
        parsed && typeof parsed === "object"
          ? (parsed as Record<string, unknown>)
          : null;

      if (parsedObj && parsedObj.ok === false) {
        const errObj = parsedObj.error as Record<string, unknown> | undefined;
        const errMsg =
          typeof errObj?.message === "string"
            ? errObj.message
            : "lark-cli returned ok=false";
        return {
          ok: false,
          toolName: request.toolName,
          identityUsed: request.identity,
          summary: `调用 ${request.toolName} (${request.identity}) 失败`,
          error: errMsg,
          ...(typeof errObj?.hint === "string"
            ? { degradedReason: errObj.hint }
            : {}),
        };
      }

      const textExcerpt = extractTextExcerpt(request.toolName, parsed, stdout);
      return {
        ok: true,
        toolName: request.toolName,
        identityUsed: request.identity,
        summary: `已通过 ${request.identity} 身份完成 ${request.toolName}`,
        data: parsedObj?.data ?? parsed ?? stdout.trim(),
        textExcerpt,
      };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      const parsedErr = typeof e.stdout === "string" ? tryParseJson(e.stdout) : null;
      const errDetail =
        parsedErr && typeof parsedErr === "object"
          ? JSON.stringify(
              (parsedErr as Record<string, unknown>).error ?? parsedErr,
            )
          : e.stderr?.trim() || e.message || String(err);

      return {
        ok: false,
        toolName: request.toolName,
        identityUsed: request.identity,
        summary: `调用 ${request.toolName} (${request.identity}) 受限或失败`,
        error: errDetail.slice(0, 600),
      };
    }
  }
}

/**
 * Extracts Feishu Docx / Wiki URLs from message text for automatic L1 read enrichment.
 */
export function extractFeishuDocUrls(text: string): string[] {
  const matches = text.match(
    /https?:\/\/[A-Za-z0-9.-]+\.(?:feishu\.cn|larksuite\.com|larkoffice\.com)\/(?:docx|wiki)\/[A-Za-z0-9]+/g,
  );
  return matches ? [...new Set(matches)].slice(0, 3) : [];
}
