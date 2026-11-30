/**
 * Zero-CDN, self-contained HTML/CSS/JS single-page Web Console for Tars:
 * - Interactive Force-Directed Knowledge Graph (supersedes & conflict lineage)
 * - Governed Knowledge Base (Know-what/Why/How, dual states, conditions, verbatim evidences, verify & supersede)
 * - Chat-Perspective Simulator & Aggregated Member Profiles (source permission verification)
 * - Live Decision Traces, Correction Feedback Export, & Wiki-linked Markdown Export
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
<title>${botName} · 认知与知识治理控制台</title>
<style>
  :root {
    --bg: #0b1020;
    --panel: #12192e;
    --panel-2: #18223d;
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
  .tabs { display: flex; gap: 5px; flex-wrap: wrap; }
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
  button.btn.danger { border-color: rgba(248,113,113,0.4); color: var(--danger); }
  button.btn:hover { opacity: 0.92; }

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
  .pill.shared, .pill.verified, .pill.active { color: var(--accent-2); border-color: rgba(52,211,153,0.4); }
  .pill.chat, .pill.unverified, .pill.needs_review { color: var(--warn); border-color: rgba(251,191,36,0.4); }
  .pill.disputed { color: var(--danger); border-color: rgba(248,113,113,0.5); }
  .pill.superseded, .pill.archived { color: #94a3b8; border-color: #475569; text-decoration: line-through; }
  .pill.ktype { color: #c4b5fd; border-color: rgba(167,139,250,0.45); }

  .scroll-pane { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 12px; }
  .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; }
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
    font-size: 12px; color: #fde68a; background: rgba(251,191,36,0.08);
    border-left: 3px solid var(--warn); padding: 6px 10px; border-radius: 4px;
  }
  .alert-box {
    font-size: 13px; color: #fecaca; background: rgba(248,113,113,0.1);
    border: 1px solid rgba(248,113,113,0.4); padding: 10px 14px; border-radius: 8px;
  }
  .notice-box {
    font-size: 12px; color: #bfdbfe; background: rgba(91,140,255,0.1);
    border: 1px solid rgba(91,140,255,0.35); padding: 10px 14px; border-radius: 8px;
  }
  details.ev-details { font-size: 12px; color: var(--muted); }
  details.ev-details summary { cursor: pointer; color: #93c5fd; }
  .ev-quote { margin: 6px 0 0 0; padding: 6px 8px; background: var(--bg); border-radius: 6px; border: 1px solid var(--border); color: #dbeafe; }
  .card-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; color: var(--muted); align-items: center; }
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
    width: 480px;
    max-width: 92vw;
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
    <span class="brand-badge">TARS</span>
    <span id="botTitle">${botName} · 认知与知识治理控制台</span>
  </div>
  <div class="tabs">
    <button class="tab active" data-tab="graph">关系图谱</button>
    <button class="tab" data-tab="memories">知识库 &amp; 双状态</button>
    <button class="tab" data-tab="simulator">群视角 &amp; 成员画像</button>
    <button class="tab" data-tab="traces">决策轨迹</button>
    <button class="tab" data-tab="wiki">Markdown 文档</button>
  </div>
  <div class="stats-bar">
    <span>实体 <strong id="statEntities">0</strong></span>
    <span>知识 <strong id="statMemories">0</strong></span>
    <span>争议 <strong id="statDisputed" style="color:var(--danger)">0</strong></span>
    <span>纠偏 <strong id="statCorrections">0</strong></span>
    <button class="btn" id="btnRefresh">刷新</button>
  </div>
</header>

<main>
  <!-- Tab 1: Knowledge Graph -->
  <section id="view-graph" class="view active">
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

  <!-- Tab 2: Governed Knowledge Base -->
  <section id="view-memories" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <input id="memQuery" placeholder="搜索标题、正文、适用条件、主题…" style="width:220px" />
        <select id="memKType">
          <option value="">全部一级分类 (3+2)</option>
          <option value="know_what">Know-what（事实/口径/规则/承诺）</option>
          <option value="know_why">Know-why（原理/机制/归因）</option>
          <option value="know_how">Know-how（方法/SOP/避坑）</option>
        </select>
        <select id="memTrust">
          <option value="">全部可信状态</option>
          <option value="verified">已验证 (verified)</option>
          <option value="unverified">待验证 (unverified)</option>
          <option value="disputed">有争议 (disputed)</option>
        </select>
        <select id="memLife">
          <option value="">全部生命周期</option>
          <option value="active">生效中 (active)</option>
          <option value="needs_review">待复核 (needs_review)</option>
          <option value="superseded">已取代 (superseded)</option>
          <option value="archived">已归档 (archived)</option>
        </select>
        <button class="btn primary" id="btnNewMemory">+ 新增知识单元</button>
      </div>
      <div class="scroll-pane">
        <div class="card-grid" id="memoryGrid"></div>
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

  <!-- Tab 4: Traces & Corrections -->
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

  <!-- Tab 5: Markdown Wiki Export -->
  <section id="view-wiki" class="view">
    <div class="graph-layout">
      <div class="toolbar">
        <button class="btn primary" id="btnCopyMd">复制 Markdown</button>
        <button class="btn" id="btnDownloadMd">下载 .md 文档</button>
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
let authToken = localStorage.getItem("tars_web_token") || "";
let graphData = { entities: [], relations: [], memories: [], memoryRelations: [] };
let overviewData = null;
let selectedEntityId = null;

const COLORS = {
  matter: "#f59e0b",
  person: "#38bdf8",
  decision: "#a78bfa",
  knowledge: "#34d399",
  system: "#fb7185",
  chat: "#94a3b8",
};

async function api(url, opts = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
  if (authToken) headers["authorization"] = "Bearer " + authToken;
  const res = await fetch(url, Object.assign({}, opts, { headers }));
  if (res.status === 401) {
    const t = prompt("请输入 TARS_WEB_TOKEN 访问令牌：");
    if (t) {
      authToken = t.trim();
      localStorage.setItem("tars_web_token", authToken);
      return api(url, opts);
    }
    throw new Error("Unauthorized");
  }
  if (!res.ok) throw new Error(await res.text());
  const ct = res.headers.get("content-type") || "";
  return ct.includes("application/json") ? res.json() : res.text();
}

function fmtTime(ms) { return new Date(ms).toLocaleString("zh-CN", { hour12: false }); }
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
    document.getElementById("botTitle").textContent = ov.botName + " · 认知与知识治理控制台";
  }

  populateSelects(ov);
  renderGraph();
  renderMemories();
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

function renderGraph() {
  const svg = document.getElementById("graphSvg");
  const rect = svg.getBoundingClientRect();
  const W = Math.max(rect.width || 800, 400);
  const H = Math.max(rect.height || 520, 320);

  const entities = graphData.entities || [];
  const relations = graphData.relations || [];
  if (entities.length === 0) {
    svg.innerHTML = '<text x="50%" y="50%" fill="#8ea0c9" text-anchor="middle" font-size="14">暂无实体节点。发几条工作消息或点击「+ 新增实体」即可开始构建图谱。</text>';
    return;
  }

  const nodes = entities.map((e, i) => {
    const angle = (2 * Math.PI * i) / Math.max(entities.length, 1);
    const r = Math.min(W, H) * 0.32;
    return { ...e, x: W / 2 + r * Math.cos(angle), y: H / 2 + r * Math.sin(angle), vx: 0, vy: 0 };
  });
  const byId = new Map(nodes.map((n) => [n.entityId, n]));
  const edges = relations
    .map((r) => ({ ...r, src: byId.get(r.fromEntityId), dst: byId.get(r.toEntityId) }))
    .filter((e) => e.src && e.dst);

  for (let step = 0; step < 90; step++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const rep = 4200 / (dist * dist);
        const fx = (dx / dist) * rep, fy = (dy / dist) * rep;
        a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
      }
    }
    for (const e of edges) {
      const dx = e.dst.x - e.src.x, dy = e.dst.y - e.src.y;
      const dist = Math.hypot(dx, dy) || 1;
      const f = (dist - 135) * 0.04;
      const fx = (dx / dist) * f, fy = (dy / dist) * f;
      e.src.vx += fx; e.src.vy += fy; e.dst.vx -= fx; e.dst.vy -= fy;
    }
    for (const n of nodes) {
      n.vx += (W / 2 - n.x) * 0.008;
      n.vy += (H / 2 - n.y) * 0.008;
      n.x = Math.max(54, Math.min(W - 54, n.x + n.vx * 0.4));
      n.y = Math.max(40, Math.min(H - 54, n.y + n.vy * 0.4));
      n.vx *= 0.7; n.vy *= 0.7;
    }
  }

  let html = '<defs><marker id="arrow" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#4e6296" /></marker></defs>';
  for (const e of edges) {
    const isConflict = e.relationType === "conflicts_with";
    const isSupersede = e.relationType === "supersedes";
    const stroke = isConflict ? "#f87171" : isSupersede ? "#a78bfa" : "#3c4f82";
    const dash = isConflict || e.visibility === "chat" ? 'stroke-dasharray="4 3"' : "";
    const mx = (e.src.x + e.dst.x) / 2, my = (e.src.y + e.dst.y) / 2;
    html += '<g class="edge">';
    html += '<line x1="' + e.src.x + '" y1="' + e.src.y + '" x2="' + e.dst.x + '" y2="' + e.dst.y + '" stroke="' + stroke + '" stroke-width="' + (isConflict || isSupersede ? 2.2 : 1.5) + '" ' + dash + ' marker-end="url(#arrow)" />';
    html += '<text x="' + mx + '" y="' + (my - 4) + '" fill="' + (isConflict ? "#fca5a5" : "#7f93c2") + '" font-size="10" text-anchor="middle">' + esc(e.relationType) + '</text>';
    html += '</g>';
  }
  for (const n of nodes) {
    const color = COLORS[n.kind] || "#5b8cff";
    const isSel = n.entityId === selectedEntityId;
    const stroke = isSel ? "#ffffff" : (n.visibility === "shared" ? "#34d399" : "#fbbf24");
    const radius = n.kind === "matter" ? 18 : n.kind === "chat" ? 16 : 14;
    html += '<g class="node" data-id="' + esc(n.entityId) + '" style="cursor:pointer">';
    html += '<circle cx="' + n.x + '" cy="' + n.y + '" r="' + radius + '" fill="' + color + '" fill-opacity="0.22" stroke="' + stroke + '" stroke-width="' + (isSel ? 3 : 2) + '" />';
    html += '<circle cx="' + n.x + '" cy="' + n.y + '" r="5" fill="' + color + '" />';
    html += '<text x="' + n.x + '" y="' + (n.y + radius + 14) + '" fill="#e6ecff" font-size="12" text-anchor="middle">' + esc(n.canonicalName.slice(0, 18)) + '</text>';
    html += '</g>';
  }
  svg.innerHTML = html;
  svg.querySelectorAll("g.node").forEach((g) => {
    g.addEventListener("click", () => {
      selectedEntityId = g.getAttribute("data-id");
      renderGraph();
      renderInspector(selectedEntityId);
    });
  });
}

function renderInspector(entityId) {
  const el = document.getElementById("inspector");
  const ent = (graphData.entities || []).find((e) => e.entityId === entityId);
  if (!ent) {
    el.innerHTML = '<h3>节点详情</h3><div class="empty">请选择一个节点</div>';
    return;
  }
  const byId = new Map(graphData.entities.map((e) => [e.entityId, e]));
  const rels = (graphData.relations || []).filter((r) => r.fromEntityId === entityId || r.toEntityId === entityId);
  const mems = (graphData.memories || []).filter((m) => (m.entityIds || []).includes(entityId));

  el.innerHTML =
    '<h3>' + esc(ent.canonicalName) + '</h3>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      '<span class="pill">' + esc(ent.kind) + '</span>' +
      (ent.status ? '<span class="pill">' + esc(ent.status) + '</span>' : '') +
      '<span class="pill ' + esc(ent.visibility) + '">' + (ent.visibility === "shared" ? "共享:" + esc(ent.spaceId || "default") : "仅本群") + '</span>' +
    '</div>' +
    '<div class="card-content">' + esc(ent.summary) + '</div>' +
    '<div class="card-meta">来源群：' + esc(ent.originChatId) + ' · 更新于 ' + fmtTime(ent.updatedAtMs) + '</div>' +
    '<div class="card-actions">' +
      '<button class="btn" id="btnEditEnt">编辑</button>' +
      '<button class="btn danger" id="btnDelEnt">删除</button>' +
    '</div>' +
    '<hr style="border:0;border-top:1px solid var(--border);width:100%" />' +
    '<div style="font-size:12px;color:var(--muted);font-weight:600">关联关系 (' + rels.length + ')</div>' +
    (rels.length === 0 ? '<div class="card-meta">暂无关联边</div>' : rels.map((r) => {
      const from = byId.get(r.fromEntityId)?.canonicalName || r.fromEntityId;
      const to = byId.get(r.toEntityId)?.canonicalName || r.toEntityId;
      return '<div class="card" style="padding:8px"><div style="font-size:12px"><strong>' + esc(from) + '</strong> → <em>' + esc(r.relationType) + '</em> → <strong>' + esc(to) + '</strong></div><div class="card-meta">' + esc(r.summary) + '</div></div>';
    }).join("")) +
    '<div style="font-size:12px;color:var(--muted);font-weight:600;margin-top:6px">关联知识单元 (' + mems.length + ')</div>' +
    (mems.length === 0 ? '<div class="card-meta">暂无关联知识</div>' : mems.map((m) =>
      '<div class="card" style="padding:8px"><div style="font-size:12px;font-weight:600">' + esc(m.title) + ' <span class="pill ' + esc(m.trustState) + '">' + esc(m.trustState) + '</span></div><div class="card-meta">' + esc(m.content) + '</div></div>'
    ).join(""));

  document.getElementById("btnEditEnt").onclick = () => openEntityModal(ent);
  document.getElementById("btnDelEnt").onclick = async () => {
    if (!confirm("确定删除实体「" + ent.canonicalName + "」？")) return;
    await api("/api/entities/" + encodeURIComponent(ent.entityId), { method: "DELETE" });
    selectedEntityId = null;
    await refreshAll();
  };
}

function renderMemoryCardHtml(m, showActions) {
  const evHtml = (m.evidences && m.evidences.length > 0)
    ? '<details class="ev-details"><summary>查看原文依据 (' + m.evidences.length + ' 条)</summary>' +
      m.evidences.map((ev) => '<div class="ev-quote">「' + esc(ev.quote) + '」<div class="card-meta" style="margin-top:4px">' + esc(ev.authorId) + ' · ' + esc(ev.chatId) + ' · ' + fmtTime(ev.occurredAtMs) + '</div></div>').join("") +
      '</details>'
    : '';
  const commitHtml = m.commitment
    ? '<div class="card-meta"><span>承诺：责任人 <strong>' + esc(m.commitment.ownerName || "未指定") + '</strong> · 状态 ' + esc(m.commitment.fulfillmentStatus) + (m.commitment.dueAtMs ? ' · 截止 ' + new Date(m.commitment.dueAtMs).toISOString().slice(0, 10) : '') + '</span></div>'
    : '';
  return '<div class="card ' + (m.trustState === "disputed" ? "disputed-card" : "") + '">' +
    '<div class="card-head">' +
      '<div class="card-title">' + (m.pinned ? "📌 " : "") + esc(m.title) + '</div>' +
      '<span class="pill ' + esc(m.visibility) + '">' + (m.visibility === "shared" ? "共享:" + esc(m.spaceId || "default") : "仅本群") + '</span>' +
    '</div>' +
    '<div class="card-meta">' +
      '<span class="pill ktype">' + esc(m.knowledgeType || "know_what") + '</span>' +
      '<span class="pill ' + esc(m.trustState) + '">' + esc(m.trustState) + '</span>' +
      '<span class="pill ' + esc(m.lifecycleState) + '">' + esc(m.lifecycleState) + '</span>' +
      '<span class="pill">' + esc(m.originType || "extracted") + '</span>' +
      (m.topics || []).map((t) => '<span class="pill">#' + esc(t) + '</span>').join("") +
    '</div>' +
    '<div class="card-content">' + esc(m.content) + '</div>' +
    (m.conditions ? '<div class="cond-box"><strong>适用条件：</strong>' + esc(m.conditions) + '</div>' : '') +
    commitHtml +
    evHtml +
    '<div class="card-meta"><span>来源：' + esc(m.originChatId) + '</span><span>' + fmtTime(m.updatedAtMs) + '</span></div>' +
    (showActions ? (
      '<div class="card-actions">' +
        (m.trustState !== "verified" ? '<button class="btn success" data-verify="' + esc(m.memoryId) + '">✓ 标记已验证</button>' : '') +
        (m.lifecycleState === "active" ? '<button class="btn" data-supersede="' + esc(m.memoryId) + '">发新版取代</button>' : '') +
        '<button class="btn" data-pin="' + esc(m.memoryId) + '">' + (m.pinned ? "取消置顶" : "置顶") + '</button>' +
        '<button class="btn" data-edit="' + esc(m.memoryId) + '">编辑</button>' +
        '<button class="btn danger" data-del="' + esc(m.memoryId) + '">删除</button>' +
      '</div>'
    ) : '') +
  '</div>';
}

function renderMemories() {
  const q = document.getElementById("memQuery").value.trim().toLowerCase();
  const kt = document.getElementById("memKType").value;
  const tr = document.getElementById("memTrust").value;
  const lf = document.getElementById("memLife").value;
  const list = (graphData.memories || []).filter((m) => {
    if (kt && m.knowledgeType !== kt) return false;
    if (tr && m.trustState !== tr) return false;
    if (lf && m.lifecycleState !== lf) return false;
    if (q && !(m.title + " " + m.content + " " + (m.conditions || "") + " " + (m.topics || []).join(" ")).toLowerCase().includes(q)) return false;
    return true;
  });
  const grid = document.getElementById("memoryGrid");
  if (list.length === 0) {
    grid.innerHTML = '<div class="empty">暂无匹配的知识单元。</div>';
    return;
  }
  grid.innerHTML = list.map((m) => renderMemoryCardHtml(m, true)).join("");

  grid.querySelectorAll("[data-verify]").forEach((b) => {
    b.onclick = async () => {
      await api("/api/memories/" + encodeURIComponent(b.getAttribute("data-verify")) + "/verify", { method: "POST" });
      await refreshAll();
    };
  });
  grid.querySelectorAll("[data-supersede]").forEach((b) => {
    b.onclick = () => {
      const m = list.find((x) => x.memoryId === b.getAttribute("data-supersede"));
      openSupersedeModal(m);
    };
  });
  grid.querySelectorAll("[data-pin]").forEach((b) => {
    b.onclick = async () => {
      const m = list.find((x) => x.memoryId === b.getAttribute("data-pin"));
      await api("/api/memories/" + encodeURIComponent(m.memoryId), { method: "PATCH", body: JSON.stringify({ pinned: !m.pinned }) });
      await refreshAll();
    };
  });
  grid.querySelectorAll("[data-edit]").forEach((b) => {
    b.onclick = () => {
      const m = list.find((x) => x.memoryId === b.getAttribute("data-edit"));
      openMemoryModal(m);
    };
  });
  grid.querySelectorAll("[data-del]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("确认删除这条知识单元？")) return;
      await api("/api/memories/" + encodeURIComponent(b.getAttribute("data-del")), { method: "DELETE" });
      await refreshAll();
    };
  });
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
    ? '<h3 style="margin:6px 0 0 0;font-size:14px">成员聚合画像（由关联事实与承诺动态聚合，非单句贴标签）</h3><div class="card-grid">' +
      bundle.memberProfiles.map((p) =>
        '<div class="card">' +
          '<div class="card-title">' + esc(p.displayName) + '</div>' +
          '<div class="card-meta">活跃群：' + esc((p.activeChats || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">常见主题：' + esc((p.topTopics || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">负责事项：' + esc((p.ownedMatters || []).join("、") || "-") + '</div>' +
          '<div class="card-meta">关联知识 ' + p.contributedKnowledgeCount + ' 条 · 承诺（进行中 ' + p.commitments.open + ' / 已兑现 ' + p.commitments.fulfilled + ' / 逾期 ' + p.commitments.overdue + '）</div>' +
        '</div>'
      ).join("") + '</div>'
    : '';

  const itemsHtml = '<h3 style="margin:8px 0 0 0;font-size:14px">该群可见的知识结果包 (' + (bundle.items || []).length + ' 条，已做依据级权限过滤)</h3>' +
    ((bundle.items || []).length === 0
      ? '<div class="empty">该群视角下暂无可见知识单元。</div>'
      : '<div class="card-grid">' + bundle.items.map((m) => renderMemoryCardHtml(m, false)).join("") + '</div>');

  pane.innerHTML =
    '<div class="notice-box"><strong>来源覆盖与盲区声明：</strong>' + esc(bundle.meta.coverageLedger.blindSpotNotice) + '</div>' +
    conflictsHtml +
    profilesHtml +
    itemsHtml;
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
      '<td>' + esc(t.scope.chatId) + (t.scope.threadId ? "<br/><small>" + esc(t.scope.threadId) + "</small>" : "") + '</td>' +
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
  if (e.target.id === "modalBackdrop") closeModal();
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
  const isEdit = Boolean(mem);
  openModal(
    '<h3>' + (isEdit ? "编辑知识单元" : "新增知识单元") + '</h3>' +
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
    '<label>结论正文<textarea id="mContent" rows="4">' + esc(mem?.content || "") + '</textarea></label>' +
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
    if (isEdit) await api("/api/memories/" + encodeURIComponent(mem.memoryId), { method: "PATCH", body: JSON.stringify(payload) });
    else await api("/api/memories", { method: "POST", body: JSON.stringify(payload) });
    closeModal();
    await refreshAll();
  };
}

function openSupersedeModal(mem) {
  openModal(
    '<h3>发布新版本取代「' + esc(mem.title) + '」</h3>' +
    '<div class="card-meta">旧版本将被标为 superseded 并保留演进链，不会被覆盖删除。</div>' +
    '<label>新版本标题<input id="sTitle" value="' + esc(mem.title) + '" /></label>' +
    '<label>适用条件<input id="sCond" value="' + esc(mem.conditions || "") + '" /></label>' +
    '<label>新版本结论<textarea id="sContent" rows="4">' + esc(mem.content) + '</textarea></label>' +
    '<label>变更原因<input id="sReason" placeholder="例如：评审会确认最新口径" /></label>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" id="mCancel">取消</button><button class="btn primary" id="mSave">发布并取代旧版</button></div>'
  );
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mSave").onclick = async () => {
    await api("/api/memories/" + encodeURIComponent(mem.memoryId) + "/supersede", {
      method: "POST",
      body: JSON.stringify({
        title: document.getElementById("sTitle").value.trim(),
        conditions: document.getElementById("sCond").value.trim(),
        content: document.getElementById("sContent").value.trim(),
        reason: document.getElementById("sReason").value.trim(),
      }),
    });
    closeModal();
    await refreshAll();
  };
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.getAttribute("data-tab");
    document.getElementById("view-" + target).classList.add("active");
    if (target === "graph") renderGraph();
    if (target === "simulator") runSimulator();
  });
});

document.getElementById("btnRefresh").onclick = refreshAll;
document.getElementById("btnNewEntity").onclick = () => openEntityModal(null);
document.getElementById("btnNewMemory").onclick = () => openMemoryModal(null);
document.getElementById("btnRunSim").onclick = runSimulator;
["graphQuery", "graphKind", "graphVis", "graphSpace"].forEach((id) => {
  document.getElementById(id).addEventListener("change", refreshAll);
});
["memQuery", "memKType", "memTrust", "memLife"].forEach((id) => {
  document.getElementById(id).addEventListener("input", renderMemories);
  document.getElementById(id).addEventListener("change", renderMemories);
});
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
document.getElementById("btnDownloadCorr").onclick = async () => {
  const txt = await api("/api/corrections?format=jsonl");
  const blob = new Blob([txt], { type: "application/x-ndjson;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "tars-corrections.jsonl";
  a.click();
};

refreshAll().catch((err) => {
  if (REQUIRES_AUTH) return;
  console.error(err);
});
</script>
</body>
</html>`;
}
