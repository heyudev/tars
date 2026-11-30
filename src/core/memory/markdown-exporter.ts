import type { KnowledgeBundle, MemoryGraphContext } from "../types/memory.js";

function sanitizeMermaidId(id: string): string {
  return `n_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

function escapeMermaidLabel(label: string): string {
  return label.replace(/"/g, "'").replace(/[\r\n]+/g, " ").slice(0, 48);
}

/**
 * Generates a Mermaid flowchart visualizing the entity-relation graph and memory version/conflict lineage.
 */
export function exportGraphToMermaid(ctx: MemoryGraphContext): string {
  const lines: string[] = ["graph LR"];
  for (const entity of ctx.entities) {
    const nodeId = sanitizeMermaidId(entity.entityId);
    const label = escapeMermaidLabel(`[${entity.kind}] ${entity.canonicalName}`);
    lines.push(`  ${nodeId}["${label}"]`);
  }
  const knownIds = new Set(ctx.entities.map((e) => e.entityId));
  for (const rel of ctx.relations) {
    if (!knownIds.has(rel.fromEntityId) || !knownIds.has(rel.toEntityId)) {
      continue;
    }
    const fromId = sanitizeMermaidId(rel.fromEntityId);
    const toId = sanitizeMermaidId(rel.toEntityId);
    lines.push(`  ${fromId} -->|${rel.relationType}| ${toId}`);
  }
  return lines.join("\n");
}

/**
 * Renders Tars's governed knowledge base (MECE Know-what / Know-why / Know-how,
 * dual states, applicable conditions, verbatim evidences, supersedes/conflict chains,
 * and entity graph) into a self-contained, wiki-linked Markdown document.
 */
export function exportKnowledgeMarkdown(
  ctx: MemoryGraphContext,
  options?: {
    readonly title?: string;
    readonly generatedAtIso?: string;
    readonly bundle?: KnowledgeBundle;
  },
): string {
  const title = options?.title ?? "Tars 团队记忆与知识图谱";
  const generatedAt = options?.generatedAtIso ?? new Date().toISOString();
  const entityById = new Map(ctx.entities.map((e) => [e.entityId, e]));
  const memoryById = new Map(ctx.memories.map((m) => [m.memoryId, m]));
  const memRelations = ctx.memoryRelations ?? options?.bundle?.memoryRelations ?? [];

  const lines: string[] = [
    `# ${title}`,
    "",
    `> 生成时间：${generatedAt} | 实体数：${ctx.entities.length} | 实体关系：${ctx.relations.length} | 知识单元：${ctx.memories.length} | 版本/冲突链：${memRelations.length}`,
    "",
  ];

  // Global blind spot / conflict notices if bundle metadata is available.
  if (options?.bundle) {
    lines.push(`> **覆盖边界**：${options.bundle.meta.coverageLedger.blindSpotNotice}`, "");
    if (options.bundle.meta.activeConflicts.length > 0) {
      lines.push("## ⚠️ 未决争议告警", "");
      for (const c of options.bundle.meta.activeConflicts) {
        lines.push(`- **${c.titleA}** ⚔️ **${c.titleB}**：${c.summary}`);
      }
      lines.push("");
    }
  }

  // 1. Relationship Graph (Mermaid)
  lines.push("## 1. 实体关系图谱", "");
  if (ctx.entities.length === 0) {
    lines.push("_暂无已沉淀的实体与关系。_", "");
  } else {
    lines.push("```mermaid", exportGraphToMermaid(ctx), "```", "");
  }

  // 2. Active Matters
  const matters = ctx.entities.filter((e) => e.kind === "matter");
  lines.push("## 2. 跟踪中的事项", "");
  if (matters.length === 0) {
    lines.push("_暂无记录事项。_", "");
  } else {
    lines.push(
      "| 事项 | 状态 | 可见范围 | 来源群 | 摘要 |",
      "|---|---|---|---|---|",
    );
    for (const m of matters) {
      const scope =
        m.visibility === "shared"
          ? `共享 (${m.spaceId ?? "default"})`
          : "仅本群";
      lines.push(
        `| [[${m.canonicalName}]] | ${m.status ?? "Open"} | ${scope} | \`${m.originChatId}\` | ${m.summary.replace(/\|/g, "\\|")} |`,
      );
    }
    lines.push("");
  }

  // 3. MECE Primary Knowledge Sections (Know-what / Know-why / Know-how)
  const sections: Array<{ key: string; heading: string }> = [
    { key: "know_what", heading: "3. Know-what · 事实、口径、规则与决策承诺" },
    { key: "know_why", heading: "4. Know-why · 原理、机制与因果归因" },
    { key: "know_how", heading: "5. Know-how · 方法、SOP 与避坑经验" },
  ];

  for (const sec of sections) {
    lines.push(`## ${sec.heading}`, "");
    const entries = ctx.memories.filter((m) => m.knowledgeType === sec.key);
    if (entries.length === 0) {
      lines.push("_暂无记录。_", "");
      continue;
    }
    for (const mem of entries) {
      const scopeTag =
        mem.visibility === "shared"
          ? `共享:${mem.spaceId ?? "default"}`
          : `私密:${mem.originChatId}`;
      const linkedNames = mem.entityIds
        .map((id) => entityById.get(id)?.canonicalName)
        .filter((n): n is string => Boolean(n))
        .map((n) => `[[${n}]]`);
      lines.push(
        `### ${mem.pinned ? "📌 " : ""}${mem.title}`,
        `- **双状态**：\`${mem.trustState}\` × \`${mem.lifecycleState}\` | **来源方式**：\`${mem.originType}\` | **作用域**：\`${scopeTag}\`${mem.secondaryType ? ` | **细类**：\`${mem.secondaryType}\`` : ""}`,
        ...(mem.topics.length > 0
          ? [`- **主题标签**：${mem.topics.map((t) => `#${t}`).join(" ")}`]
          : []),
        ...(mem.conditions ? [`- **适用条件**：${mem.conditions}`] : []),
        ...(mem.commitment
          ? [
              `- **承诺记账**：责任人=${mem.commitment.ownerName ?? "未指定"} | 状态=\`${mem.commitment.fulfillmentStatus}\`${mem.commitment.dueAtMs ? ` | 截止=${new Date(mem.commitment.dueAtMs).toISOString().slice(0, 10)}` : ""}`,
            ]
          : []),
        ...(mem.supersedesMemoryId
          ? [
              `- **取代旧版**：${memoryById.get(mem.supersedesMemoryId)?.title ?? mem.supersedesMemoryId}`,
            ]
          : []),
        ...(linkedNames.length > 0
          ? [`- **关联实体**：${linkedNames.join("、")}`]
          : []),
        "",
        mem.content,
        "",
      );
      if (mem.evidences.length > 0) {
        lines.push("**原文依据**：");
        for (const ev of mem.evidences) {
          lines.push(
            `> 「${ev.quote}」 — ${ev.authorId}（\`${ev.chatId}\`, ${new Date(ev.occurredAtMs).toISOString().slice(0, 16).replace("T", " ")}）`,
          );
        }
        lines.push("");
      }
    }
  }

  // 4. Version & Conflict Lineage
  lines.push("## 6. 知识版本演进与争议链", "");
  if (memRelations.length === 0) {
    lines.push("_暂无版本取代或冲突记录。_", "");
  } else {
    lines.push("| 起点知识 | 关系 | 目标知识 | 说明 |", "|---|---|---|---|");
    for (const mr of memRelations) {
      const from = memoryById.get(mr.fromMemoryId)?.title ?? mr.fromMemoryId;
      const to = memoryById.get(mr.toMemoryId)?.title ?? mr.toMemoryId;
      lines.push(`| ${from} | \`${mr.relationType}\` | ${to} | ${mr.summary} |`);
    }
    lines.push("");
  }

  // 5. Raw Entity Relation Ledger
  lines.push("## 7. 实体关系清单", "");
  if (ctx.relations.length === 0) {
    lines.push("_暂无关系记录。_", "");
  } else {
    lines.push(
      "| 起点 | 关系 | 终点 | 作用域 | 说明 |",
      "|---|---|---|---|---|",
    );
    for (const r of ctx.relations) {
      const from = entityById.get(r.fromEntityId)?.canonicalName ?? r.fromEntityId;
      const to = entityById.get(r.toEntityId)?.canonicalName ?? r.toEntityId;
      const scope =
        r.visibility === "shared"
          ? `共享:${r.spaceId ?? "default"}`
          : `仅本群:${r.originChatId}`;
      lines.push(
        `| [[${from}]] | \`${r.relationType}\` | [[${to}]] | ${scope} | ${r.summary.replace(/\|/g, "\\|")} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}
