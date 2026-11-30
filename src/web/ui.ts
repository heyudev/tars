/**
 * Zero-CDN, self-contained, product-grade Team Wiki & Knowledge Console for Tars:
 * - 📚 知识百科: Multi-dimensional structured Wiki (5 orthogonal tree views + Notion/Feishu-style reader/editor + 1-click Publish to Feishu Doc)
 * - 🕸️ 关系图谱: Interactive card-node knowledge graph with Chinese relation tags, zoom/pan, and raw-ID filtering
 * - 👥 群聊与成员: Per-group knowledge view, coverage notice, and aggregated member expertise & commitment cards
 * - 🔌 飞书连接: Friendly Feishu document import/publish workbench, tool catalog, and L2 approval history
 * - ⚙️ 运行与导出: Decision activity log, full Markdown preview/download, and correction dataset export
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
<title>${botName} · 团队知识库与协作中枢</title>
<style>
  :root {
    --bg: #090e1a;
    --panel: #101729;
    --panel-2: #172038;
    --panel-hover: #1e2a47;
    --border: #233050;
    --border-soft: rgba(148, 163, 184, 0.14);
    --text: #f1f5f9;
    --text-2: #cbd5e1;
    --muted: #8ea0c2;
    --accent: #3b82f6;
    --accent-cyan: #22d3ee;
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
    --shadow: 0 8px 30px rgba(0, 0, 0, 0.32);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    background: var(--bg);
    color: var(--text);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }

  /* Header */
  header {
    height: 56px;
    min-height: 56px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 20px;
    background: rgba(16, 23, 41, 0.96);
    border-bottom: 1px solid var(--border);
    gap: 16px;
    z-index: 20;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 15px;
    letter-spacing: 0.2px;
    white-space: nowrap;
  }
  .brand-sub {
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
    padding-left: 8px;
    border-left: 1px solid var(--border);
  }
  .tabs {
    display: flex;
    gap: 4px;
    background: var(--bg);
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--border);
  }
  .tab {
    background: transparent;
    border: none;
    color: var(--muted);
    padding: 6px 13px;
    border-radius: 7px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    transition: all 0.15s ease;
    white-space: nowrap;
  }
  .tab:hover { color: var(--text); background: rgba(255,255,255,0.04); }
  .tab.active {
    background: var(--panel-2);
    color: #fff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
  }
  .header-right {
    display: flex;
    gap: 8px;
    align-items: center;
    white-space: nowrap;
  }
  .badge-pill {
    font-size: 11.5px;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.1);
    border: 1px solid rgba(52, 211, 153, 0.3);
    color: var(--accent-2);
  }

  main { flex: 1; display: flex; overflow: hidden; }
  .view { display: none; width: 100%; height: 100%; overflow: hidden; }
  .view.active { display: flex; }

  /* Controls */
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 18px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    align-items: center;
  }
  input, select, textarea {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    border-radius: 8px;
    padding: 7px 11px;
    font-size: 13px;
    font-family: inherit;
    outline: none;
    transition: border-color 0.15s;
  }
  input:focus, select:focus, textarea:focus { border-color: var(--accent); }
  button.btn {
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 6px 12px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 500;
    transition: all 0.15s;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  button.btn:hover { background: var(--panel-hover); }
  button.btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.btn.primary:hover { background: #2563eb; }
  button.btn.success { border-color: rgba(52,211,153,0.45); color: var(--accent-2); background: rgba(52,211,153,0.08); }
  button.btn.success:hover { background: rgba(52,211,153,0.16); }
  button.btn.danger { border-color: rgba(248,113,113,0.4); color: var(--danger); background: rgba(248,113,113,0.06); }
  button.btn.danger:hover { background: rgba(248,113,113,0.14); }
  button.btn:disabled { opacity: 0.55; cursor: not-allowed; }

  /* Wiki Layout */
  .wiki-shell { display: flex; width: 100%; height: 100%; overflow: hidden; }
  .wiki-sidebar {
    width: 306px;
    min-width: 260px;
    background: var(--panel);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .wiki-sidebar-top {
    padding: 14px 12px 12px 12px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .dim-switcher {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
  }
  .dim-btn {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--muted);
    padding: 5px 4px;
    border-radius: 7px;
    font-size: 11px;
    cursor: pointer;
    text-align: center;
    transition: all 0.15s;
  }
  .dim-btn:hover { color: var(--text); }
  .dim-btn.active {
    background: rgba(59, 130, 246, 0.2);
    border-color: var(--accent);
    color: #dbeafe;
    font-weight: 600;
  }
  .wiki-tree {
    flex: 1;
    overflow-y: auto;
    padding: 10px 10px 24px 10px;
  }
  .tree-group { margin-bottom: 6px; }
  .tree-group summary {
    cursor: pointer;
    padding: 6px 8px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2);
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
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
  }
  .tree-children {
    padding-left: 10px;
    margin-top: 3px;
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
    gap: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
    color: var(--text-2);
    border: 1px solid transparent;
    transition: all 0.12s;
  }
  .tree-item:hover { background: var(--panel-2); color: #fff; }
  .tree-item.active {
    background: rgba(59, 130, 246, 0.16);
    border-color: rgba(59, 130, 246, 0.45);
    color: #fff;
    font-weight: 600;
  }
  .tree-item-title {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .status-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
  .status-dot.verified { background: var(--accent-2); }
  .status-dot.unverified { background: var(--warn); }
  .status-dot.disputed { background: var(--danger); }
  .status-dot.superseded, .status-dot.archived { background: #64748b; }

  .wiki-reader-wrap {
    flex: 1;
    overflow-y: auto;
    padding: 28px 36px 48px 36px;
    background: var(--bg);
  }
  .wiki-article {
    max-width: 860px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .hero-banner {
    background: linear-gradient(135deg, rgba(23, 32, 56, 0.95) 0%, rgba(12, 22, 46, 0.95) 100%);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .hero-title { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.2px; }
  .hero-desc { margin: 4px 0 0 0; font-size: 13.5px; color: var(--muted); line-height: 1.6; }
  .hero-search-row { display: flex; gap: 8px; }
  .hero-search-row input { flex: 1; padding: 10px 14px; font-size: 14px; border-radius: 10px; }

  .wiki-breadcrumb { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .wiki-title-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
  .wiki-title { margin: 0; font-size: 24px; line-height: 1.35; letter-spacing: -0.2px; }
  .wiki-body {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 22px 26px;
    font-size: 14.5px;
    line-height: 1.82;
    color: var(--text);
  }
  .wiki-body h1, .wiki-body h2, .wiki-body h3 { margin: 16px 0 8px 0; color: #fff; }
  .wiki-body p { margin: 0 0 11px 0; }
  .wiki-body ul { margin: 6px 0 14px 0; padding-left: 22px; }
  .wiki-body li { margin-bottom: 4px; }
  .wiki-body code {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 2px 6px;
    border-radius: 5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12.5px;
  }
  .wiki-body pre {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 14px;
    border-radius: 10px;
    overflow-x: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12.5px;
  }
  .wiki-link {
    color: #93c5fd;
    background: rgba(59, 130, 246, 0.14);
    border: 1px solid rgba(59, 130, 246, 0.35);
    padding: 2px 8px;
    border-radius: 6px;
    cursor: pointer;
    text-decoration: none;
    font-size: 12.5px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .wiki-link:hover { background: rgba(59, 130, 246, 0.26); color: #fff; }
  .wiki-section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .wiki-section h4 { margin: 0; font-size: 13px; color: var(--muted); font-weight: 600; }

  .recent-card {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
    cursor: pointer;
    transition: all 0.15s;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .recent-card:hover { border-color: var(--accent); background: rgba(23, 32, 56, 0.85); }

  .guide-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .guide-step {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .guide-num {
    width: 24px; height: 24px; border-radius: 50%;
    background: rgba(59, 130, 246, 0.18);
    color: #93c5fd;
    font-weight: 700; font-size: 12px;
    display: flex; align-items: center; justify-content: center;
  }

  /* Graph & shared */
  .graph-layout { display: flex; flex-direction: column; width: 100%; height: 100%; }
  .graph-body { flex: 1; display: flex; overflow: hidden; position: relative; }
  .graph-canvas-wrap { flex: 1; position: relative; overflow: hidden; background: radial-gradient(circle at 30% 20%, #121c38 0%, #090e1a 78%); }
  svg#graphSvg { width: 100%; height: 100%; display: block; cursor: grab; }
  .legend {
    position: absolute; left: 16px; bottom: 16px;
    background: rgba(16, 23, 41, 0.92);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 8px 14px;
    display: flex; gap: 14px; font-size: 12px; color: var(--muted); flex-wrap: wrap;
    backdrop-filter: blur(8px);
  }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }
  .inspector {
    width: 360px;
    background: var(--panel);
    border-left: 1px solid var(--border);
    padding: 18px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .inspector h3 { margin: 0; font-size: 16px; }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--text-2);
  }
  .pill.shared, .pill.verified, .pill.active, .pill.executed, .pill.L1_read { color: var(--accent-2); border-color: rgba(52,211,153,0.38); background: rgba(52,211,153,0.08); }
  .pill.chat, .pill.unverified, .pill.needs_review, .pill.awaiting, .pill.L2_write { color: var(--warn); border-color: rgba(251,191,36,0.38); background: rgba(251,191,36,0.08); }
  .pill.disputed, .pill.failed { color: var(--danger); border-color: rgba(248,113,113,0.45); background: rgba(248,113,113,0.08); }
  .pill.superseded, .pill.archived, .pill.cancelled, .pill.expired { color: #94a3b8; border-color: #475569; }
  .pill.ktype { color: #c4b5fd; border-color: rgba(167,139,250,0.45); background: rgba(167,139,250,0.08); }

  .scroll-pane { flex: 1; overflow-y: auto; padding: 20px 24px; display: flex; flex-direction: column; gap: 16px; }
  .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
  }
  .kpi-num { font-size: 24px; font-weight: 700; margin-top: 6px; color: #fff; }
  .kpi-lbl { font-size: 12.5px; color: var(--muted); }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .card.disputed-card { border-color: rgba(248,113,113,0.55); }
  .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .card-title { font-weight: 600; font-size: 14.5px; color: #fff; }
  .card-content { font-size: 13.5px; color: var(--text-2); line-height: 1.65; white-space: pre-wrap; }
  .cond-box {
    font-size: 13px; color: #fde68a; background: rgba(251,191,36,0.08);
    border-left: 3px solid var(--warn); padding: 10px 14px; border-radius: 8px;
  }
  .alert-box {
    font-size: 13px; color: #fecaca; background: rgba(248,113,113,0.1);
    border: 1px solid rgba(248,113,113,0.4); padding: 12px 16px; border-radius: 10px;
    line-height: 1.6;
  }
  .notice-box {
    font-size: 13px; color: #bfdbfe; background: rgba(59,130,246,0.1);
    border: 1px solid rgba(59,130,246,0.3); padding: 12px 16px; border-radius: 10px;
    line-height: 1.6;
  }
  .ev-quote { padding: 10px 12px; background: var(--bg); border-radius: 8px; border: 1px solid var(--border); color: #dbeafe; font-size: 13px; line-height: 1.6; }
  .card-meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--muted); align-items: center; }
  .card-actions { display: flex; gap: 6px; flex-wrap: wrap; }

  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; background: var(--panel); position: sticky; top: 0; }
  pre.md-preview {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px;
    white-space: pre-wrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12.5px;
    line-height: 1.65;
    color: #dbe6ff;
    margin: 0;
  }
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(4, 7, 15, 0.76);
    backdrop-filter: blur(4px);
    display: none; align-items: center; justify-content: center; z-index: 50;
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 22px;
    width: 520px;
    max-width: 92vw;
    max-height: 90vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: var(--shadow);
  }
  .modal h3 { margin: 0; font-size: 17px; }
  .modal label { font-size: 12.5px; color: var(--muted); display: flex; flex-direction: column; gap: 5px; }
  .empty { color: var(--muted); font-size: 13.5px; padding: 24px; text-align: center; line-height: 1.7; }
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
    <span id="botTitle">${botName} 团队知识库</span>
    <span class="brand-sub">结构化 Wiki</span>
  </div>
  <div class="tabs">
    <button class="tab active" data-tab="wiki-tree">📚 知识百科</button>
    <button class="tab" data-tab="graph">🕸️ 关系图谱</button>
    <button class="tab" data-tab="simulator">👥 群聊与成员</button>
    <button class="tab" data-tab="tools">🔌 飞书连接</button>
    <button class="tab" data-tab="traces">⚙️ 运行与导出</button>
  </div>
  <div class="header-right">
    <span class="badge-pill" title="成员与 Tars 的私聊记忆仅本人可见，不会出现在此团队网站">🔒 团队视图 · 私聊已隔离</span>
    <button class="btn" id="btnRefresh">刷新</button>
    ${requiresAuth ? '<button class="btn" id="btnChangeToken">🔑 令牌</button>' : ""}
  </div>
</header>

<main>
  <!-- Tab 1: Structured Wiki -->
  <section id="view-wiki-tree" class="view active">
    <div class="wiki-shell">
      <aside class="wiki-sidebar">
        <div class="wiki-sidebar-top">
          <div style="display:flex;gap:6px">
            <input id="wikiSearch" placeholder="搜索知识标题、正文、主题…" style="flex:1;min-width:0" />
            <button class="btn primary" id="btnNewMemory">+ 新建</button>
          </div>
          <div class="dim-switcher" id="dimSwitcher">
            <button class="dim-btn active" data-dim="ktype">按分类</button>
            <button class="dim-btn" data-dim="scope">按群聊</button>
            <button class="dim-btn" data-dim="topic">按主题</button>
            <button class="dim-btn" data-dim="matter">按项目</button>
            <button class="dim-btn" data-dim="governance">按状态</button>
          </div>
        </div>
        <div class="wiki-tree" id="wikiTree"></div>
      </aside>
      <div class="wiki-reader-wrap">
        <div class="wiki-article" id="wikiReader">
          <div class="empty">正在加载团队知识库…</div>
        </div>
      </div>
    </div>
  </section>

  <!-- Tab 2: Interactive Knowledge Graph -->
  <section id="view-graph" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <input id="graphQuery" placeholder="搜索事项、系统、决策或成员…" style="width:210px" />
        <select id="graphKind">
          <option value="">全部类型</option>
          <option value="matter">📌 事项</option>
          <option value="decision">⚖️ 决策</option>
          <option value="knowledge">💡 知识</option>
          <option value="system">⚙️ 系统</option>
          <option value="person">👤 成员</option>
          <option value="chat">💬 群聊</option>
        </select>
        <select id="graphVis">
          <option value="">全部范围</option>
          <option value="shared">🌐 团队共享</option>
          <option value="chat">🔒 仅本群</option>
        </select>
        <select id="graphSpace"><option value="">全部共享空间</option></select>
        <label style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer">
          <input type="checkbox" id="graphHideRawIds" checked />隐藏未解析ID
        </label>
        <button class="btn" id="btnZoomIn">放大 +</button>
        <button class="btn" id="btnZoomOut">缩小 -</button>
        <button class="btn" id="btnZoomReset">重置视角</button>
        <button class="btn primary" id="btnNewEntity">+ 新增节点</button>
      </div>
      <div class="graph-body">
        <div class="graph-canvas-wrap">
          <svg id="graphSvg"></svg>
          <div class="legend">
            <span><i class="dot" style="background:var(--matter)"></i>事项</span>
            <span><i class="dot" style="background:var(--decision)"></i>决策</span>
            <span><i class="dot" style="background:var(--knowledge)"></i>知识</span>
            <span><i class="dot" style="background:var(--system)"></i>系统</span>
            <span><i class="dot" style="background:var(--person)"></i>成员</span>
            <span><i class="dot" style="background:var(--chat)"></i>群聊</span>
            <span style="color:var(--danger)">--- 口径冲突</span>
            <span style="color:var(--purple)">── 版本取代</span>
          </div>
        </div>
        <aside class="inspector" id="inspector">
          <h3>节点详情</h3>
          <div class="empty">点击左侧图谱中的任意卡片，查看跨群关联关系与对应知识页。支持滚轮缩放与拖动画布。</div>
        </aside>
      </div>
    </div>
  </section>

  <!-- Tab 3: Team Groups & Member Profiles -->
  <section id="view-simulator" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:13px;color:var(--muted)">选择群聊查看该群可见知识与成员分工：</span>
        <select id="simChat" style="min-width:200px"></select>
        <input id="simQuery" placeholder="按关键词筛选（可选）…" style="width:200px" />
        <button class="btn primary" id="btnRunSim">查看该群知识</button>
      </div>
      <div class="scroll-pane" id="simPane">
        <div class="empty">选择一个群聊后点击「查看该群知识」。</div>
      </div>
    </div>
  </section>

  <!-- Tab 4: Feishu Integration & Document Tools -->
  <section id="view-tools" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:13px;color:var(--muted)">飞书文档与多维表格协作中心 · 群聊统一使用机器人权限，写操作默认发送确认卡片</span>
        <button class="btn" id="btnRefreshTools">刷新连接状态</button>
      </div>
      <div class="scroll-pane" id="toolsPane">
        <div class="empty">正在检测飞书连接状态…</div>
      </div>
    </div>
  </section>

  <!-- Tab 5: Activity Logs & Markdown Export -->
  <section id="view-traces" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <span style="font-size:13px;color:var(--muted)">管理员视图：查看 Tars 回复/静默判断记录，或导出完整知识库</span>
        <button class="btn primary" id="btnCopyMd">复制整库 Markdown</button>
        <button class="btn" id="btnDownloadMd">下载 .md 文档</button>
        <button class="btn success" id="btnPublishFullMd">📤 同步整库到飞书文档</button>
        <button class="btn" id="btnDownloadCorr">导出人工修订记录</button>
      </div>
      <div class="scroll-pane">
        <div class="wiki-section">
          <h4>最近自主协作记录</h4>
          <table>
            <thead>
              <tr>
                <th>时间</th>
                <th>所在群聊</th>
                <th>判断阶段</th>
                <th>处理动作</th>
                <th>判断说明</th>
              </tr>
            </thead>
            <tbody id="tracesBody"></tbody>
          </table>
        </div>
        <details class="wiki-section">
          <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-2)">📄 展开预览完整知识库 Markdown（含 Mermaid 图谱）</summary>
          <pre class="md-preview" id="mdPreview" style="margin-top:10px;max-height:460px;overflow:auto">加载中…</pre>
        </details>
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

const KTYPE_LABELS = {
  know_what: "📋 事实与规则",
  know_why: "🔍 原因与机制",
  know_how: "🛠️ 方法与指南",
};
const KTYPE_SHORT = {
  know_what: "事实与规则",
  know_why: "原因与机制",
  know_how: "方法与指南",
};
const SECONDARY_LABELS = {
  decision: "团队决策",
  decision_commitment: "决策与承诺",
  commitment: "承诺跟进",
  terminology: "口径与术语",
  concept_definition: "概念定义",
  policy_rule: "规则与红线",
  rule_policy: "规则与红线",
  fact: "事实结论",
  fact_status: "现状与进展",
  root_cause: "根因归因",
  principle: "核心原理",
  mechanism: "运行机制",
  pattern: "规律模式",
  architecture_rationale: "架构理由",
  tradeoff: "方案取舍",
  strategy: "策略方法",
  sop: "操作手册",
  workflow_sop: "流程规范",
  skill: "实践技巧",
  troubleshooting: "排查步骤",
  pitfall: "避坑经验",
  lesson_learned: "经验教训",
};
const TRUST_LABELS = {
  verified: "✅ 已确认",
  unverified: "🕒 待确认",
  disputed: "⚠️ 存在分歧",
};
const LIFE_LABELS = {
  active: "生效中",
  needs_review: "待复核",
  superseded: "已有新版",
  archived: "已归档",
};
const ORIGIN_LABELS = {
  extracted: "自动提炼",
  manual: "人工录入",
  inferred: "归纳整理",
};
const RISK_LABELS = {
  L1_read: "只读查询",
  L2_write: "写入（需确认）",
};
const CONF_STATUS_LABELS = {
  awaiting: "待确认",
  executed: "已执行",
  cancelled: "已取消",
  expired: "已过期",
  failed: "执行失败",
};
const DECISION_LABELS = {
  act: "已回复/介入",
  observe: "保持静默观察",
  ignore: "忽略寒暄",
};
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
function humanizeToolError(raw) {
  const txt = String(raw || "");
  if (txt.includes("not_configured") || txt.includes("not configured")) {
    return "飞书客户端尚未完成授权配置，请管理员检查服务器上的 lark-cli 登录状态。";
  }
  if (txt.includes("3380002") || txt.includes("document not found")) {
    return "找不到该文档或机器人暂无阅读权限。请检查链接是否正确，并确认文档已对 Tars 机器人或企业内全员开放阅读权限。";
  }
  if (txt.includes("99991672") || txt.includes("Access denied")) {
    return "飞书应用缺少该接口所需权限，请联系管理员在飞书开放平台开通对应权限。";
  }
  if (txt.includes("user_identity") || txt.includes("no logged-in users")) {
    return "该操作需要个人飞书授权（--as user），请先切换为「机器人身份」或联系管理员完成授权。";
  }
  return txt.slice(0, 260);
}

function requestAuthToken(errMsg) {
  if (pendingAuthPromise) return pendingAuthPromise;
  pendingAuthPromise = new Promise((resolve) => {
    openModal(
      '<h3>🔑 登录团队知识库</h3>' +
      '<div class="card-meta">请输入团队访问令牌（直接粘贴 <code>TARS_WEB_TOKEN=...</code> 也会自动识别）。</div>' +
      '<label>访问令牌<input id="authTokenInput" type="password" autocomplete="current-password" placeholder="请输入或粘贴访问令牌…" value="' + esc(authToken) + '" /></label>' +
      '<div id="authErrBox" style="color:var(--danger);font-size:12.5px;min-height:16px">' + esc(errMsg || "") + '</div>' +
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
          errBox.textContent = "❌ 令牌无效，请核对后重试";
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
  if (!chatId || chatId === "manual") return "团队知识库录入";
  const found = (overviewData?.chats || []).find((c) => c.chatId === chatId);
  if (found && found.name && !isRawIdStr(found.name)) return found.name;
  const ent = (graphData.entities || []).find((e) => e.kind === "chat" && e.originChatId === chatId);
  if (ent && ent.canonicalName && !isRawIdStr(ent.canonicalName)) return ent.canonicalName;
  return isRawIdStr(chatId) ? "群聊·" + chatId.slice(3, 7) : chatId;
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
      .replace(/\\[\\[([^\\]]+)\\]\\]/g, (_, name) => '<a class="wiki-link" data-jump-entity="' + name + '">' + name + '</a>')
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
      const kLabel = KTYPE_LABELS[m.knowledgeType || "know_what"] || "📋 事实与规则";
      const sLabel = m.secondaryType ? (SECONDARY_LABELS[m.secondaryType] || "常规记录") : null;
      add(kLabel, sLabel, m);
    } else if (dim === "scope") {
      if (m.visibility === "shared") {
        add("🌐 团队共享 · " + (m.spaceId === "default" ? "公共空间" : m.spaceId), "来自：" + chatDisplayName(m.originChatId), m);
      } else {
        add("🔒 群内专属 · " + chatDisplayName(m.originChatId), null, m);
      }
    } else if (dim === "topic") {
      const topics = (m.topics && m.topics.length > 0) ? m.topics : ["未打标签"];
      for (const t of topics) add("# " + t, null, m);
    } else if (dim === "matter") {
      const linked = (m.entityIds || []).map((id) => entById.get(id)).filter((e) => e && !isRawIdStr(e.canonicalName));
      if (linked.length === 0) {
        add("📄 常规知识页", null, m);
      } else {
        for (const e of linked) {
          const meta = KIND_META[e.kind] || { icon: "🔹" };
          add(meta.icon + " " + e.canonicalName, null, m);
        }
      }
    } else if (dim === "governance") {
      if (m.trustState === "disputed" && m.lifecycleState === "active") {
        add("⚠️ 存在分歧待确认", null, m);
      } else if (m.lifecycleState === "needs_review" || m.trustState === "unverified") {
        add("🕒 待人工确认", null, m);
      } else if (m.lifecycleState === "active" && m.trustState === "verified") {
        add("✅ 已确认生效中", null, m);
      } else {
        add("🗂 历史版本 / 已归档", null, m);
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
  const homeItem =
    '<div class="tree-item ' + (!selectedMemoryId ? "active" : "") + '" data-mem-id="__home__" style="margin-bottom:8px;color:#93c5fd">' +
      '<span>🏠</span><span class="tree-item-title">知识库首页</span>' +
      '<span class="tree-count">' + list.length + '</span>' +
    '</div>';

  if (list.length === 0) {
    treeEl.innerHTML = homeItem + '<div class="empty" style="padding:16px 8px;font-size:12.5px">暂无匹配的知识页</div>';
    treeEl.querySelector("[data-mem-id]").onclick = () => { selectedMemoryId = null; renderWikiTree(); renderWikiReader(); };
    renderWikiReader();
    return;
  }

  const groups = buildWikiTreeGroups(list, currentWikiDim);
  const renderItem = (m) => {
    const dotCls = m.lifecycleState !== "active" ? m.lifecycleState : m.trustState;
    const dotTitle = (TRUST_LABELS[m.trustState] || m.trustState) + " · " + (LIFE_LABELS[m.lifecycleState] || m.lifecycleState);
    return '<div class="tree-item ' + (m.memoryId === selectedMemoryId ? "active" : "") + '" data-mem-id="' + esc(m.memoryId) + '">' +
      '<span class="status-dot ' + esc(dotCls) + '" title="' + esc(dotTitle) + '"></span>' +
      '<span class="tree-item-title">' + (m.pinned ? "📌 " : "") + esc(m.title) + '</span>' +
    '</div>';
  };

  treeEl.innerHTML = homeItem + groups.map((g) => {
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
  const botName = overviewData?.botName || "Tars";

  const mem = selectedMemoryId ? memById.get(selectedMemoryId) : null;
  if (!mem) {
    const activeMems = memories.filter((m) => m.lifecycleState === "active");
    const kw = activeMems.filter((m) => (m.knowledgeType || "know_what") === "know_what").length;
    const ky = activeMems.filter((m) => m.knowledgeType === "know_why").length;
    const kh = activeMems.filter((m) => m.knowledgeType === "know_how").length;
    const disputed = activeMems.filter((m) => m.trustState === "disputed");
    const recent = [...memories].sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 10);

    reader.innerHTML =
      '<div class="hero-banner">' +
        '<div class="hero-top">' +
          '<div>' +
            '<h1 class="hero-title">' + esc(botName) + ' 团队知识库</h1>' +
            '<p class="hero-desc">自动从团队群聊沉淀可信的事实规则、原因归因与操作指南。所有内容保留原话出处，支持多人协同核对与一键同步到飞书文档。</p>' +
          '</div>' +
          '<div style="display:flex;gap:8px">' +
            '<button class="btn primary" id="homeNewMem">+ 新建知识页</button>' +
            '<button class="btn" id="homeGoTools">📥 导入飞书文档</button>' +
          '</div>' +
        '</div>' +
        '<div class="hero-search-row">' +
          '<input id="homeQuickSearch" placeholder="输入关键词搜索团队知识，例如：发布流程、排期、负责人…" value="' + esc(document.getElementById("wikiSearch").value) + '" />' +
        '</div>' +
      '</div>' +

      '<div class="kpi-grid">' +
        '<div class="kpi"><div class="kpi-lbl">📚 生效知识页</div><div class="kpi-num">' + activeMems.length + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">📋 事实与规则</div><div class="kpi-num">' + kw + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">🔍 原因与机制</div><div class="kpi-num">' + ky + '</div></div>' +
        '<div class="kpi"><div class="kpi-lbl">🛠️ 方法与指南</div><div class="kpi-num">' + kh + '</div></div>' +
      '</div>' +

      (disputed.length > 0
        ? '<div class="alert-box"><strong>⚠️ 以下 ' + disputed.length + ' 条知识存在口径分歧，建议相关同学确认：</strong>' +
          disputed.map((d) => '<div style="margin-top:6px"><a class="wiki-link" data-open-mem="' + esc(d.memoryId) + '">' + esc(d.title) + '</a></div>').join("") +
          '</div>'
        : '') +

      (recent.length === 0
        ? '<div class="wiki-section"><h4>如何开始沉淀团队知识？</h4>' +
          '<div class="guide-grid">' +
            '<div class="guide-step"><div class="guide-num">1</div><strong>把 ' + esc(botName) + ' 拉进项目群</strong><div class="card-meta">入群后会自动静默读取近一周群聊记录，不会打扰大家。</div></div>' +
            '<div class="guide-step"><div class="guide-num">2</div><strong>正常在群里沟通工作</strong><div class="card-meta">群里的结论、决策、待办承诺和排查方法会自动沉淀到此处。</div></div>' +
            '<div class="guide-step"><div class="guide-num">3</div><strong>导入飞书文档或人工补充</strong><div class="card-meta">点击上方「导入飞书文档」或「新建知识页」快速补齐团队资料。</div></div>' +
          '</div></div>'
        : '<div class="wiki-section"><h4>最近更新的知识页</h4>' +
          recent.map((m) =>
            '<div class="recent-card" data-open-mem="' + esc(m.memoryId) + '">' +
              '<div class="card-head">' +
                '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
                  '<span class="status-dot ' + esc(m.lifecycleState !== "active" ? m.lifecycleState : m.trustState) + '"></span>' +
                  '<strong style="font-size:14.5px;color:#fff">' + (m.pinned ? "📌 " : "") + esc(m.title) + '</strong>' +
                '</div>' +
                '<span class="pill ktype">' + esc(KTYPE_SHORT[m.knowledgeType || "know_what"] || "事实与规则") + '</span>' +
              '</div>' +
              '<div style="font-size:13px;color:var(--text-2);line-height:1.55">' + esc(m.content.slice(0, 140)) + (m.content.length > 140 ? "…" : "") + '</div>' +
              '<div class="card-meta">' +
                '<span class="pill ' + esc(m.trustState) + '">' + esc(TRUST_LABELS[m.trustState] || m.trustState) + '</span>' +
                '<span>来自：' + esc(chatDisplayName(m.originChatId)) + '</span>' +
                '<span>更新于 ' + fmtTime(m.updatedAtMs) + '</span>' +
              '</div>' +
            '</div>'
          ).join("") + '</div>');

    document.getElementById("homeNewMem").onclick = () => openMemoryModal(null);
    document.getElementById("homeGoTools").onclick = () => switchTab("tools");
    document.getElementById("homeQuickSearch").addEventListener("input", (e) => {
      document.getElementById("wikiSearch").value = e.target.value;
      renderWikiTree();
    });
    reader.querySelectorAll("[data-open-mem]").forEach((el) => {
      el.onclick = () => {
        selectedMemoryId = el.getAttribute("data-open-mem");
        renderWikiTree();
        renderWikiReader();
      };
    });
    return;
  }

  const linkedEntities = (mem.entityIds || []).map((id) => entById.get(id)).filter((e) => e && !isRawIdStr(e.canonicalName));
  const memRels = (graphData.memoryRelations || []).filter((r) => r.fromMemoryId === mem.memoryId || r.toMemoryId === mem.memoryId);

  reader.innerHTML =
    '<div class="wiki-breadcrumb">' +
      '<a style="color:#93c5fd;cursor:pointer" id="bcHome">🏠 知识库首页</a><span>/</span>' +
      '<span>' + esc(KTYPE_SHORT[mem.knowledgeType || "know_what"] || "事实与规则") + '</span><span>/</span>' +
      '<span>' + (mem.visibility === "shared" ? "🌐 团队共享" : "🔒 仅本群：" + esc(chatDisplayName(mem.originChatId))) + '</span>' +
    '</div>' +
    '<div class="wiki-title-row">' +
      '<h1 class="wiki-title">' + (mem.pinned ? "📌 " : "") + esc(mem.title) + '</h1>' +
      '<div class="card-actions">' +
        (mem.trustState !== "verified" ? '<button class="btn success" id="btnWikiVerify">✓ 确认无误</button>' : '') +
        (mem.lifecycleState === "active" ? '<button class="btn" id="btnWikiSupersede">更新版本</button>' : '') +
        '<button class="btn" id="btnWikiPin">' + (mem.pinned ? "取消置顶" : "置顶") + '</button>' +
        '<button class="btn" id="btnWikiEdit">编辑</button>' +
        '<button class="btn success" id="btnWikiPublishFeishu">📤 同步到飞书文档</button>' +
        '<button class="btn danger" id="btnWikiDel">删除</button>' +
      '</div>' +
    '</div>' +
    '<div class="card-meta">' +
      '<span class="pill ktype">' + esc(KTYPE_SHORT[mem.knowledgeType || "know_what"] || "事实与规则") + (mem.secondaryType ? " · " + esc(SECONDARY_LABELS[mem.secondaryType] || "") : "") + '</span>' +
      '<span class="pill ' + esc(mem.trustState) + '">' + esc(TRUST_LABELS[mem.trustState] || mem.trustState) + '</span>' +
      '<span class="pill ' + esc(mem.lifecycleState) + '">' + esc(LIFE_LABELS[mem.lifecycleState] || mem.lifecycleState) + '</span>' +
      '<span class="pill">' + esc(ORIGIN_LABELS[mem.originType || "extracted"] || "自动提炼") + '</span>' +
      '<span class="pill ' + esc(mem.visibility) + '">' + (mem.visibility === "shared" ? "🌐 团队共享" : "🔒 仅本群可见") + '</span>' +
      (mem.topics || []).map((t) => '<span class="pill">#' + esc(t) + '</span>').join("") +
      '<span>来自：' + esc(chatDisplayName(mem.originChatId)) + '</span>' +
      '<span>更新于 ' + fmtTime(mem.updatedAtMs) + '</span>' +
    '</div>' +
    (mem.conditions ? '<div class="cond-box"><strong>适用范围与前提：</strong>' + esc(mem.conditions) + '</div>' : '') +
    (mem.commitment
      ? '<div class="notice-box"><strong>📌 事项跟进：</strong>负责人 <strong>' + esc(mem.commitment.ownerName || "待确认") + '</strong> · 状态 <strong>' + esc(mem.commitment.fulfillmentStatus === "fulfilled" ? "已完成" : mem.commitment.fulfillmentStatus === "cancelled" ? "已取消" : "进行中") + '</strong>' + (mem.commitment.dueAtMs ? ' · 预计截止 ' + new Date(mem.commitment.dueAtMs).toISOString().slice(0, 10) : '') + '</div>'
      : '') +
    '<div class="wiki-body" id="wikiBodyRendered">' + renderMarkdownLite(mem.content) + '</div>' +
    (linkedEntities.length > 0
      ? '<div class="wiki-section"><h4>相关事项、系统与成员 (' + linkedEntities.length + ')</h4><div style="display:flex;gap:8px;flex-wrap:wrap">' +
        linkedEntities.map((e) => {
          const meta = KIND_META[e.kind] || { icon: "🔹" };
          return '<a class="wiki-link" data-jump-entity-id="' + esc(e.entityId) + '">' + meta.icon + ' ' + esc(e.canonicalName) + '</a>';
        }).join("") +
        '</div></div>'
      : '') +
    (memRels.length > 0
      ? '<div class="wiki-section"><h4>版本更新与分歧关联 (' + memRels.length + ')</h4>' +
        memRels.map((r) => {
          const isFrom = r.fromMemoryId === mem.memoryId;
          const otherId = isFrom ? r.toMemoryId : r.fromMemoryId;
          const other = memById.get(otherId);
          const verb = r.relationType === "supersedes" ? (isFrom ? "更新取代了旧版本" : "已被新版取代") : (r.relationType === "conflicts_with" ? "⚠️ 存在口径分歧" : (REL_LABELS[r.relationType] || r.relationType));
          return '<div class="card-meta"><span class="pill ' + (r.relationType === "conflicts_with" ? "disputed" : "") + '">' + esc(verb) + '</span>' +
            '<a class="wiki-link" data-open-mem="' + esc(otherId) + '">' + esc(other?.title || "查看关联页面") + '</a>' +
            (r.summary ? '<span>— ' + esc(r.summary) + '</span>' : '') + '</div>';
        }).join("") + '</div>'
      : '') +
    '<div class="wiki-section"><h4>聊天原话出处 (' + (mem.evidences?.length || 0) + ' 条)</h4>' +
      ((mem.evidences && mem.evidences.length > 0)
        ? mem.evidences.map((ev) => '<div class="ev-quote">「' + esc(ev.quote) + '」<div class="card-meta" style="margin-top:6px">来自群聊：' + esc(chatDisplayName(ev.chatId)) + ' · ' + fmtTime(ev.occurredAtMs) + '</div></div>').join("")
        : '<div class="card-meta">该知识页由团队成员手动录入或从飞书文档导入。</div>') +
    '</div>';

  document.getElementById("bcHome").onclick = () => {
    selectedMemoryId = null;
    renderWikiTree();
    renderWikiReader();
  };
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
      "> 分类：" + (KTYPE_SHORT[mem.knowledgeType || "know_what"] || "事实与规则") + " | 状态：" + (TRUST_LABELS[mem.trustState] || mem.trustState) + "\\n\\n" +
      (mem.conditions ? "**适用范围**：" + mem.conditions + "\\n\\n" : "") +
      mem.content + "\\n" +
      ((mem.evidences && mem.evidences.length > 0)
        ? "\\n## 原话出处\\n" + mem.evidences.map((e) => "- 「" + e.quote + "」").join("\\n")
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
    '<h3>📤 同步为飞书云文档</h3>' +
    '<div class="notice-box">确认后将使用机器人身份在飞书创建一篇新的云文档，方便在群内或知识库中协作编辑。</div>' +
    '<label>文档标题<input id="pubTitle" value="' + esc(defaultTitle) + '" /></label>' +
    '<label>执行身份<select id="pubIdentity"><option value="bot">机器人身份（推荐 · 团队通用）</option><option value="user">个人身份（需服务器已登录个人账号）</option></select></label>' +
    '<label>文档内容（Markdown）<textarea id="pubMd" rows="8">' + esc(defaultMarkdown) + '</textarea></label>' +
    '<div id="pubResult" class="card-meta"></div>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mConfirmPub">确认创建飞书文档</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mConfirmPub").onclick = async () => {
    const btn = document.getElementById("mConfirmPub");
    const resBox = document.getElementById("pubResult");
    btn.disabled = true;
    resBox.textContent = "正在创建飞书云文档…";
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
        resBox.innerHTML = '<span style="color:var(--accent-2)">✅ 创建成功！</span>' +
          (out.result.textExcerpt ? '<pre class="md-preview" style="margin-top:8px;max-height:140px;overflow:auto">' + esc(out.result.textExcerpt) + '</pre>' : '');
      } else {
        resBox.innerHTML = '<span style="color:var(--danger)">❌ ' + esc(humanizeToolError(out.result?.error || out.error || "创建失败")) + '</span>';
      }
    } catch (err) {
      resBox.innerHTML = '<span style="color:var(--danger)">❌ ' + esc(humanizeToolError(err.message)) + '</span>';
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
    pane.innerHTML = '<div class="alert-box">加载飞书连接状态失败：' + esc(err.message) + '</div>';
    return;
  }
  const st = toolsData.status || {};
  const pol = toolsData.policy || {};
  const tools = toolsData.tools || [];
  const confs = toolsData.confirmations || [];

  pane.innerHTML =
    '<div class="kpi-grid">' +
      '<div class="kpi"><div class="kpi-lbl">飞书工具引擎</div><div class="kpi-num" style="font-size:17px;color:' + (st.available ? "var(--accent-2)" : "var(--danger)") + '">' + (st.available ? "✅ 连接正常" : "❌ 未就绪") + '</div><div class="card-meta">' + esc(st.version || st.reason || "") + '</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">可用飞书能力</div><div class="kpi-num">' + tools.length + ' 项</div><div class="card-meta">云文档 / 表格 / 多维表格 / 画板</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">消息链接自动读取</div><div class="kpi-num" style="font-size:17px;color:var(--accent-2)">' + (pol.autoFetchFeishuLinks ? "✅ 已开启" : "已关闭") + '</div><div class="card-meta">群聊或私聊发文档链接可自动理解</div></div>' +
      '<div class="kpi"><div class="kpi-lbl">写入安全保护</div><div class="kpi-num" style="font-size:17px;color:var(--warn)">' + ((pol.autoExecuteL2Tools || []).length === 0 ? "🛡️ 卡片二次确认" : "部分自动执行") + '</div><div class="card-meta">防误改飞书文档与表格</div></div>' +
    '</div>' +

    '<div class="card-grid">' +
      '<div class="card">' +
        '<div class="card-title">📥 导入飞书文档到知识库</div>' +
        '<div class="card-meta">粘贴飞书云文档（/docx/）或知识库（/wiki/）链接，读取后可一键沉淀为团队知识页。</div>' +
        '<input id="toolDocUrl" placeholder="粘贴飞书文档链接，例如 https://xxx.feishu.cn/docx/..." />' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          '<select id="toolDocIdentity"><option value="bot">机器人身份（推荐 · 团队通用）</option><option value="user">个人身份（需服务器已授权）</option></select>' +
          '<button class="btn primary" id="btnExecDocFetch">读取文档</button>' +
        '</div>' +
        '<div id="toolDocOut"></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title">📤 发布知识到飞书云文档</div>' +
        '<div class="card-meta">把 Tars 当前沉淀的整库知识或单篇 Wiki 页面，一键生成为飞书云文档分享给团队。</div>' +
        '<div class="card-actions" style="margin-top:6px">' +
          '<button class="btn success" id="btnToolPubFull">一键发布整库到飞书文档</button>' +
          '<button class="btn" id="btnToolGoWiki">返回知识百科选单篇发布</button>' +
        '</div>' +
        '<div class="card-meta" style="margin-top:4px">提示：如果机器人读取某篇飞书文档提示无权限，只需在飞书文档右上角「分享」里把「Tars」加为可阅读即可。</div>' +
      '</div>' +
    '</div>' +

    '<div class="wiki-section"><h4>近期飞书写入审批记录 (' + confs.length + ')</h4>' +
      (confs.length === 0
        ? '<div class="card-meta">暂无飞书写入记录。</div>'
        : '<table><thead><tr><th>时间</th><th>操作</th><th>执行身份</th><th>状态</th><th>说明</th></tr></thead><tbody>' +
          confs.map((c) => '<tr><td>' + fmtTime(c.createdAtMs) + '</td><td>' + esc(tools.find((t) => t.name === c.toolName)?.label || c.toolName) + '</td><td><span class="pill">' + (c.identity === "bot" ? "机器人" : "个人") + '</span></td><td><span class="pill ' + esc(c.status) + '">' + esc(CONF_STATUS_LABELS[c.status] || c.status) + '</span></td><td>' + esc(c.summary) + '</td></tr>').join("") +
          '</tbody></table>') +
    '</div>' +

    '<details class="wiki-section">' +
      '<summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-2)">查看全部已接入飞书能力清单 (' + tools.length + ' 项)</summary>' +
      '<table style="margin-top:10px"><thead><tr><th>能力名称</th><th>安全级别</th><th>可用身份</th><th>功能说明</th></tr></thead><tbody>' +
        tools.map((t) =>
          '<tr><td><strong>' + esc(t.label) + '</strong></td><td><span class="pill ' + esc(t.riskLevel) + '">' + esc(RISK_LABELS[t.riskLevel] || t.riskLevel) + '</span></td>' +
          '<td>' + (t.supportsBotIdentity ? '<span class="pill">机器人</span> ' : '') + (t.supportsUserIdentity ? '<span class="pill">个人</span>' : '') + '</td>' +
          '<td>' + esc(t.description) + '</td></tr>'
        ).join("") +
      '</tbody></table>' +
    '</details>';

  document.getElementById("btnToolPubFull").onclick = () => {
    openFeishuPublishModal((overviewData?.botName || "Tars") + " 团队知识库快照", document.getElementById("mdPreview").textContent || "");
  };
  document.getElementById("btnToolGoWiki").onclick = () => switchTab("wiki-tree");

  document.getElementById("btnExecDocFetch").onclick = async () => {
    const outEl = document.getElementById("toolDocOut");
    const doc = document.getElementById("toolDocUrl").value.trim();
    if (!doc) return;
    outEl.innerHTML = '<div class="card-meta">正在读取飞书文档…</div>';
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
        const titleMatch = excerpt.match(/<title>([^<]+)<\\/title>/i);
        const suggestedTitle = titleMatch ? titleMatch[1].trim() : "飞书文档导入";
        const cleanedExcerpt = excerpt.replace(/<title>[^<]+<\\/title>\\s*/i, "");
        outEl.innerHTML =
          '<div class="card-actions" style="margin-top:8px"><span style="color:var(--accent-2);font-size:12.5px">✅ 读取成功</span><button class="btn success" id="btnSaveFetchedToWiki">+ 沉淀为团队知识页</button></div>' +
          '<pre class="md-preview" style="max-height:220px;overflow:auto;margin-top:8px">' + esc(cleanedExcerpt.slice(0, 4000)) + '</pre>';
        document.getElementById("btnSaveFetchedToWiki").onclick = () => {
          const identityUsed = resp.result.identityUsed || document.getElementById("toolDocIdentity").value;
          const isUserIdentity = identityUsed === "user";
          openMemoryModal({
            title: suggestedTitle,
            knowledgeType: "know_what",
            content: cleanedExcerpt.slice(0, 3500),
            visibility: isUserIdentity ? "chat" : "shared",
            spaceId: isUserIdentity ? "" : "default",
            topics: ["飞书文档"],
            fromUserIdentity: isUserIdentity,
          });
        };
      } else {
        outEl.innerHTML = '<div class="alert-box" style="margin-top:8px">' + esc(humanizeToolError(resp.result?.error || resp.error || "读取失败")) + '</div>';
      }
    } catch (err) {
      outEl.innerHTML = '<div class="alert-box" style="margin-top:8px">' + esc(humanizeToolError(err.message)) + '</div>';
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

  if (ov.botName) {
    document.getElementById("botTitle").textContent = ov.botName + " 团队知识库";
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
  sp.innerHTML = '<option value="">全部共享空间</option>' + (ov.spaces || []).map((s) => '<option value="' + esc(s) + '">' + (s === "default" ? "团队公共空间" : esc(s)) + '</option>').join("");
  sp.value = prevSp;

  const sc = document.getElementById("simChat");
  const prevChat = sc.value;
  const chats = ov.chats || [];
  sc.innerHTML = chats.length > 0
    ? chats.map((c) => '<option value="' + esc(c.chatId) + '">' + esc(c.name) + '</option>').join("")
    : '<option value="manual">团队公共知识库</option>';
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
      ? '当前实体均为未解析的飞书 ID（已默认隐藏）。取消勾选「隐藏未解析ID」可查看，或等待群聊提炼出真实事项与知识。'
      : '暂无图谱节点。在群里开展讨论或点击右上角「+ 新增节点」即可开始构建关系图谱。';
    svg.innerHTML = '<text x="50%" y="50%" fill="#8ea0c2" text-anchor="middle" font-size="14">' + esc(hint) + '</text>';
    return;
  }

  const measureWidth = (label) => {
    let units = 0;
    for (const ch of label) units += ch.charCodeAt(0) > 127 ? 13 : 7.5;
    return Math.max(114, Math.min(238, Math.round(units + 44)));
  };

  const nodes = entities.map((e, i) => {
    const label = formatEntityLabel(e);
    const shortLabel = label.length > 16 ? label.slice(0, 15) + "…" : label;
    const w = measureWidth(shortLabel);
    const h = 44;
    const angle = (2 * Math.PI * i) / Math.max(entities.length, 1);
    const r = Math.min(W, H) * (entities.length <= 6 ? 0.28 : 0.36);
    return { ...e, label, shortLabel, w, h, x: W / 2 + r * Math.cos(angle), y: H / 2 + r * Math.sin(angle), vx: 0, vy: 0 };
  });
  const byId = new Map(nodes.map((n) => [n.entityId, n]));
  const edges = relations
    .map((r) => ({ ...r, src: byId.get(r.fromEntityId), dst: byId.get(r.toEntityId) }))
    .filter((e) => e.src && e.dst);

  for (let step = 0; step < 120; step++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const minGap = (a.w + b.w) * 0.54 + 36;
        const rep = dist < minGap ? (minGap - dist) * 0.65 + 9500 / (dist * dist) : 9500 / (dist * dist);
        const fx = (dx / dist) * rep, fy = (dy / dist) * rep;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    for (const e of edges) {
      const dx = e.dst.x - e.src.x, dy = e.dst.y - e.src.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ideal = Math.max(200, (e.src.w + e.dst.w) * 0.65 + 64);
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
    const stroke = isConflict ? "#f87171" : isSupersede ? "#a78bfa" : (isHi ? "#60a5fa" : "#3a4e80");
    const dash = isConflict || e.visibility === "chat" ? 'stroke-dasharray="5 3"' : "";
    const dx = e.dst.x - e.src.x, dy = e.dst.y - e.src.y;
    const dist = Math.hypot(dx, dy) || 1;
    const padDst = Math.min(dist * 0.35, Math.max(e.dst.w * 0.45, e.dst.h * 0.55));
    const x2 = e.dst.x - (dx / dist) * padDst;
    const y2 = e.dst.y - (dy / dist) * padDst;
    const mx = (e.src.x + x2) / 2, my = (e.src.y + y2) / 2;
    const relLabel = REL_LABELS[e.relationType] || e.relationType;
    const pillW = Math.max(40, relLabel.length * 12 + 16);
    html += '<g class="edge" opacity="' + (selectedEntityId && !isHi ? "0.3" : "1") + '">';
    html += '<line x1="' + e.src.x + '" y1="' + e.src.y + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + stroke + '" stroke-width="' + (isHi || isConflict || isSupersede ? 2.2 : 1.5) + '" ' + dash + ' marker-end="url(#' + (isConflict ? "arrow-conflict" : "arrow") + ')" />';
    html += '<rect x="' + (mx - pillW / 2) + '" y="' + (my - 10) + '" width="' + pillW + '" height="19" rx="9.5" fill="#0c1428" stroke="' + stroke + '" stroke-width="1" />';
    html += '<text x="' + mx + '" y="' + (my + 3) + '" fill="' + (isConflict ? "#fecaca" : "#cbd5e1") + '" font-size="11" text-anchor="middle">' + esc(relLabel) + '</text>';
    html += '</g>';
  }

  for (const n of nodes) {
    const meta = KIND_META[n.kind] || { label: n.kind, icon: "🔹", color: "#3b82f6" };
    const isSel = n.entityId === selectedEntityId;
    const isNeighbor = !selectedEntityId || isSel || edges.some((e) => (e.fromEntityId === selectedEntityId && e.toEntityId === n.entityId) || (e.toEntityId === selectedEntityId && e.fromEntityId === n.entityId));
    const borderCol = isSel ? "#ffffff" : meta.color;
    const x0 = n.x - n.w / 2;
    const y0 = n.y - n.h / 2;
    html += '<g class="node" data-id="' + esc(n.entityId) + '" style="cursor:pointer" opacity="' + (isNeighbor ? "1" : "0.4") + '">';
    html += '<title>' + esc(n.label + " (" + meta.label + ")\\n" + (n.summary || "")) + '</title>';
    html += '<rect x="' + x0 + '" y="' + y0 + '" width="' + n.w + '" height="' + n.h + '" rx="10" fill="#131c34" stroke="' + borderCol + '" stroke-width="' + (isSel ? 2.5 : 1.5) + '" />';
    html += '<rect x="' + x0 + '" y="' + y0 + '" width="5" height="' + n.h + '" rx="2.5" fill="' + meta.color + '" />';
    html += '<text x="' + (x0 + 14) + '" y="' + (y0 + 17) + '" fill="#94a3b8" font-size="10.5">' + meta.icon + ' ' + esc(meta.label) + (n.status ? ' · ' + esc(n.status) : '') + '</text>';
    html += '<text x="' + (x0 + 14) + '" y="' + (y0 + 35) + '" fill="#f8fafc" font-size="13" font-weight="600">' + esc(n.shortLabel) + '</text>';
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
    el.innerHTML = '<h3>节点详情</h3><div class="empty">点击左侧图谱中的任意卡片，查看跨群关联关系与对应知识页。</div>';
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
      '<span class="pill ' + esc(ent.visibility) + '">' + (ent.visibility === "shared" ? "🌐 团队共享" : "🔒 仅本群") + '</span>' +
    '</div>' +
    '<div class="card-content">' + esc(ent.summary) + '</div>' +
    '<div class="card-meta">来源群：' + esc(chatDisplayName(ent.originChatId)) + ' · 更新于 ' + fmtTime(ent.updatedAtMs) + '</div>' +
    '<div class="card-actions">' +
      '<button class="btn" id="btnEditEnt">编辑</button>' +
      '<button class="btn danger" id="btnDelEnt">删除</button>' +
    '</div>' +
    '<hr style="border:0;border-top:1px solid var(--border);width:100%" />' +
    '<div style="font-size:12.5px;color:var(--muted);font-weight:600">关联关系 (' + rels.length + ')</div>' +
    (rels.length === 0 ? '<div class="card-meta">暂无关联关系</div>' : rels.map((r) => {
      const from = formatEntityLabel(byId.get(r.fromEntityId)) || r.fromEntityId;
      const to = formatEntityLabel(byId.get(r.toEntityId)) || r.toEntityId;
      const rLabel = REL_LABELS[r.relationType] || r.relationType;
      return '<div class="card" style="padding:10px"><div style="font-size:12.5px"><strong>' + esc(from) + '</strong> → <em>' + esc(rLabel) + '</em> → <strong>' + esc(to) + '</strong></div><div class="card-meta">' + esc(r.summary) + '</div></div>';
    }).join("")) +
    '<div style="font-size:12.5px;color:var(--muted);font-weight:600;margin-top:6px">相关知识页 (' + mems.length + ')</div>' +
    (mems.length === 0 ? '<div class="card-meta">暂无关联知识页</div>' : mems.map((m) =>
      '<div class="card" style="padding:10px;cursor:pointer" data-open-mem="' + esc(m.memoryId) + '"><div style="font-size:13px;font-weight:600">' + esc(m.title) + ' <span class="pill ' + esc(m.trustState) + '">' + esc(TRUST_LABELS[m.trustState] || m.trustState) + '</span></div><div class="card-meta">' + esc(m.content.slice(0, 110)) + '</div></div>'
    ).join(""));

  document.getElementById("btnEditEnt").onclick = () => openEntityModal(ent);
  document.getElementById("btnDelEnt").onclick = async () => {
    if (!confirm("确定删除节点「" + formatEntityLabel(ent) + "」？")) return;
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
      '<span class="pill ' + esc(m.visibility) + '">' + (m.visibility === "shared" ? "🌐 共享" : "🔒 本群") + '</span>' +
    '</div>' +
    '<div class="card-meta">' +
      '<span class="pill ktype">' + esc(KTYPE_SHORT[m.knowledgeType || "know_what"] || "事实与规则") + '</span>' +
      '<span class="pill ' + esc(m.trustState) + '">' + esc(TRUST_LABELS[m.trustState] || m.trustState) + '</span>' +
      '<span class="pill ' + esc(m.lifecycleState) + '">' + esc(LIFE_LABELS[m.lifecycleState] || m.lifecycleState) + '</span>' +
    '</div>' +
    '<div class="card-content">' + esc(m.content.slice(0, 180)) + (m.content.length > 180 ? "…" : "") + '</div>' +
    (m.conditions ? '<div class="cond-box"><strong>适用范围：</strong>' + esc(m.conditions) + '</div>' : '') +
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
    ? '<div class="alert-box"><strong>⚠️ 该群存在 ' + bundle.meta.activeConflicts.length + ' 处口径分歧：</strong>' +
      bundle.meta.activeConflicts.map((c) => '<div style="margin-top:4px">• 「' + esc(c.titleA) + '」与「' + esc(c.titleB) + '」— ' + esc(c.summary) + '</div>').join("") +
      '</div>'
    : '';

  const namedProfiles = (bundle.memberProfiles || []).filter((p) => !isRawIdStr(p.displayName));
  const profilesHtml = namedProfiles.length > 0
    ? '<h3 style="margin:6px 0 0 0;font-size:15px">👥 成员分工与跟进概览</h3><div class="card-grid">' +
      namedProfiles.map((p) =>
        '<div class="card">' +
          '<div class="card-title">👤 ' + esc(p.displayName) + '</div>' +
          '<div class="card-meta">活跃群聊：' + esc((p.activeChats || []).map(chatDisplayName).join("、") || "-") + '</div>' +
          '<div class="card-meta">常见主题：' + esc((p.topTopics || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">负责事项：' + esc((p.ownedMatters || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">贡献知识 ' + p.contributedKnowledgeCount + ' 条 · 跟进承诺（进行中 ' + p.commitments.open + ' / 已完成 ' + p.commitments.fulfilled + ' / 逾期 ' + p.commitments.overdue + '）</div>' +
        '</div>'
      ).join("") + '</div>'
    : '';

  const itemsHtml = '<h3 style="margin:8px 0 0 0;font-size:15px">📚 该群可见知识 (' + (bundle.items || []).length + ' 条)</h3>' +
    ((bundle.items || []).length === 0
      ? '<div class="empty">该群视角下暂无沉淀知识。群内开展讨论后 Tars 会自动整理到这里。</div>'
      : '<div class="card-grid">' + bundle.items.map(renderMemoryCardHtml).join("") + '</div>');

  pane.innerHTML =
    '<div class="notice-box"><strong>当前查看群聊：</strong>' + esc(chatDisplayName(chatId)) + ' · 可访问本群知识及已授权的团队共享知识（私聊记录已自动隔离）。</div>' +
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
    tbody.innerHTML = '<tr><td colspan="5" class="empty">暂无运行记录</td></tr>';
    return;
  }
  tbody.innerHTML = traces.map((t) => {
    const dec = DECISION_LABELS[t.decisionOutcome] || t.decisionOutcome;
    const stage = t.triageStage === "fast_path" ? "直接触发" : "静默评估";
    return '<tr>' +
      '<td>' + fmtTime(t.recordedAtMs) + '</td>' +
      '<td>' + esc(chatDisplayName(t.scope.chatId)) + '</td>' +
      '<td><span class="pill">' + esc(stage) + '</span></td>' +
      '<td><strong>' + esc(dec) + '</strong></td>' +
      '<td>' + esc(t.decisionSummary || t.triageReason || "-") + '</td>' +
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
    '<h3>' + (isEdit ? "编辑图谱节点" : "新增图谱节点") + '</h3>' +
    '<label>名称<input id="fName" value="' + esc(ent?.canonicalName || "") + '" /></label>' +
    '<label>节点类型<select id="fKind">' + [
      ["matter", "📌 事项"],
      ["decision", "⚖️ 决策"],
      ["knowledge", "💡 知识"],
      ["system", "⚙️ 系统"],
      ["person", "👤 成员"],
      ["chat", "💬 群聊"],
    ].map(([k, lbl]) => '<option value="' + k + '"' + (ent?.kind === k ? " selected" : "") + '>' + lbl + '</option>').join("") + '</select></label>' +
    '<label>状态（可选，例如：进行中 / 已完成）<input id="fStatus" value="' + esc(ent?.status || "") + '" /></label>' +
    '<label>可见范围<select id="fVis"><option value="shared"' + (ent?.visibility !== "chat" ? " selected" : "") + '>🌐 团队共享</option><option value="chat"' + (ent?.visibility === "chat" ? " selected" : "") + '>🔒 仅本群可见</option></select></label>' +
    '<label>共享空间<input id="fSpace" value="' + esc(ent?.spaceId || "default") + '" /></label>' +
    '<label>简要说明<textarea id="fSummary" rows="3">' + esc(ent?.summary || "") + '</textarea></label>' +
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
    ? '<div class="alert-box">⚠️ <strong>个人权限来源提示</strong>：该内容通过个人身份读取，已默认设为「仅私有隔离」，不会暴露给任何飞书群聊。仅当你确认对团队可见或已脱敏时再切换为「团队共享」。</div>'
    : '';
  openModal(
    '<h3>' + (isEdit ? "编辑知识页" : "新建知识页") + '</h3>' +
    userIdentityWarning +
    '<label>标题<input id="mTitle" placeholder="用一句话概括核心主题" value="' + esc(mem?.title || "") + '" /></label>' +
    '<label>知识分类<select id="mKType">' + [
      ["know_what", "📋 事实与规则（结论、口径、决策、排期）"],
      ["know_why", "🔍 原因与机制（原理说明、问题归因、方案取舍）"],
      ["know_how", "🛠️ 方法与指南（操作步骤、SOP、避坑经验）"],
    ].map(([k, lbl]) => '<option value="' + k + '"' + (mem?.knowledgeType === k ? " selected" : "") + '>' + lbl + '</option>').join("") + '</select></label>' +
    '<label>适用范围与前提（可选，例如：仅适用测试环境）<input id="mCond" value="' + esc(mem?.conditions || "") + '" /></label>' +
    '<label>主题标签（逗号分隔）<input id="mTopics" placeholder="例如：发布流程, 飞书集成" value="' + esc((mem?.topics || []).join(", ")) + '" /></label>' +
    '<label>可见范围<select id="mVis"><option value="shared"' + (mem?.visibility !== "chat" ? " selected" : "") + '>🌐 团队共享</option><option value="chat"' + (mem?.visibility === "chat" ? " selected" : "") + '>🔒 仅本群/私有隔离</option></select></label>' +
    '<label>共享空间<input id="mSpace" value="' + esc(mem?.spaceId || "default") + '" /></label>' +
    '<label>正文内容（支持 Markdown 格式与 [[名称]] 关联跳转）<textarea id="mContent" rows="6">' + esc(mem?.content || "") + '</textarea></label>' +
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
    '<h3>发布新版取代「' + esc(mem.title) + '」</h3>' +
    '<div class="card-meta">旧版本会自动标记为「已有新版」并保留历史脉络，不会直接覆盖丢失。</div>' +
    '<label>新版本标题<input id="sTitle" value="' + esc(mem.title) + '" /></label>' +
    '<label>适用范围与前提<input id="sCond" value="' + esc(mem.conditions || "") + '" /></label>' +
    '<label>新版本正文<textarea id="sContent" rows="5">' + esc(mem.content) + '</textarea></label>' +
    '<label>本次更新原因<input id="sReason" placeholder="例如：评审会确认最新口径" /></label>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mSave">发布新版</button></div>'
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
  alert("已复制整库 Markdown 到剪贴板");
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
