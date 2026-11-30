/**
 * Zero-CDN, self-contained HTML/CSS/JS single-page Web Console for Tars:
 * - Multi-Dimensional Structured Wiki (5 orthogonal tree views + rich Wiki page reader/editor + 1-click Publish to Feishu Doc)
 * - Interactive Force-Directed Knowledge Graph (supersedes & conflict lineage)
 * - Chat-Perspective Simulator & Aggregated Member Profiles (evidence-level permission verification)
 * - Feishu Skills & L2 Approval Workbench (lark-cli status, installed lark-* skills, L1/L2 tools, pending confirmations)
 * - Live Decision Traces, Correction Feedback Export, & Full Markdown Export
 */
export function renderWebConsoleHtml(options?: {
  readonly botName?: string;
  readonly requiresAuth?: boolean;
}): string {
  const botName = (options?.botName ?? "Tars").replace(/[<>&"]/g, "");
  const requiresAuth = Boolean(options?.requiresAuth);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='2' y='2' width='60' height='60' rx='14' fill='%23050914' stroke='%231E3A5F' stroke-width='2'/%3E%3Ccircle cx='32' cy='32' r='25' fill='none' stroke='%2338BDF8' stroke-opacity='0.25' stroke-width='1'/%3E%3Cline x1='15' y1='26.8' x2='49' y2='26.8' stroke='%2322D3EE' stroke-width='1.5'/%3E%3Cline x1='32' y1='21' x2='32' y2='50' stroke='%2322D3EE' stroke-width='2'/%3E%3Cpolygon points='15,16 31,16 31,17.5 27.5,21 31,24.5 31,26 15,26 14,25 14,17' fill='%232A3548' stroke='%237DD3FC' stroke-width='0.9'/%3E%3Cpolygon points='33,16 49,16 50,17 50,25 49,26 33,26 33,24.5 36.5,21 33,17.5' fill='%232A3548' stroke='%237DD3FC' stroke-width='0.9'/%3E%3Cpolygon points='26.5,28 31,28 31,50 27.5,50 26.5,49' fill='%231E2738' stroke='%2360A5FA' stroke-width='0.9'/%3E%3Cpolygon points='33,28 37.5,28 37.5,49 36.5,50 33,50' fill='%231E2738' stroke='%2360A5FA' stroke-width='0.9'/%3E%3Ccircle cx='32' cy='21' r='2.3' fill='%2322D3EE'/%3E%3Ccircle cx='32' cy='21' r='1' fill='%23FFFFFF'/%3E%3C/svg%3E" />
<title>${botName} · 结构化 Wiki 与认知治理控制台</title>
<style>
  :root {
    --bg: #0b1020;
    --panel: #12192e;
    --panel-2: #18223d;
    --panel-hover: #1e2b4d;
    --border: #253358;
    --text: #e6ecff;
    --muted: #8ea0c9;
    --accent: #5b8cff;
    --accent-2: #34d399;
    --warn: #fbbf24;
    --danger: #f87171;
    --purple: #a78bfa;
    --matter: #f59e0b;
    --person: #38bdf8;
    --decision: #a78bfa;
    --knowledge: #34d399;
    --system: #fb7185;
    --chat: #94a3b8;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: var(--bg);
    color: var(--text);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 18px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    gap: 12px;
    flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 15px; }
  .brand-badge {
    background: linear-gradient(135deg, #5b8cff, #8b5cf6);
    color: #fff;
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 12px;
    letter-spacing: 0.4px;
  }
  .tabs { display: flex; gap: 4px; flex-wrap: wrap; }
  .tab {
    background: transparent;
    border: 1px solid transparent;
    color: var(--muted);
    padding: 6px 12px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
  }
  .tab.active {
    background: var(--panel-2);
    border-color: var(--border);
    color: var(--text);
  }
  .stats-bar { display: flex; gap: 12px; font-size: 12px; color: var(--muted); align-items: center; }
  .stats-bar strong { color: var(--text); }
  main { flex: 1; display: flex; overflow: hidden; }
  .view { display: none; width: 100%; height: 100%; overflow: hidden; }
  .view.active { display: flex; }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 16px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    align-items: center;
  }
  input, select, textarea {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 13px;
    font-family: inherit;
  }
  button.btn {
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 5px 11px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 12px;
  }
  button.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.btn.success { border-color: rgba(52,211,153,0.45); color: var(--accent-2); }
  button.btn.warn { border-color: rgba(251,191,36,0.45); color: var(--warn); }
  button.btn.danger { border-color: rgba(248,113,113,0.4); color: var(--danger); }
  button.btn:hover { opacity: 0.92; }

  /* Structured Wiki Layout */
  .wiki-shell { display: flex; width: 100%; height: 100%; overflow: hidden; }
  .wiki-sidebar {
    width: 320px;
    min-width: 260px;
    background: var(--panel);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .wiki-sidebar-top {
    padding: 12px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .dim-switcher {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .dim-btn {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--muted);
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 11px;
    cursor: pointer;
  }
  .dim-btn.active {
    background: rgba(91,140,255,0.2);
    border-color: var(--accent);
    color: #dbeafe;
    font-weight: 600;
  }
  .wiki-tree {
    flex: 1;
    overflow-y: auto;
    padding: 8px 10px 18px 10px;
  }
  .tree-group { margin-bottom: 6px; }
  .tree-group summary {
    cursor: pointer;
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    color: #cbd5f5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
  }
  .tree-group summary:hover { background: var(--panel-2); }
  .tree-count {
    font-size: 11px;
    color: var(--muted);
    background: var(--bg);
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
  }
  .tree-children {
    padding-left: 10px;
    margin-top: 2px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tree-subgroup summary {
    font-weight: 500;
    color: var(--muted);
    font-size: 12px;
    padding: 4px 8px;
  }
  .tree-item {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 8px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 12.5px;
    color: #dbe6ff;
    border: 1px solid transparent;
  }
  .tree-item:hover { background: var(--panel-2); }
  .tree-item.active {
    background: rgba(91,140,255,0.18);
    border-color: rgba(91,140,255,0.5);
    color: #fff;
    font-weight: 600;
  }
  .tree-item-title {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .status-dot.verified { background: var(--accent-2); }
  .status-dot.unverified { background: var(--warn); }
  .status-dot.disputed { background: var(--danger); }
  .status-dot.superseded, .status-dot.archived { background: #64748b; }

  .wiki-reader-wrap {
    flex: 1;
    overflow-y: auto;
    padding: 24px 32px;
    background: var(--bg);
  }
  .wiki-article {
    max-width: 880px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .wiki-breadcrumb {
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .wiki-title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    flex-wrap: wrap;
  }
  .wiki-title {
    margin: 0;
    font-size: 24px;
    line-height: 1.3;
    letter-spacing: -0.2px;
  }
  .wiki-body {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px 22px;
    font-size: 14px;
    line-height: 1.75;
    color: #dbe6ff;
  }
  .wiki-body h1, .wiki-body h2, .wiki-body h3 { margin: 14px 0 8px 0; color: #fff; }
  .wiki-body p { margin: 0 0 10px 0; }
  .wiki-body ul { margin: 6px 0 12px 0; padding-left: 20px; }
  .wiki-body code {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 4px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12.5px;
  }
  .wiki-body pre {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 12px;
    border-radius: 8px;
    overflow-x: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12.5px;
  }
  .wiki-link {
    color: #93c5fd;
    background: rgba(91,140,255,0.14);
    border: 1px solid rgba(91,140,255,0.35);
    padding: 1px 6px;
    border-radius: 4px;
    cursor: pointer;
    text-decoration: none;
    font-size: 12.5px;
  }
  .wiki-link:hover { background: rgba(91,140,255,0.28); }
  .wiki-section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .wiki-section h4 { margin: 0; font-size: 13px; color: var(--muted); font-weight: 600; }

  /* Graph & shared components */
  .graph-layout { display: flex; flex-direction: column; width: 100%; height: 100%; }
  .graph-body { flex: 1; display: flex; overflow: hidden; position: relative; }
  .graph-canvas-wrap { flex: 1; position: relative; overflow: hidden; background: radial-gradient(circle at 30% 20%, #131d39 0%, #0b1020 75%); }
  svg#graphSvg { width: 100%; height: 100%; display: block; cursor: grab; }
  .legend {
    position: absolute; left: 14px; bottom: 14px;
    background: rgba(18, 25, 46, 0.92);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px 12px;
    display: flex; gap: 12px; font-size: 12px; color: var(--muted); flex-wrap: wrap;
  }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }
  .inspector {
    width: 350px;
    background: var(--panel);
    border-left: 1px solid var(--border);
    padding: 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .inspector h3 { margin: 0; font-size: 15px; }
  .pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .pill.shared, .pill.verified, .pill.active, .pill.executed, .pill.L1_read { color: var(--accent-2); border-color: rgba(52,211,153,0.4); }
  .pill.chat, .pill.unverified, .pill.needs_review, .pill.awaiting, .pill.L2_write { color: var(--warn); border-color: rgba(251,191,36,0.4); }
  .pill.disputed, .pill.failed { color: var(--danger); border-color: rgba(248,113,113,0.5); }
  .pill.superseded, .pill.archived, .pill.cancelled, .pill.expired { color: #94a3b8; border-color: #475569; }
  .pill.ktype { color: #c4b5fd; border-color: rgba(167,139,250,0.45); }

  .scroll-pane { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 14px; }
  .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px; }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .kpi-num { font-size: 22px; font-weight: 700; margin-top: 4px; }
  .kpi-lbl { font-size: 12px; color: var(--muted); }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card.disputed-card { border-color: rgba(248,113,113,0.55); }
  .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .card-title { font-weight: 600; font-size: 14px; }
  .card-content { font-size: 13px; color: #cbd5f5; line-height: 1.55; white-space: pre-wrap; }
  .cond-box {
    font-size: 12.5px; color: #fde68a; background: rgba(251,191,36,0.08);
    border-left: 3px solid var(--warn); padding: 8px 12px; border-radius: 6px;
  }
  .alert-box {
    font-size: 13px; color: #fecaca; background: rgba(248,113,113,0.1);
    border: 1px solid rgba(248,113,113,0.4); padding: 10px 14px; border-radius: 8px;
  }
  .notice-box {
    font-size: 12.5px; color: #bfdbfe; background: rgba(91,140,255,0.1);
    border: 1px solid rgba(91,140,255,0.35); padding: 10px 14px; border-radius: 8px;
  }
  .ev-quote { padding: 8px 10px; background: var(--bg); border-radius: 6px; border: 1px solid var(--border); color: #dbeafe; font-size: 12.5px; }
  .card-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11.5px; color: var(--muted); align-items: center; }
  .card-actions { display: flex; gap: 6px; margin-top: 4px; flex-wrap: wrap; }

  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; background: var(--panel); position: sticky; top: 0; }
  pre.md-preview {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 18px;
    white-space: pre-wrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13px;
    line-height: 1.6;
    color: #dbe6ff;
    margin: 0;
  }
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(4, 7, 15, 0.72);
    display: none; align-items: center; justify-content: center; z-index: 50;
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 18px;
    width: 520px;
    max-width: 92vw;
    max-height: 90vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .modal label { font-size: 12px; color: var(--muted); display: flex; flex-direction: column; gap: 4px; }
  .empty { color: var(--muted); font-size: 13px; padding: 20px; text-align: center; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <svg width="28" height="28" viewBox="0 0 64 64" fill="none" aria-label="Tars Logo" style="flex-shrink:0">
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#050914" stroke="#1E3A5F" stroke-width="2"/>
      <circle cx="32" cy="32" r="24" stroke="#38BDF8" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="18 6"/>
      <line x1="15" y1="26.8" x2="49" y2="26.8" stroke="#22D3EE" stroke-width="1.4" stroke-opacity="0.9"/>
      <line x1="32" y1="21" x2="32" y2="50" stroke="#22D3EE" stroke-width="1.8"/>
      <polygon points="15,16 31,16 31,17.5 27.5,21 31,24.5 31,26 15,26 14,25 14,17" fill="#2A3548" stroke="#7DD3FC" stroke-opacity="0.7" stroke-width="0.9"/>
      <polygon points="33,16 49,16 50,17 50,25 49,26 33,26 33,24.5 36.5,21 33,17.5" fill="#2A3548" stroke="#7DD3FC" stroke-opacity="0.7" stroke-width="0.9"/>
      <polygon points="26.5,28 31,28 31,50 27.5,50 26.5,49" fill="#1E2738" stroke="#60A5FA" stroke-opacity="0.7" stroke-width="0.9"/>
      <polygon points="33,28 37.5,28 37.5,49 36.5,50 33,50" fill="#1E2738" stroke="#60A5FA" stroke-opacity="0.7" stroke-width="0.9"/>
      <circle cx="32" cy="21" r="2.3" fill="#22D3EE"/>
      <circle cx="32" cy="21" r="1" fill="#FFFFFF"/>
    </svg>
    <span class="brand-badge">TARS</span>
    <span id="botTitle">${botName} · 结构化 Wiki 与认知治理控制台</span>
  </div>
  <div class="tabs">
    <button class="tab active" data-tab="wiki-tree">结构化 Wiki</button>
    <button class="tab" data-tab="graph">关系图谱</button>
    <button class="tab" data-tab="simulator">群视角 &amp; 成员画像</button>
    <button class="tab" data-tab="tools">飞书技能 &amp; L2 审批</button>
    <button class="tab" data-tab="traces">决策轨迹</button>
    <button class="tab" data-tab="wiki-md">Markdown 导出</button>
  </div>
  <div class="stats-bar">
    <span>实体 <strong id="statEntities">0</strong></span>
    <span>知识 <strong id="statMemories">0</strong></span>
    <span>争议 <strong id="statDisputed" style="color:var(--danger)">0</strong></span>
    <span>纠偏 <strong id="statCorrections">0</strong></span>
    <button class="btn" id="btnRefresh">刷新</button>
    ${requiresAuth ? '<button class="btn" id="btnChangeToken">🔑 令牌</button>' : ""}
  </div>
</header>

<main>
  <!-- Tab 1: Multi-Dimensional Structured Wiki -->
  <section id="view-wiki-tree" class="view active">
    <div class="wiki-shell">
      <aside class="wiki-sidebar">
        <div class="wiki-sidebar-top">
          <div style="display:flex;gap:6px">
            <input id="wikiSearch" placeholder="搜索 Wiki 标题、内容、主题…" style="flex:1;min-width:0" />
            <button class="btn primary" id="btnNewMemory">+ 新建</button>
          </div>
          <div class="dim-switcher" id="dimSwitcher">
            <button class="dim-btn active" data-dim="ktype">3+2 分类</button>
            <button class="dim-btn" data-dim="scope">空间 × 群聊</button>
            <button class="dim-btn" data-dim="topic">动态主题</button>
            <button class="dim-btn" data-dim="matter">事项与系统</button>
            <button class="dim-btn" data-dim="governance">治理状态</button>
          </div>
        </div>
        <div class="wiki-tree" id="wikiTree"></div>
      </aside>
      <div class="wiki-reader-wrap">
        <div class="wiki-article" id="wikiReader">
          <div class="empty">正在加载知识库…</div>
        </div>
      </div>
    </div>
  </section>

  <!-- Tab 2: Interactive Knowledge Graph -->
  <section id="view-graph" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <input id="graphQuery" placeholder="搜索实体/事项/成员…" style="width:190px" />
        <select id="graphKind">
          <option value="">全部实体类型</option>
          <option value="matter">事项 (matter)</option>
          <option value="person">成员 (person)</option>
          <option value="decision">决策 (decision)</option>
          <option value="knowledge">知识 (knowledge)</option>
          <option value="system">系统 (system)</option>
          <option value="chat">群聊 (chat)</option>
        </select>
        <select id="graphVis">
          <option value="">全部可见性</option>
          <option value="shared">共享空间 (shared)</option>
          <option value="chat">仅本群私密 (chat)</option>
        </select>
        <select id="graphSpace"><option value="">全部共享空间</option></select>
        <label style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer">
          <input type="checkbox" id="graphHideRawIds" checked />隐藏未解析ID
        </label>
        <button class="btn" id="btnZoomIn">放大 +</button>
        <button class="btn" id="btnZoomOut">缩小 -</button>
        <button class="btn" id="btnZoomReset">重置视角</button>
        <button class="btn primary" id="btnNewEntity">+ 新增实体</button>
      </div>
      <div class="graph-body">
        <div class="graph-canvas-wrap">
          <svg id="graphSvg"></svg>
          <div class="legend">
            <span><i class="dot" style="background:var(--matter)"></i>事项</span>
            <span><i class="dot" style="background:var(--person)"></i>成员</span>
            <span><i class="dot" style="background:var(--decision)"></i>决策</span>
            <span><i class="dot" style="background:var(--knowledge)"></i>知识</span>
            <span><i class="dot" style="background:var(--system)"></i>系统</span>
            <span><i class="dot" style="background:var(--chat)"></i>群聊</span>
            <span style="color:var(--danger)">--- 冲突边</span>
            <span style="color:var(--purple)">── 取代链</span>
          </div>
        </div>
        <aside class="inspector" id="inspector">
          <h3>节点详情</h3>
          <div class="empty">点击左侧图谱中的任意节点，查看它的跨群关系、关联知识与双状态。</div>
        </aside>
      </div>
    </div>
  </section>

  <!-- Tab 3: Chat-Perspective Simulator & Member Profiles -->
  <section id="view-simulator" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:12px;color:var(--muted)">模拟指定群聊视角（校验依据级来源权限继承、盲区声明与成员聚合画像）：</span>
        <select id="simChat"></select>
        <input id="simQuery" placeholder="可选关键词过滤…" style="width:180px" />
        <button class="btn primary" id="btnRunSim">预览该群结果包</button>
      </div>
      <div class="scroll-pane" id="simPane">
        <div class="empty">选择一个群后点击「预览该群结果包」。</div>
      </div>
    </div>
  </section>

  <!-- Tab 4: Feishu Skills & L2 Approval Workbench -->
  <section id="view-tools" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:12px;color:var(--muted)">飞书全套技能网关（混合身份方案 3：群聊强制 <code>--as bot</code>，私聊特权管理员与控制台可选 <code>--as user</code>；L2 写操作默认卡片确认）</span>
        <button class="btn" id="btnRefreshTools">刷新工具状态</button>
      </div>
      <div class="scroll-pane" id="toolsPane">
        <div class="empty">正在检测 lark-cli 与已安装飞书技能…</div>
      </div>
    </div>
  </section>

  <!-- Tab 5: Traces & Corrections -->
  <section id="view-traces" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:13px;color:var(--muted)">最近自主介入判断（Act / Observe / Ignore）与策略闸门裁决</span>
        <button class="btn" id="btnDownloadCorr">导出人工纠偏样本 (JSONL)</button>
      </div>
      <div class="scroll-pane">
        <table>
          <thead>
            <tr>
              <th>时间</th>
              <th>群聊 / 话题</th>
              <th>初筛</th>
              <th>最终决策</th>
              <th>理由摘要</th>
              <th>策略闸门 &amp; 执行</th>
            </tr>
          </thead>
          <tbody id="tracesBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- Tab 6: Markdown Wiki Export -->
  <section id="view-wiki-md" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <button class="btn primary" id="btnCopyMd">复制 Markdown</button>
        <button class="btn" id="btnDownloadMd">下载 .md 文档</button>
        <button class="btn success" id="btnPublishFullMd">📤 一键发布整库到飞书云文档</button>
        <span style="font-size:12px;color:var(--muted)">含 Mermaid 图谱、Know-what/Why/How 分类、双状态、原文依据与版本演进链</span>
      </div>
      <div class="scroll-pane">
        <pre class="md-preview" id="mdPreview">加载中…</pre>
      </div>
    </div>
  </section>
</main>

<div class="modal-backdrop" id="modalBackdrop">
  <div class="modal" id="modalContent"></div>
</div>

<script>
const REQUIRES_AUTH = ${requiresAuth ? "true" : "false"};
function normalizeTokenInput(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/^export\\s+/i, "").replace(/^TARS_WEB_TOKEN\\s*=\\s*/i, "").replace(/^Bearer\\s+/i, "");
  s = s.replace(/^["']|["']$/g, "").trim();
  return s;
}
(function absorbUrlToken() {
  try {
    const u = new URL(window.location.href);
    const t = u.searchParams.get("token");
    if (t) {
      const cleaned = normalizeTokenInput(t);
      if (cleaned) localStorage.setItem("tars_web_token", cleaned);
      u.searchParams.delete("token");
      window.history.replaceState({}, "", u.pathname + u.search + u.hash);
    }
  } catch {}
})();
let authToken = normalizeTokenInput(localStorage.getItem("tars_web_token") || "");
let pendingAuthPromise = null;
let graphData = { entities: [], relations: [], memories: [], memoryRelations: [] };
let overviewData = null;
let toolsData = null;
let selectedEntityId = null;
let selectedMemoryId = null;
let currentWikiDim = "ktype";

const COLORS = {
  matter: "#f59e0b",
  person: "#38bdf8",
  decision: "#a78bfa",
  knowledge: "#34d399",
  system: "#fb7185",
  chat: "#94a3b8",
};

const KTYPE_LABELS = {
  know_what: "Know-what · 事实 / 口径 / 决策 / 承诺",
  know_why: "Know-why · 原理 / 机制 / 归因",
  know_how: "Know-how · 方法 / SOP / 避坑",
};

const SECONDARY_LABELS = {
  decision: "决策",
  commitment: "承诺与跟进",
  terminology: "口径与术语",
  policy_rule: "规则与约束",
  fact: "事实结论",
  root_cause: "根因归因",
  architecture_rationale: "架构设计理由",
  tradeoff: "权衡取舍",
  sop: "操作手册 / SOP",
  troubleshooting: "排查步骤",
  pitfall: "避坑经验",
};

function requestAuthToken(errMsg) {
  if (pendingAuthPromise) return pendingAuthPromise;
  pendingAuthPromise = new Promise((resolve) => {
    openModal(
      '<h3>🔑 登录 Tars 团队控制台</h3>' +
      '<div class="card-meta">请输入服务器 <code>/opt/tars/.env</code> 中的 <code>TARS_WEB_TOKEN</code>（直接粘贴整行 <code>TARS_WEB_TOKEN=...</code> 也会自动识别）。</div>' +
      '<label>访问令牌<input id="authTokenInput" type="password" autocomplete="current-password" placeholder="粘贴访问令牌…" value="' + esc(authToken) + '" /></label>' +
      '<div id="authErrBox" style="color:var(--danger);font-size:12px;min-height:16px">' + esc(errMsg || "") + '</div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px">' +
        '<button class="btn" id="btnToggleTokenVis">显示/隐藏</button>' +
        '<button class="btn primary" id="btnAuthSubmit">验证并进入</button>' +
      '</div>'
    );
    const input = document.getElementById("authTokenInput");
    const errBox = document.getElementById("authErrBox");
    const submitBtn = document.getElementById("btnAuthSubmit");
    const toggleBtn = document.getElementById("btnToggleTokenVis");
    setTimeout(() => { input.focus(); input.select(); }, 30);

    toggleBtn.onclick = () => {
      input.type = input.type === "password" ? "text" : "password";
    };

    const doSubmit = async () => {
      const candidate = normalizeTokenInput(input.value);
      if (!candidate) {
        errBox.textContent = "请输入访问令牌";
        return;
      }
      submitBtn.disabled = true;
      errBox.style.color = "var(--muted)";
      errBox.textContent = "正在验证令牌…";
      try {
        const probe = await fetch("/api/overview", {
          headers: { authorization: "Bearer " + candidate },
        });
        if (probe.ok) {
          authToken = candidate;
          localStorage.setItem("tars_web_token", authToken);
          closeModal();
          pendingAuthPromise = null;
          resolve(authToken);
        } else {
          errBox.style.color = "var(--danger)";
          errBox.textContent = "❌ 令牌校验未通过（HTTP " + probe.status + "），请核对后重试";
          submitBtn.disabled = false;
        }
      } catch (e) {
        errBox.style.color = "var(--danger)";
        errBox.textContent = "❌ 网络异常：" + (e.message || e);
        submitBtn.disabled = false;
      }
    };

    submitBtn.onclick = doSubmit;
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doSubmit();
      }
    };
  });
  return pendingAuthPromise;
}

async function api(url, opts = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
  if (authToken) headers["authorization"] = "Bearer " + authToken;
  const res = await fetch(url, Object.assign({}, opts, { headers }));
  if (res.status === 401) {
    authToken = "";
    localStorage.removeItem("tars_web_token");
    await requestAuthToken("当前访问令牌缺失或已失效，请重新输入");
    return api(url, opts);
  }
  if (!res.ok) throw new Error(await res.text());
  const ct = res.headers.get("content-type") || "";
  return ct.includes("application/json") ? res.json() : res.text();
}

function fmtTime(ms) { return new Date(ms).toLocaleString("zh-CN", { hour12: false }); }
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function switchTab(target) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.getAttribute("data-tab") === target));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + target));
  if (target === "graph") renderGraph();
  if (target === "simulator") runSimulator();
  if (target === "tools") loadToolsPanel();
}

function chatDisplayName(chatId) {
  const found = (overviewData?.chats || []).find((c) => c.chatId === chatId);
  return found ? found.name : chatId;
}

function renderMarkdownLite(raw) {
  const text = String(raw || "");
  const lines = text.split("\\n");
  let html = "";
  let inCode = false;
  let inList = false;
  for (const line of lines) {
    if (line.trim().startsWith("\`\`\`")) {
      if (inList) { html += "</ul>"; inList = false; }
      html += inCode ? "</code></pre>" : "<pre><code>";
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      html += esc(line) + "\\n";
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) { html += "</ul>"; inList = false; }
      continue;
    }
    let formatted = esc(trimmed)
      .replace(/\\[\\[([^\\]]+)\\]\\]/g, (_, name) => '<a class="wiki-link" data-jump-entity="' + name + '">[[' + name + ']]</a>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
      .replace(/\`([^\`]+)\`/g, "<code>$1</code>");
    if (trimmed.startsWith("### ")) {
      if (inList) { html += "</ul>"; inList = false; }
      html += "<h3>" + formatted.slice(4) + "</h3>";
    } else if (trimmed.startsWith("## ")) {
      if (inList) { html += "</ul>"; inList = false; }
      html += "<h2>" + formatted.slice(3) + "</h2>";
    } else if (trimmed.startsWith("# ")) {
      if (inList) { html += "</ul>"; inList = false; }
      html += "<h1>" + formatted.slice(2) + "</h1>";
    } else if (/^[-*•]\\s+/.test(trimmed)) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += "<li>" + formatted.replace(/^[-*•]\\s+/, "") + "</li>";
    } else {
      if (inList) { html += "</ul>"; inList = false; }
      html += "<p>" + formatted + "</p>";
    }
  }
  if (inList) html += "</ul>";
  if (inCode) html += "</code></pre>";
  return html || "<p>-</p>";
}

function buildWikiTreeGroups(memories, dim) {
  const entById = new Map((graphData.entities || []).map((e) => [e.entityId, e]));
  const groups = new Map();

  function add(groupKey, subKey, mem) {
    if (!groups.has(groupKey)) groups.set(groupKey, { label: groupKey, subgroups: new Map(), items: [] });
    const g = groups.get(groupKey);
    if (subKey) {
      if (!g.subgroups.has(subKey)) g.subgroups.set(subKey, []);
      g.subgroups.get(subKey).push(mem);
    } else {
      g.items.push(mem);
    }
  }

  for (const m of memories) {
    if (dim === "ktype") {
      const kLabel = KTYPE_LABELS[m.knowledgeType || "know_what"] || "Know-what";
      const sLabel = m.secondaryType ? (SECONDARY_LABELS[m.secondaryType] || m.secondaryType) : "常规知识";
      add(kLabel, sLabel, m);
    } else if (dim === "scope") {
      if (m.visibility === "shared") {
        add("🌐 共享空间 · " + (m.spaceId || "default"), "来源群：" + chatDisplayName(m.originChatId), m);
      } else {
        add("🔒 群内私密 · " + chatDisplayName(m.originChatId), null, m);
      }
    } else if (dim === "topic") {
      const topics = (m.topics && m.topics.length > 0) ? m.topics : ["未归类主题"];
      for (const t of topics) add("# " + t, null, m);
    } else if (dim === "matter") {
      const linked = (m.entityIds || []).map((id) => entById.get(id)).filter(Boolean);
      if (linked.length === 0) {
        add("📄 未关联实体", null, m);
      } else {
        for (const e of linked) {
          add("[" + e.kind + "] " + e.canonicalName, null, m);
        }
      }
    } else if (dim === "governance") {
      if (m.trustState === "disputed" && m.lifecycleState === "active") {
        add("⚠️ 有争议待裁决 (disputed)", null, m);
      } else if (m.lifecycleState === "needs_review" || m.trustState === "unverified") {
        add("⏳ 待验证 / 待复核", null, m);
      } else if (m.lifecycleState === "active" && m.trustState === "verified") {
        add("✅ 已验证生效中", null, m);
      } else {
        add("🗂 已取代 / 已归档", null, m);
      }
    }
  }

  return [...groups.values()];
}

function renderWikiTree() {
  const q = document.getElementById("wikiSearch").value.trim().toLowerCase();
  const list = (graphData.memories || []).filter((m) => {
    if (!q) return true;
    const hay = (m.title + " " + m.content + " " + (m.conditions || "") + " " + (m.topics || []).join(" ")).toLowerCase();
    return hay.includes(q);
  });

  const treeEl = document.getElementById("wikiTree");
  if (list.length === 0) {
    treeEl.innerHTML = '<div class="empty">暂无匹配的知识页。<br/>在飞书群里开展讨论或点击右上角「+ 新建」。</div>';
    renderWikiReader();
    return;
  }

  const groups = buildWikiTreeGroups(list, currentWikiDim);
  const renderItem = (m) => {
    const dotCls = m.lifecycleState !== "active" ? m.lifecycleState : m.trustState;
    return '<div class="tree-item ' + (m.memoryId === selectedMemoryId ? "active" : "") + '" data-mem-id="' + esc(m.memoryId) + '">' +
      '<span class="status-dot ' + esc(dotCls) + '" title="' + esc(m.trustState + " / " + m.lifecycleState) + '"></span>' +
      '<span class="tree-item-title">' + (m.pinned ? "📌 " : "") + esc(m.title) + '</span>' +
    '</div>';
  };

  treeEl.innerHTML =
    '<div class="tree-item ' + (!selectedMemoryId ? "active" : "") + '" data-mem-id="__home__" style="margin-bottom:8px;color:#93c5fd">' +
      '<span>🏠</span><span class="tree-item-title">Wiki 总览首页</span>' +
      '<span class="tree-count">' + list.length + '</span>' +
    '</div>' +
    groups.map((g) => {
      const subCount = [...g.subgroups.values()].reduce((acc, arr) => acc + arr.length, 0);
      const total = g.items.length + subCount;
      const subHtml = [...g.subgroups.entries()].map(([subName, arr]) =>
        '<details class="tree-subgroup" open><summary>' + esc(subName) + ' (' + arr.length + ')</summary><div class="tree-children">' +
          arr.map(renderItem).join("") +
        '</div></details>'
      ).join("");
      return '<details class="tree-group" open>' +
        '<summary><span>' + esc(g.label) + '</span><span class="tree-count">' + total + '</span></summary>' +
        '<div class="tree-children">' + g.items.map(renderItem).join("") + subHtml + '</div>' +
      '</details>';
    }).join("");

  treeEl.querySelectorAll("[data-mem-id]").forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute("data-mem-id");
      selectedMemoryId = id === "__home__" ? null : id;
      renderWikiTree();
      renderWikiReader();
    };
  });
}

function renderWikiReader() {
  const reader = document.getElementById("wikiReader");
  const memories = graphData.memories || [];
  const entById = new Map((graphData.entities || []).map((e) => [e.entityId, e]));
  const memById = new Map(memories.map((m) => [m.memoryId, m]));

  const mem = selectedMemoryId ? memById.get(selectedMemoryId) : null;
  if (!mem) {
    const activeCount = memories.filter((m) => m.lifecycleState === "active").length;
    const kw = memories.filter((m) => (m.knowledgeType || "know_what") === "know_what").length;
    const ky = memories.filter((m) => m.knowledgeType === "know_why").length;
    const kh = memories.filter((m) => m.knowledgeType === "know_how").length;
    const disputed = memories.filter((m) => m.trustState === "disputed" && m.lifecycleState === "active");
    const recent = [...memories].sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 8);

    reader.innerHTML =
      '<div class="wiki-breadcrumb"><span>🏠 结构化 Wiki</span><span>/</span><span>团队知识总览</span></div>' +
      '<div class="wiki-title-row"><h1 class="wiki-title">' + esc(overviewData?.botName || "Tars") + ' 团队结构化知识库</h1>' +
        '<div style="display:flex;gap:8px"><button class="btn primary" id="homeNewMem">+ 新建知识页</button><button class="btn" id="homeGoTools">从飞书文档导入</button></div>' +
      '</div>' +
      '<div class="notice-box">知识库以「原子知识单元」为基础存储，左侧支持在 <strong>3+2 分类 / 空间×群聊 / 动态主题 / 事项与系统 / 治理状态</strong> 5 个正交维度之间一键切换树形目录，不复制数据、不冲突。<br/>🔒 <strong>团队隐私隔离已开启</strong>：成员与 Tars 的私聊记忆强制仅本人私聊可见，已自动从团队控制台、共享知识库与导出文档中隐藏。</div>' +
      '<div class="kpi-grid">' +
        '<div class="kpi"><div class="kpi-lbl">生效知识页</div><div class="kpi-num">' + activeCount + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">Know-what（事实/口径/承诺）</div><div class="kpi-num">' + kw + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">Know-why（原理/归因）</div><div class="kpi-num">' + ky + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">Know-how（SOP/避坑）</div><div class="kpi-num">' + kh + '</div></div>' +
      '</div>' +
      (disputed.length > 0
        ? '<div class="alert-box"><strong>⚠️ 待裁决争议 (' + disputed.length + ' 条)：</strong>' +
          disputed.map((d) => '<div style="margin-top:4px"><a class="wiki-link" data-open-mem="' + esc(d.memoryId) + '">' + esc(d.title) + '</a></div>').join("") +
          '</div>'
        : '') +
      '<div class="wiki-section"><h4>最近更新的知识页</h4>' +
        (recent.length === 0
          ? '<div class="empty">还没有沉淀知识页。Tars 会自动以原始讨论语言（中文群即中文）静默提炼高信噪比知识，也可手动新建或从飞书文档导入。</div>'
          : recent.map((m) =>
              '<div class="tree-item" data-open-mem="' + esc(m.memoryId) + '" style="background:var(--bg);border-color:var(--border);padding:8px 10px">' +
                '<span class="status-dot ' + esc(m.lifecycleState !== "active" ? m.lifecycleState : m.trustState) + '"></span>' +
                '<span class="tree-item-title">' + esc(m.title) + '</span>' +
                '<span class="pill ktype">' + esc(m.knowledgeType || "know_what") + '</span>' +
                '<span class="card-meta">' + fmtTime(m.updatedAtMs) + '</span>' +
              '</div>'
            ).join("")) +
      '</div>';

    document.getElementById("homeNewMem").onclick = () => openMemoryModal(null);
    document.getElementById("homeGoTools").onclick = () => switchTab("tools");
    reader.querySelectorAll("[data-open-mem]").forEach((el) => {
      el.onclick = () => {
        selectedMemoryId = el.getAttribute("data-open-mem");
        renderWikiTree();
        renderWikiReader();
      };
    });
    return;
  }

  const linkedEntities = (mem.entityIds || []).map((id) => entById.get(id)).filter(Boolean);
  const memRels = (graphData.memoryRelations || []).filter((r) => r.fromMemoryId === mem.memoryId || r.toMemoryId === mem.memoryId);

  reader.innerHTML =
    '<div class="wiki-breadcrumb">' +
      '<span>🏠 Wiki</span><span>/</span>' +
      '<span>' + esc(KTYPE_LABELS[mem.knowledgeType || "know_what"] || "Know-what") + '</span><span>/</span>' +
      '<span>' + (mem.visibility === "shared" ? "🌐 共享空间:" + esc(mem.spaceId || "default") : "🔒 仅本群:" + esc(chatDisplayName(mem.originChatId))) + '</span>' +
    '</div>' +
    '<div class="wiki-title-row">' +
      '<h1 class="wiki-title">' + (mem.pinned ? "📌 " : "") + esc(mem.title) + '</h1>' +
      '<div class="card-actions">' +
        (mem.trustState !== "verified" ? '<button class="btn success" id="btnWikiVerify">✓ 标记已验证</button>' : '') +
        (mem.lifecycleState === "active" ? '<button class="btn" id="btnWikiSupersede">发新版取代</button>' : '') +
        '<button class="btn" id="btnWikiPin">' + (mem.pinned ? "取消置顶" : "置顶") + '</button>' +
        '<button class="btn" id="btnWikiEdit">编辑</button>' +
        '<button class="btn success" id="btnWikiPublishFeishu">📤 发布到飞书文档</button>' +
        '<button class="btn danger" id="btnWikiDel">删除</button>' +
      '</div>' +
    '</div>' +
    '<div class="card-meta">' +
      '<span class="pill ktype">' + esc(mem.knowledgeType || "know_what") + (mem.secondaryType ? " · " + esc(SECONDARY_LABELS[mem.secondaryType] || mem.secondaryType) : "") + '</span>' +
      '<span class="pill ' + esc(mem.trustState) + '">' + esc(mem.trustState) + '</span>' +
      '<span class="pill ' + esc(mem.lifecycleState) + '">' + esc(mem.lifecycleState) + '</span>' +
      '<span class="pill">' + esc(mem.originType || "extracted") + '</span>' +
      '<span class="pill ' + esc(mem.visibility) + '">' + (mem.visibility === "shared" ? "共享:" + esc(mem.spaceId || "default") : "仅本群私密") + '</span>' +
      (mem.topics || []).map((t) => '<span class="pill">#' + esc(t) + '</span>').join("") +
      '<span>来源群：' + esc(chatDisplayName(mem.originChatId)) + '</span>' +
      '<span>更新于 ' + fmtTime(mem.updatedAtMs) + '</span>' +
    '</div>' +
    (mem.conditions ? '<div class="cond-box"><strong>适用条件与边界：</strong>' + esc(mem.conditions) + '</div>' : '') +
    (mem.commitment
      ? '<div class="notice-box"><strong>📌 承诺跟进：</strong>责任人 <strong>' + esc(mem.commitment.ownerName || "未指定") + '</strong> · 状态 <strong>' + esc(mem.commitment.fulfillmentStatus) + '</strong>' + (mem.commitment.dueAtMs ? ' · 截止日期 ' + new Date(mem.commitment.dueAtMs).toISOString().slice(0, 10) : '') + '</div>'
      : '') +
    '<div class="wiki-body" id="wikiBodyRendered">' + renderMarkdownLite(mem.content) + '</div>' +
    (linkedEntities.length > 0
      ? '<div class="wiki-section"><h4>关联图谱实体 (' + linkedEntities.length + ')</h4><div style="display:flex;gap:6px;flex-wrap:wrap">' +
        linkedEntities.map((e) => '<a class="wiki-link" data-jump-entity-id="' + esc(e.entityId) + '">[' + esc(e.kind) + '] ' + esc(e.canonicalName) + '</a>').join("") +
        '</div></div>'
      : '') +
    (memRels.length > 0
      ? '<div class="wiki-section"><h4>版本演进与冲突血缘 (' + memRels.length + ')</h4>' +
        memRels.map((r) => {
          const isFrom = r.fromMemoryId === mem.memoryId;
          const otherId = isFrom ? r.toMemoryId : r.fromMemoryId;
          const other = memById.get(otherId);
          const verb = r.relationType === "supersedes" ? (isFrom ? "取代了旧版本" : "已被新版本取代") : (r.relationType === "conflicts_with" ? "⚔️ 存在口径冲突" : r.relationType);
          return '<div class="card-meta"><span class="pill ' + (r.relationType === "conflicts_with" ? "disputed" : "") + '">' + esc(verb) + '</span>' +
            '<a class="wiki-link" data-open-mem="' + esc(otherId) + '">' + esc(other?.title || otherId) + '</a>' +
            (r.summary ? '<span>— ' + esc(r.summary) + '</span>' : '') + '</div>';
        }).join("") + '</div>'
      : '') +
    '<div class="wiki-section"><h4>原文依据（Grounding Evidences · ' + (mem.evidences?.length || 0) + ' 条）</h4>' +
      ((mem.evidences && mem.evidences.length > 0)
        ? mem.evidences.map((ev) => '<div class="ev-quote">「' + esc(ev.quote) + '」<div class="card-meta" style="margin-top:4px">发言人 ' + esc(ev.authorId) + ' · 来源群 ' + esc(chatDisplayName(ev.chatId)) + ' · ' + fmtTime(ev.occurredAtMs) + '</div></div>').join("")
        : '<div class="card-meta">该条为人工录入或历史条目，暂无原文引述。</div>') +
    '</div>';

  const vBtn = document.getElementById("btnWikiVerify");
  if (vBtn) vBtn.onclick = async () => {
    await api("/api/memories/" + encodeURIComponent(mem.memoryId) + "/verify", { method: "POST" });
    await refreshAll();
  };
  const sBtn = document.getElementById("btnWikiSupersede");
  if (sBtn) sBtn.onclick = () => openSupersedeModal(mem);
  document.getElementById("btnWikiPin").onclick = async () => {
    await api("/api/memories/" + encodeURIComponent(mem.memoryId), { method: "PATCH", body: JSON.stringify({ pinned: !mem.pinned }) });
    await refreshAll();
  };
  document.getElementById("btnWikiEdit").onclick = () => openMemoryModal(mem);
  document.getElementById("btnWikiDel").onclick = async () => {
    if (!confirm("确认删除知识页「" + mem.title + "」？")) return;
    await api("/api/memories/" + encodeURIComponent(mem.memoryId), { method: "DELETE" });
    selectedMemoryId = null;
    await refreshAll();
  };
  document.getElementById("btnWikiPublishFeishu").onclick = () => {
    const mdDoc = "# " + mem.title + "\\n\\n" +
      "> 分类：" + (mem.knowledgeType || "know_what") + " | 状态：" + mem.trustState + " / " + mem.lifecycleState + "\\n\\n" +
      (mem.conditions ? "**适用条件**：" + mem.conditions + "\\n\\n" : "") +
      mem.content + "\\n" +
      ((mem.evidences && mem.evidences.length > 0)
        ? "\\n## 原文依据\\n" + mem.evidences.map((e) => "- 「" + e.quote + "」(" + e.authorId + ")").join("\\n")
        : "");
    openFeishuPublishModal(mem.title, mdDoc);
  };

  reader.querySelectorAll("[data-open-mem]").forEach((el) => {
    el.onclick = () => {
      selectedMemoryId = el.getAttribute("data-open-mem");
      renderWikiTree();
      renderWikiReader();
    };
  });
  reader.querySelectorAll("[data-jump-entity-id]").forEach((el) => {
    el.onclick = () => {
      selectedEntityId = el.getAttribute("data-jump-entity-id");
      switchTab("graph");
      renderInspector(selectedEntityId);
    };
  });
  reader.querySelectorAll("[data-jump-entity]").forEach((el) => {
    el.onclick = () => {
      const name = el.getAttribute("data-jump-entity");
      const found = (graphData.entities || []).find((e) => e.canonicalName === name);
      if (found) {
        selectedEntityId = found.entityId;
        switchTab("graph");
        renderInspector(selectedEntityId);
      }
    };
  });
}

function openFeishuPublishModal(defaultTitle, defaultMarkdown) {
  openModal(
    '<h3>📤 发布到飞书云文档（L2 写操作确认）</h3>' +
    '<div class="notice-box">将通过 <code>lark-cli docs +create</code> 在飞书创建新的云文档。写操作需你在此显式确认后执行。</div>' +
    '<label>文档标题<input id="pubTitle" value="' + esc(defaultTitle) + '" /></label>' +
    '<label>执行身份<select id="pubIdentity"><option value="user">个人身份 (--as user · 推荐控制台使用)</option><option value="bot">机器人身份 (--as bot)</option></select></label>' +
    '<label>Markdown 正文<textarea id="pubMd" rows="8">' + esc(defaultMarkdown) + '</textarea></label>' +
    '<div id="pubResult" class="card-meta"></div>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mConfirmPub">确认创建飞书文档</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mConfirmPub").onclick = async () => {
    const btn = document.getElementById("mConfirmPub");
    const resBox = document.getElementById("pubResult");
    btn.disabled = true;
    resBox.textContent = "正在通过 lark-cli 创建飞书云文档…";
    try {
      const out = await api("/api/tools/execute", {
        method: "POST",
        body: JSON.stringify({
          toolName: "feishu_doc_create",
          identity: document.getElementById("pubIdentity").value,
          confirm: true,
          args: {
            title: document.getElementById("pubTitle").value.trim(),
            markdown: document.getElementById("pubMd").value,
          },
        }),
      });
      if (out.result?.ok) {
        resBox.innerHTML = '<span style="color:var(--accent-2)">✅ ' + esc(out.result.summary) + '</span>' +
          (out.result.textExcerpt ? '<pre class="md-preview" style="margin-top:8px;max-height:140px;overflow:auto">' + esc(out.result.textExcerpt) + '</pre>' : '');
      } else {
        resBox.innerHTML = '<span style="color:var(--danger)">❌ ' + esc(out.result?.error || out.error || "执行失败") + '</span>';
      }
    } catch (err) {
      resBox.innerHTML = '<span style="color:var(--danger)">❌ ' + esc(err.message) + '</span>';
    } finally {
      btn.disabled = false;
    }
  };
}

async function loadToolsPanel() {
  const pane = document.getElementById("toolsPane");
  try {
    toolsData = await api("/api/tools/status");
  } catch (err) {
    pane.innerHTML = '<div class="alert-box">加载飞书技能网关失败：' + esc(err.message) + '</div>';
    return;
  }
  const st = toolsData.status || {};
  const pol = toolsData.policy || {};
  const tools = toolsData.tools || [];
  const skills = st.installedSkills || [];
  const confs = toolsData.confirmations || [];

  pane.innerHTML =
    '<div class="kpi-grid">' +
      '<div class="kpi"><div class="kpi-lbl">lark-cli 引擎</div><div class="kpi-num" style="font-size:16px;color:' + (st.available ? "var(--accent-2)" : "var(--danger)") + '">' + (st.available ? "✅ 已就绪 " + esc(st.version || "") : "❌ 未就绪") + '</div><div class="card-meta">' + esc(st.binary || st.reason || "") + '</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">已发现飞书技能</div><div class="kpi-num">' + skills.length + '</div><div class="card-meta">lark-* skill 套件</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">已注册原子工具</div><div class="kpi-num">' + tools.length + '</div><div class="card-meta">L1 读 / L2 写分层闸门</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">L2 写操作默认策略</div><div class="kpi-num" style="font-size:16px;color:var(--warn)">' + ((pol.autoExecuteL2Tools || []).length === 0 ? "卡片确认" : "部分自动") + '</div><div class="card-meta">自动解析链接：' + (pol.autoFetchFeishuLinks ? "开启" : "关闭") + '</div></div>' +
    '</div>' +

    '<div class="card-grid">' +
      '<div class="card">' +
        '<div class="card-title">📖 读取飞书文档 / Wiki (L1_read)</div>' +
        '<div class="card-meta">粘贴飞书 /docx/ 或 /wiki/ 链接或 token，读取内容并可一键沉淀为 Tars Wiki 页面。</div>' +
        '<input id="toolDocUrl" placeholder="https://xxx.feishu.cn/wiki/... 或 doc token" />' +
        '<div style="display:flex;gap:8px">' +
          '<select id="toolDocIdentity"><option value="user">个人身份 (--as user)</option><option value="bot">机器人身份 (--as bot)</option></select>' +
          '<button class="btn primary" id="btnExecDocFetch">读取文档</button>' +
        '</div>' +
        '<div id="toolDocOut"></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title">🔍 搜索飞书云空间 (L1_read · 需 user 身份)</div>' +
        '<div class="card-meta">按关键词搜索云盘里的文档、电子表格、多维表格与幻灯片。</div>' +
        '<input id="toolDriveQuery" placeholder="输入关键词，例如：知识库、发布手册…" />' +
        '<div style="display:flex;gap:8px"><button class="btn primary" id="btnExecDriveSearch">搜索云空间</button></div>' +
        '<div id="toolDriveOut"></div>' +
      '</div>' +
    '</div>' +

    '<div class="wiki-section"><h4>已安装的飞书技能套件 (' + skills.length + ')</h4>' +
      (skills.length === 0
        ? '<div class="card-meta">未在 ~/.agents/skills 下扫描到 lark-* 技能（仍可直接通过 lark-cli 工具调用）。</div>'
        : '<div style="display:flex;flex-wrap:wrap;gap:6px">' + skills.map((s) => '<span class="pill" title="' + esc(s.description) + '">' + esc(s.name) + '</span>').join("") + '</div>') +
    '</div>' +

    '<div class="wiki-section"><h4>L2 写操作确认审批与审计日志 (' + confs.length + ')</h4>' +
      (confs.length === 0
        ? '<div class="card-meta">暂无 L2 写操作确认记录。</div>'
        : '<table><thead><tr><th>时间</th><th>工具</th><th>身份</th><th>状态</th><th>摘要</th></tr></thead><tbody>' +
          confs.map((c) => '<tr><td>' + fmtTime(c.createdAtMs) + '</td><td><code>' + esc(c.toolName) + '</code></td><td><span class="pill">' + esc(c.identity) + '</span></td><td><span class="pill ' + esc(c.status) + '">' + esc(c.status) + '</span></td><td>' + esc(c.summary) + '</td></tr>').join("") +
          '</tbody></table>') +
    '</div>' +

    '<div class="wiki-section"><h4>已注册飞书原子工具清单 (' + tools.length + ')</h4>' +
      '<table><thead><tr><th>工具标识</th><th>名称</th><th>风险分级</th><th>支持身份</th><th>说明</th></tr></thead><tbody>' +
        tools.map((t) =>
          '<tr><td><code>' + esc(t.name) + '</code></td><td>' + esc(t.label) + '</td><td><span class="pill ' + esc(t.riskLevel) + '">' + esc(t.riskLevel) + '</span></td>' +
          '<td>' + (t.supportsBotIdentity ? '<span class="pill">bot</span> ' : '') + (t.supportsUserIdentity ? '<span class="pill">user</span>' : '') + '</td>' +
          '<td>' + esc(t.description) + '</td></tr>'
        ).join("") +
      '</tbody></table>' +
    '</div>';

  document.getElementById("btnExecDocFetch").onclick = async () => {
    const outEl = document.getElementById("toolDocOut");
    const doc = document.getElementById("toolDocUrl").value.trim();
    if (!doc) return;
    outEl.innerHTML = '<div class="card-meta">读取中…</div>';
    try {
      const resp = await api("/api/tools/execute", {
        method: "POST",
        body: JSON.stringify({
          toolName: "feishu_doc_fetch",
          identity: document.getElementById("toolDocIdentity").value,
          args: { doc },
        }),
      });
      if (resp.result?.ok) {
        const excerpt = resp.result.textExcerpt || JSON.stringify(resp.result.data || {}, null, 2);
        outEl.innerHTML =
          '<div class="card-actions"><span style="color:var(--accent-2);font-size:12px">✅ 读取成功</span><button class="btn success" id="btnSaveFetchedToWiki">+ 沉淀为 Tars Wiki 知识页</button></div>' +
          '<pre class="md-preview" style="max-height:220px;overflow:auto;margin-top:6px">' + esc(excerpt.slice(0, 4000)) + '</pre>';
        document.getElementById("btnSaveFetchedToWiki").onclick = () => {
          const identityUsed = resp.result.identityUsed || document.getElementById("toolDocIdentity").value;
          const isUserIdentity = identityUsed === "user";
          openMemoryModal({
            title: "飞书文档导入：" + doc.slice(-18),
            knowledgeType: "know_what",
            content: excerpt.slice(0, 3500),
            visibility: isUserIdentity ? "chat" : "shared",
            spaceId: isUserIdentity ? "" : "default",
            topics: ["飞书文档"],
            fromUserIdentity: isUserIdentity,
          });
        };
      } else {
        outEl.innerHTML = '<div style="color:var(--danger);font-size:12px">❌ ' + esc(resp.result?.error || resp.error || "读取失败") + '</div>';
      }
    } catch (err) {
      outEl.innerHTML = '<div style="color:var(--danger);font-size:12px">❌ ' + esc(err.message) + '</div>';
    }
  };

  document.getElementById("btnExecDriveSearch").onclick = async () => {
    const outEl = document.getElementById("toolDriveOut");
    const query = document.getElementById("toolDriveQuery").value.trim();
    if (!query) return;
    outEl.innerHTML = '<div class="card-meta">搜索中…</div>';
    try {
      const resp = await api("/api/tools/execute", {
        method: "POST",
        body: JSON.stringify({
          toolName: "feishu_drive_search",
          identity: "user",
          args: { query, pageSize: 10 },
        }),
      });
      if (resp.result?.ok) {
        const txt = resp.result.textExcerpt || JSON.stringify(resp.result.data || {}, null, 2);
        outEl.innerHTML = '<pre class="md-preview" style="max-height:220px;overflow:auto;margin-top:6px">' + esc(txt.slice(0, 4000)) + '</pre>';
      } else {
        outEl.innerHTML = '<div style="color:var(--danger);font-size:12px">❌ ' + esc(resp.result?.error || resp.error || "搜索失败") + '</div>';
      }
    } catch (err) {
      outEl.innerHTML = '<div style="color:var(--danger);font-size:12px">❌ ' + esc(err.message) + '</div>';
    }
  };
}

async function refreshAll() {
  const [ov, gr, tr, md] = await Promise.all([
    api("/api/overview"),
    api(buildGraphUrl()),
    api("/api/traces?limit=40"),
    api("/api/export/markdown"),
  ]);
  overviewData = ov;
  graphData = gr;

  document.getElementById("statEntities").textContent = ov.counts.entities;
  document.getElementById("statMemories").textContent = ov.counts.memories;
  document.getElementById("statDisputed").textContent = ov.counts.disputed || 0;
  document.getElementById("statCorrections").textContent = ov.counts.corrections || 0;
  if (ov.botName) {
    document.getElementById("botTitle").textContent = ov.botName + " · 结构化 Wiki 与认知治理控制台";
  }

  populateSelects(ov);
  renderWikiTree();
  renderWikiReader();
  renderGraph();
  renderTraces(tr.traces || []);
  document.getElementById("mdPreview").textContent = md;
  if (selectedEntityId) renderInspector(selectedEntityId);
}

function populateSelects(ov) {
  const sp = document.getElementById("graphSpace");
  const prevSp = sp.value;
  sp.innerHTML = '<option value="">全部共享空间</option>' + (ov.spaces || []).map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join("");
  sp.value = prevSp;

  const sc = document.getElementById("simChat");
  const prevChat = sc.value;
  const chats = ov.chats || [];
  sc.innerHTML = chats.length > 0
    ? chats.map((c) => '<option value="' + esc(c.chatId) + '">' + esc(c.name) + ' (' + esc(c.chatId) + ')</option>').join("")
    : '<option value="manual">manual</option>';
  if (prevChat) sc.value = prevChat;
}

function buildGraphUrl() {
  const p = new URLSearchParams();
  const q = document.getElementById("graphQuery").value.trim();
  const k = document.getElementById("graphKind").value;
  const v = document.getElementById("graphVis").value;
  const s = document.getElementById("graphSpace").value;
  if (q) p.set("q", q);
  if (k) p.set("kind", k);
  if (v) p.set("visibility", v);
  if (s) p.set("spaceId", s);
  return "/api/graph?" + p.toString();
}

const KIND_META = {
  matter: { label: "事项", icon: "📌", color: "#f59e0b" },
  person: { label: "成员", icon: "👤", color: "#38bdf8" },
  decision: { label: "决策", icon: "⚖️", color: "#a78bfa" },
  knowledge: { label: "知识", icon: "💡", color: "#34d399" },
  system: { label: "系统", icon: "⚙️", color: "#fb7185" },
  chat: { label: "群聊", icon: "💬", color: "#94a3b8" },
};

const REL_LABELS = {
  owns: "负责",
  mentions: "提及",
  depends_on: "依赖",
  blocks: "阻塞",
  conflicts_with: "口径冲突",
  supersedes: "取代",
  explains: "解释",
  relates_to: "关联",
  decided_in: "决策于",
  participates_in: "参与",
};

function isRawIdStr(s) {
  return /^(?:ou|on|oc|cli)_[a-zA-Z0-9]{8,}$/.test(String(s || "").trim());
}

function formatEntityLabel(ent) {
  if (!ent) return "-";
  const raw = String(ent.canonicalName || "").trim();
  if (!isRawIdStr(raw)) return raw;
  const meta = KIND_META[ent.kind] || { label: "节点" };
  return meta.label + "·" + raw.slice(3, 7);
}

let graphZoom = 1;
let graphPanX = 0;
let graphPanY = 0;

function renderGraph() {
  const svg = document.getElementById("graphSvg");
  const rect = svg.getBoundingClientRect();
  const W = Math.max(rect.width || 900, 480);
  const H = Math.max(rect.height || 560, 360);

  const hideRaw = Boolean(document.getElementById("graphHideRawIds")?.checked);
  const allEntities = graphData.entities || [];
  const entities = hideRaw
    ? allEntities.filter((e) => !isRawIdStr(e.canonicalName))
    : allEntities;
  const relations = graphData.relations || [];
  if (entities.length === 0) {
    const hint = allEntities.length > 0 && hideRaw
      ? '当前实体均为未解析的飞书 ID（已默认隐藏）。取消勾选上方「隐藏未解析ID」可查看，或等待群内新讨论提炼出真实事项与知识。'
      : '暂无实体节点。在群里开展讨论或点击「+ 新增实体」即可开始构建图谱。';
    svg.innerHTML = '<text x="50%" y="50%" fill="#8ea0c9" text-anchor="middle" font-size="14">' + esc(hint) + '</text>';
    return;
  }

  const measureWidth = (label) => {
    let units = 0;
    for (const ch of label) units += ch.charCodeAt(0) > 127 ? 13 : 7.5;
    return Math.max(108, Math.min(230, Math.round(units + 44)));
  };

  const nodes = entities.map((e, i) => {
    const label = formatEntityLabel(e);
    const shortLabel = label.length > 16 ? label.slice(0, 15) + "…" : label;
    const w = measureWidth(shortLabel);
    const h = 42;
    const angle = (2 * Math.PI * i) / Math.max(entities.length, 1);
    const r = Math.min(W, H) * (entities.length <= 6 ? 0.28 : 0.36);
    return { ...e, label, shortLabel, w, h, x: W / 2 + r * Math.cos(angle), y: H / 2 + r * Math.sin(angle), vx: 0, vy: 0 };
  });
  const byId = new Map(nodes.map((n) => [n.entityId, n]));
  const edges = relations
    .map((r) => ({ ...r, src: byId.get(r.fromEntityId), dst: byId.get(r.toEntityId) }))
    .filter((e) => e.src && e.dst);

  // Force layout with generous card collision repulsion so cards never overlap.
  for (let step = 0; step < 120; step++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const minGap = (a.w + b.w) * 0.52 + 34;
        const rep = dist < minGap ? (minGap - dist) * 0.65 + 9000 / (dist * dist) : 9500 / (dist * dist);
        const fx = (dx / dist) * rep, fy = (dy / dist) * rep;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    for (const e of edges) {
      const dx = e.dst.x - e.src.x, dy = e.dst.y - e.src.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ideal = Math.max(190, (e.src.w + e.dst.w) * 0.65 + 60);
      const f = (dist - ideal) * 0.045;
      const fx = (dx / dist) * f, fy = (dy / dist) * f;
      e.src.vx += fx; e.src.vy += fy; e.dst.vx -= fx; e.dst.vy -= fy;
    }
    for (const n of nodes) {
      n.vx += (W / 2 - n.x) * 0.009;
      n.vy += (H / 2 - n.y) * 0.009;
      n.x = Math.max(n.w / 2 + 24, Math.min(W - n.w / 2 - 24, n.x + n.vx * 0.35));
      n.y = Math.max(n.h / 2 + 24, Math.min(H - n.h / 2 - 24, n.y + n.vy * 0.35));
      n.vx *= 0.68; n.vy *= 0.68;
    }
  }

  let html = '<defs>' +
    '<marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9 z" fill="#5d76b3" /></marker>' +
    '<marker id="arrow-conflict" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9 z" fill="#f87171" /></marker>' +
    '</defs>';
  html += '<g id="graphViewport" transform="translate(' + graphPanX + ',' + graphPanY + ') scale(' + graphZoom + ')">';

  for (const e of edges) {
    const isConflict = e.relationType === "conflicts_with";
    const isSupersede = e.relationType === "supersedes";
    const isHi = selectedEntityId && (e.fromEntityId === selectedEntityId || e.toEntityId === selectedEntityId);
    const stroke = isConflict ? "#f87171" : isSupersede ? "#a78bfa" : (isHi ? "#7aa2ff" : "#3a4e80");
    const dash = isConflict || e.visibility === "chat" ? 'stroke-dasharray="5 3"' : "";
    const dx = e.dst.x - e.src.x, dy = e.dst.y - e.src.y;
    const dist = Math.hypot(dx, dy) || 1;
    // Trim line endpoints cleanly to card perimeter approximation.
    const padDst = Math.min(dist * 0.35, Math.max(e.dst.w * 0.45, e.dst.h * 0.55));
    const x2 = e.dst.x - (dx / dist) * padDst;
    const y2 = e.dst.y - (dy / dist) * padDst;
    const mx = (e.src.x + x2) / 2, my = (e.src.y + y2) / 2;
    const relLabel = REL_LABELS[e.relationType] || e.relationType;
    const pillW = Math.max(38, relLabel.length * 12 + 14);
    html += '<g class="edge" opacity="' + (selectedEntityId && !isHi ? "0.35" : "1") + '">';
    html += '<line x1="' + e.src.x + '" y1="' + e.src.y + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + stroke + '" stroke-width="' + (isHi || isConflict || isSupersede ? 2.2 : 1.5) + '" ' + dash + ' marker-end="url(#' + (isConflict ? "arrow-conflict" : "arrow") + ')" />';
    html += '<rect x="' + (mx - pillW / 2) + '" y="' + (my - 10) + '" width="' + pillW + '" height="18" rx="9" fill="#0d152b" stroke="' + stroke + '" stroke-width="1" />';
    html += '<text x="' + mx + '" y="' + (my + 2.5) + '" fill="' + (isConflict ? "#fecaca" : "#b8c8ef") + '" font-size="10.5" text-anchor="middle">' + esc(relLabel) + '</text>';
    html += '</g>';
  }

  for (const n of nodes) {
    const meta = KIND_META[n.kind] || { label: n.kind, icon: "🔹", color: "#5b8cff" };
    const isSel = n.entityId === selectedEntityId;
    const isNeighbor = !selectedEntityId || isSel || edges.some((e) => (e.fromEntityId === selectedEntityId && e.toEntityId === n.entityId) || (e.toEntityId === selectedEntityId && e.fromEntityId === n.entityId));
    const borderCol = isSel ? "#ffffff" : meta.color;
    const x0 = n.x - n.w / 2;
    const y0 = n.y - n.h / 2;
    html += '<g class="node" data-id="' + esc(n.entityId) + '" style="cursor:pointer" opacity="' + (isNeighbor ? "1" : "0.45") + '">';
    html += '<title>' + esc(n.label + " (" + meta.label + ")\\n" + (n.summary || "")) + '</title>';
    html += '<rect x="' + x0 + '" y="' + y0 + '" width="' + n.w + '" height="' + n.h + '" rx="10" fill="#131c34" stroke="' + borderCol + '" stroke-width="' + (isSel ? 2.5 : 1.5) + '" />';
    html += '<rect x="' + x0 + '" y="' + y0 + '" width="5" height="' + n.h + '" rx="2.5" fill="' + meta.color + '" />';
    html += '<text x="' + (x0 + 14) + '" y="' + (y0 + 17) + '" fill="#93a8d6" font-size="10">' + meta.icon + ' ' + esc(meta.label) + (n.status ? ' · ' + esc(n.status) : '') + '</text>';
    html += '<text x="' + (x0 + 14) + '" y="' + (y0 + 34) + '" fill="#eef3ff" font-size="12.5" font-weight="600">' + esc(n.shortLabel) + '</text>';
    html += '</g>';
  }
  html += '</g>';
  svg.innerHTML = html;

  svg.querySelectorAll("g.node").forEach((g) => {
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selectedEntityId = g.getAttribute("data-id");
      renderGraph();
      renderInspector(selectedEntityId);
    });
  });

  // Click blank canvas to clear selection; drag canvas to pan.
  let dragging = false, startX = 0, startY = 0, moved = false;
  svg.onmousedown = (ev) => {
    if (ev.target.closest && ev.target.closest("g.node")) return;
    dragging = true; moved = false;
    startX = ev.clientX - graphPanX;
    startY = ev.clientY - graphPanY;
    svg.style.cursor = "grabbing";
  };
  window.onmousemove = (ev) => {
    if (!dragging) return;
    moved = true;
    graphPanX = ev.clientX - startX;
    graphPanY = ev.clientY - startY;
    const vp = document.getElementById("graphViewport");
    if (vp) vp.setAttribute("transform", "translate(" + graphPanX + "," + graphPanY + ") scale(" + graphZoom + ")");
  };
  window.onmouseup = () => {
    if (!dragging) return;
    dragging = false;
    svg.style.cursor = "grab";
    if (!moved && selectedEntityId) {
      selectedEntityId = null;
      renderGraph();
      renderInspector(null);
    }
  };
  svg.onwheel = (ev) => {
    ev.preventDefault();
    const delta = ev.deltaY < 0 ? 1.1 : 0.91;
    graphZoom = Math.max(0.45, Math.min(2.4, graphZoom * delta));
    const vp = document.getElementById("graphViewport");
    if (vp) vp.setAttribute("transform", "translate(" + graphPanX + "," + graphPanY + ") scale(" + graphZoom + ")");
  };
}

function renderInspector(entityId) {
  const el = document.getElementById("inspector");
  const ent = (graphData.entities || []).find((e) => e.entityId === entityId);
  if (!ent) {
    el.innerHTML = '<h3>节点详情</h3><div class="empty">点击左侧图谱中的任意卡片，查看它的跨群关系、关联知识与双状态。</div>';
    return;
  }
  const byId = new Map(graphData.entities.map((e) => [e.entityId, e]));
  const rels = (graphData.relations || []).filter((r) => r.fromEntityId === entityId || r.toEntityId === entityId);
  const mems = (graphData.memories || []).filter((m) => (m.entityIds || []).includes(entityId));
  const meta = KIND_META[ent.kind] || { label: ent.kind, icon: "🔹" };

  el.innerHTML =
    '<h3>' + meta.icon + ' ' + esc(formatEntityLabel(ent)) + '</h3>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      '<span class="pill">' + esc(meta.label) + '</span>' +
      (ent.status ? '<span class="pill">' + esc(ent.status) + '</span>' : '') +
      '<span class="pill ' + esc(ent.visibility) + '">' + (ent.visibility === "shared" ? "共享:" + esc(ent.spaceId || "default") : "仅本群") + '</span>' +
    '</div>' +
    '<div class="card-content">' + esc(ent.summary) + '</div>' +
    '<div class="card-meta">来源群：' + esc(chatDisplayName(ent.originChatId)) + ' · 更新于 ' + fmtTime(ent.updatedAtMs) + '</div>' +
    '<div class="card-actions">' +
      '<button class="btn" id="btnEditEnt">编辑</button>' +
      '<button class="btn danger" id="btnDelEnt">删除</button>' +
    '</div>' +
    '<hr style="border:0;border-top:1px solid var(--border);width:100%" />' +
    '<div style="font-size:12px;color:var(--muted);font-weight:600">关联关系 (' + rels.length + ')</div>' +
    (rels.length === 0 ? '<div class="card-meta">暂无关联边</div>' : rels.map((r) => {
      const from = formatEntityLabel(byId.get(r.fromEntityId)) || r.fromEntityId;
      const to = formatEntityLabel(byId.get(r.toEntityId)) || r.toEntityId;
      const rLabel = REL_LABELS[r.relationType] || r.relationType;
      return '<div class="card" style="padding:8px"><div style="font-size:12px"><strong>' + esc(from) + '</strong> → <em>' + esc(rLabel) + '</em> → <strong>' + esc(to) + '</strong></div><div class="card-meta">' + esc(r.summary) + '</div></div>';
    }).join("")) +
    '<div style="font-size:12px;color:var(--muted);font-weight:600;margin-top:6px">关联 Wiki 知识页 (' + mems.length + ')</div>' +
    (mems.length === 0 ? '<div class="card-meta">暂无关联知识</div>' : mems.map((m) =>
      '<div class="card" style="padding:8px;cursor:pointer" data-open-mem="' + esc(m.memoryId) + '"><div style="font-size:12px;font-weight:600">' + esc(m.title) + ' <span class="pill ' + esc(m.trustState) + '">' + esc(m.trustState) + '</span></div><div class="card-meta">' + esc(m.content.slice(0, 120)) + '</div></div>'
    ).join(""));

  document.getElementById("btnEditEnt").onclick = () => openEntityModal(ent);
  document.getElementById("btnDelEnt").onclick = async () => {
    if (!confirm("确定删除实体「" + ent.canonicalName + "」？")) return;
    await api("/api/entities/" + encodeURIComponent(ent.entityId), { method: "DELETE" });
    selectedEntityId = null;
    await refreshAll();
  };
  el.querySelectorAll("[data-open-mem]").forEach((card) => {
    card.onclick = () => {
      selectedMemoryId = card.getAttribute("data-open-mem");
      switchTab("wiki-tree");
      renderWikiTree();
      renderWikiReader();
    };
  });
}

function renderMemoryCardHtml(m) {
  return '<div class="card ' + (m.trustState === "disputed" ? "disputed-card" : "") + '" style="cursor:pointer" data-sim-open="' + esc(m.memoryId) + '">' +
    '<div class="card-head">' +
      '<div class="card-title">' + (m.pinned ? "📌 " : "") + esc(m.title) + '</div>' +
      '<span class="pill ' + esc(m.visibility) + '">' + (m.visibility === "shared" ? "共享:" + esc(m.spaceId || "default") : "仅本群") + '</span>' +
    '</div>' +
    '<div class="card-meta">' +
      '<span class="pill ktype">' + esc(m.knowledgeType || "know_what") + '</span>' +
      '<span class="pill ' + esc(m.trustState) + '">' + esc(m.trustState) + '</span>' +
      '<span class="pill ' + esc(m.lifecycleState) + '">' + esc(m.lifecycleState) + '</span>' +
    '</div>' +
    '<div class="card-content">' + esc(m.content) + '</div>' +
    (m.conditions ? '<div class="cond-box"><strong>适用条件：</strong>' + esc(m.conditions) + '</div>' : '') +
  '</div>';
}

async function runSimulator() {
  const chatId = document.getElementById("simChat").value;
  const q = document.getElementById("simQuery").value.trim();
  const params = new URLSearchParams({ chatId });
  if (q) params.set("q", q);
  const bundle = await api("/api/bundle?" + params.toString());
  const pane = document.getElementById("simPane");

  const conflictsHtml = (bundle.meta.activeConflicts || []).length > 0
    ? '<div class="alert-box"><strong>⚠️ 未决争议告警 (' + bundle.meta.activeConflicts.length + ')：</strong>' +
      bundle.meta.activeConflicts.map((c) => '<div style="margin-top:4px">• 「' + esc(c.titleA) + '」⚔️「' + esc(c.titleB) + '」— ' + esc(c.summary) + '</div>').join("") +
      '</div>'
    : '';

  const profilesHtml = (bundle.memberProfiles || []).length > 0
    ? '<h3 style="margin:6px 0 0 0;font-size:14px">成员聚合画像（由关联事实与承诺动态聚合）</h3><div class="card-grid">' +
      bundle.memberProfiles.map((p) =>
        '<div class="card">' +
          '<div class="card-title">' + esc(p.displayName) + '</div>' +
          '<div class="card-meta">活跃群：' + esc((p.activeChats || []).map(chatDisplayName).join("、") || "-") + '</div>' +
          '<div class="card-meta">常见主题：' + esc((p.topTopics || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">负责事项：' + esc((p.ownedMatters || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">关联知识 ' + p.contributedKnowledgeCount + ' 条 · 承诺（进行中 ' + p.commitments.open + ' / 已兑现 ' + p.commitments.fulfilled + ' / 逾期 ' + p.commitments.overdue + '）</div>' +
        '</div>'
      ).join("") + '</div>'
    : '';

  const itemsHtml = '<h3 style="margin:8px 0 0 0;font-size:14px">该群可见的知识结果包 (' + (bundle.items || []).length + ' 条，已做依据级权限过滤)</h3>' +
    ((bundle.items || []).length === 0
      ? '<div class="empty">该群视角下暂无可见知识单元。</div>'
      : '<div class="card-grid">' + bundle.items.map(renderMemoryCardHtml).join("") + '</div>');

  pane.innerHTML =
    '<div class="notice-box"><strong>来源覆盖与盲区声明：</strong>' + esc(bundle.meta.coverageLedger.blindSpotNotice) + '</div>' +
    conflictsHtml +
    profilesHtml +
    itemsHtml;

  pane.querySelectorAll("[data-sim-open]").forEach((el) => {
    el.onclick = () => {
      selectedMemoryId = el.getAttribute("data-sim-open");
      switchTab("wiki-tree");
      renderWikiTree();
      renderWikiReader();
    };
  });
}

function renderTraces(traces) {
  const tbody = document.getElementById("tracesBody");
  if (traces.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">暂无决策轨迹</td></tr>';
    return;
  }
  tbody.innerHTML = traces.map((t) => {
    let verdicts = [];
    try { verdicts = JSON.parse(t.gateVerdictsJson || "[]"); } catch {}
    const vStr = verdicts.map((v) => v.outcome + "(" + v.matchedRule + ")").join(", ") || "-";
    return '<tr>' +
      '<td>' + fmtTime(t.recordedAtMs) + '</td>' +
      '<td>' + esc(chatDisplayName(t.scope.chatId)) + (t.scope.threadId ? "<br/><small>" + esc(t.scope.threadId) + "</small>" : "") + '</td>' +
      '<td><span class="pill">' + esc(t.triageStage) + ': ' + esc(t.triageOutcome) + '</span></td>' +
      '<td><strong>' + esc(t.decisionOutcome) + '</strong>' + (t.decisionFallback ? ' <span class="pill">fallback</span>' : '') + '</td>' +
      '<td>' + esc(t.decisionSummary || t.triageReason || "-") + '</td>' +
      '<td>' + esc(vStr) + '</td>' +
    '</tr>';
  }).join("");
}

function openModal(html) {
  document.getElementById("modalContent").innerHTML = html;
  document.getElementById("modalBackdrop").classList.add("open");
}
function closeModal() { document.getElementById("modalBackdrop").classList.remove("open"); }
document.getElementById("modalBackdrop").addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop" && !pendingAuthPromise) closeModal();
});

function openEntityModal(ent) {
  const isEdit = Boolean(ent);
  openModal(
    '<h3>' + (isEdit ? "编辑实体" : "新增实体") + '</h3>' +
    '<label>名称<input id="fName" value="' + esc(ent?.canonicalName || "") + '" /></label>' +
    '<label>类型<select id="fKind">' + ["matter","person","decision","knowledge","system","chat"].map((k) => '<option value="' + k + '"' + (ent?.kind === k ? " selected" : "") + '>' + k + '</option>').join("") + '</select></label>' +
    '<label>状态<input id="fStatus" value="' + esc(ent?.status || "") + '" /></label>' +
    '<label>可见范围<select id="fVis"><option value="shared"' + (ent?.visibility !== "chat" ? " selected" : "") + '>共享空间 (shared)</option><option value="chat"' + (ent?.visibility === "chat" ? " selected" : "") + '>仅本群私密 (chat)</option></select></label>' +
    '<label>共享空间 ID<input id="fSpace" value="' + esc(ent?.spaceId || "default") + '" /></label>' +
    '<label>摘要<textarea id="fSummary" rows="3">' + esc(ent?.summary || "") + '</textarea></label>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mSave">保存</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mSave").onclick = async () => {
    const payload = {
      canonicalName: document.getElementById("fName").value.trim(),
      kind: document.getElementById("fKind").value,
      status: document.getElementById("fStatus").value.trim() || null,
      visibility: document.getElementById("fVis").value,
      spaceId: document.getElementById("fSpace").value.trim() || "default",
      summary: document.getElementById("fSummary").value.trim(),
    };
    if (isEdit) await api("/api/entities/" + encodeURIComponent(ent.entityId), { method: "PATCH", body: JSON.stringify(payload) });
    else await api("/api/entities", { method: "POST", body: JSON.stringify(payload) });
    closeModal();
    await refreshAll();
  };
}

function openMemoryModal(mem) {
  const isEdit = Boolean(mem && mem.memoryId);
  const userIdentityWarning = mem?.fromUserIdentity
    ? '<div class="alert-box">⚠️ <strong>个人权限来源提示（--as user）</strong>：该内容通过个人身份读取，已默认设为「仅私有隔离（chat）」，不会暴露给任何飞书群聊。仅当你确认内容对团队全员可见或已完成脱敏时，再手动切换为「共享空间（shared）」。</div>'
    : '';
  openModal(
    '<h3>' + (isEdit ? "编辑知识页" : "新建知识页") + '</h3>' +
    userIdentityWarning +
    '<label>标题<input id="mTitle" value="' + esc(mem?.title || "") + '" /></label>' +
    '<label>一级分类 (MECE)<select id="mKType">' + [
      ["know_what", "Know-what（事实/口径/规则/决策承诺）"],
      ["know_why", "Know-why（原理/机制/因果归因）"],
      ["know_how", "Know-how（方法/SOP/避坑）"],
    ].map(([k, lbl]) => '<option value="' + k + '"' + (mem?.knowledgeType === k ? " selected" : "") + '>' + lbl + '</option>').join("") + '</select></label>' +
    '<label>适用条件（边界/范围/生效时段，无则留空）<input id="mCond" value="' + esc(mem?.conditions || "") + '" /></label>' +
    '<label>主题标签（逗号分隔）<input id="mTopics" value="' + esc((mem?.topics || []).join(", ")) + '" /></label>' +
    '<label>可见范围<select id="mVis"><option value="shared"' + (mem?.visibility !== "chat" ? " selected" : "") + '>共享空间 (shared)</option><option value="chat"' + (mem?.visibility === "chat" ? " selected" : "") + '>仅本群私密 (chat)</option></select></label>' +
    '<label>共享空间 ID<input id="mSpace" value="' + esc(mem?.spaceId || "default") + '" /></label>' +
    '<label>结论正文（支持 Markdown 与 [[实体名]] 双向链接）<textarea id="mContent" rows="6">' + esc(mem?.content || "") + '</textarea></label>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mSave">保存</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mSave").onclick = async () => {
    const payload = {
      title: document.getElementById("mTitle").value.trim(),
      knowledgeType: document.getElementById("mKType").value,
      conditions: document.getElementById("mCond").value.trim() || null,
      topics: document.getElementById("mTopics").value.trim(),
      visibility: document.getElementById("mVis").value,
      spaceId: document.getElementById("mSpace").value.trim() || "default",
      content: document.getElementById("mContent").value.trim(),
    };
    const saved = isEdit
      ? await api("/api/memories/" + encodeURIComponent(mem.memoryId), { method: "PATCH", body: JSON.stringify(payload) })
      : await api("/api/memories", { method: "POST", body: JSON.stringify(payload) });
    if (saved?.memoryId) selectedMemoryId = saved.memoryId;
    closeModal();
    await refreshAll();
    switchTab("wiki-tree");
  };
}

function openSupersedeModal(mem) {
  openModal(
    '<h3>发布新版本取代「' + esc(mem.title) + '」</h3>' +
    '<div class="card-meta">旧版本将被标为 superseded 并保留演进链，不会被覆盖删除。</div>' +
    '<label>新版本标题<input id="sTitle" value="' + esc(mem.title) + '" /></label>' +
    '<label>适用条件<input id="sCond" value="' + esc(mem.conditions || "") + '" /></label>' +
    '<label>新版本结论<textarea id="sContent" rows="5">' + esc(mem.content) + '</textarea></label>' +
    '<label>变更原因<input id="sReason" placeholder="例如：评审会确认最新口径" /></label>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mSave">发布并取代旧版</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mSave").onclick = async () => {
    const res = await api("/api/memories/" + encodeURIComponent(mem.memoryId) + "/supersede", {
      method: "POST",
      body: JSON.stringify({
        title: document.getElementById("sTitle").value.trim(),
        conditions: document.getElementById("sCond").value.trim(),
        content: document.getElementById("sContent").value.trim(),
        reason: document.getElementById("sReason").value.trim(),
      }),
    });
    if (res?.next?.memoryId) selectedMemoryId = res.next.memoryId;
    closeModal();
    await refreshAll();
  };
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
});
document.querySelectorAll(".dim-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentWikiDim = btn.getAttribute("data-dim");
    document.querySelectorAll(".dim-btn").forEach((b) => b.classList.toggle("active", b === btn));
    renderWikiTree();
  });
});

document.getElementById("btnRefresh").onclick = refreshAll;
document.getElementById("btnRefreshTools").onclick = loadToolsPanel;
document.getElementById("btnNewEntity").onclick = () => openEntityModal(null);
document.getElementById("btnNewMemory").onclick = () => openMemoryModal(null);
document.getElementById("btnRunSim").onclick = runSimulator;
document.getElementById("wikiSearch").addEventListener("input", renderWikiTree);
["graphQuery", "graphKind", "graphVis", "graphSpace"].forEach((id) => {
  document.getElementById(id).addEventListener("change", refreshAll);
});
document.getElementById("graphHideRawIds").addEventListener("change", renderGraph);
document.getElementById("btnZoomIn").onclick = () => { graphZoom = Math.min(2.4, graphZoom * 1.18); renderGraph(); };
document.getElementById("btnZoomOut").onclick = () => { graphZoom = Math.max(0.45, graphZoom / 1.18); renderGraph(); };
document.getElementById("btnZoomReset").onclick = () => { graphZoom = 1; graphPanX = 0; graphPanY = 0; renderGraph(); };
document.getElementById("btnCopyMd").onclick = async () => {
  await navigator.clipboard.writeText(document.getElementById("mdPreview").textContent || "");
  alert("已复制 Markdown 到剪贴板");
};
document.getElementById("btnDownloadMd").onclick = () => {
  const blob = new Blob([document.getElementById("mdPreview").textContent || ""], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "tars-knowledge.md";
  a.click();
};
document.getElementById("btnPublishFullMd").onclick = () => {
  openFeishuPublishModal((overviewData?.botName || "Tars") + " 团队知识库快照", document.getElementById("mdPreview").textContent || "");
};
document.getElementById("btnDownloadCorr").onclick = async () => {
  const txt = await api("/api/corrections?format=jsonl");
  const blob = new Blob([txt], { type: "application/x-ndjson;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "tars-corrections.jsonl";
  a.click();
};

const btnChangeToken = document.getElementById("btnChangeToken");
if (btnChangeToken) {
  btnChangeToken.onclick = () => {
    requestAuthToken("").then(() => refreshAll());
  };
}

if (REQUIRES_AUTH && !authToken) {
  requestAuthToken("").then(() => refreshAll());
} else {
  refreshAll().catch((err) => {
    if (REQUIRES_AUTH) return;
    console.error(err);
  });
}
</script>
</body>
</html>`;
}
