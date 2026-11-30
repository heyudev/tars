<p align="left">
  <img src="assets/tars-logo.svg" alt="Tars" width="380" />
</p>

# Tars

**An open-source autonomous teammate for team chat — it knows when to speak, when to act, and when to stay quiet.**

> [!NOTE]
> Tars is in **active development** (core autonomous pipeline, Feishu/Lark adapter, dual-track ambient memory graph, embedded Web Console, and offline replay harness). Interfaces, policy schemas, and storage migrations may still evolve before v0.1.0.

## Quick start (offline replay benchmark)

Try the synthetic replay benchmark locally without any API keys:

```bash
pnpm install
pnpm run check
pnpm run replay -- run \
  --events examples/replay/events.jsonl \
  --policy config/policy.example.json \
  --mode recorded \
  --recorded examples/replay/recorded-responses.json \
  --labels examples/replay/labels.jsonl
```

To run against a Feishu / Lark self-built app, copy `.env.example` to `.env`, configure `config/policy.example.json`, and run `pnpm run build && pnpm start`.

When running, Tars also starts an embedded Web Console (default `http://127.0.0.1:3800`, configurable via `TARS_WEB_*`) to inspect and curate its **entity relationship graph**, **shared & chat-scoped memory / knowledge base**, **live decision traces**, and **Markdown wiki export** (`pnpm run export:wiki`).

## What Tars is

Tars is a single AI agent that joins your team's group chats as a member. Instead of waiting to be @-mentioned, it continuously follows the conversation and decides, for each discussion, whether to **act**, **observe**, or **ignore**:

- Answers questions it has grounds to answer, and says what information is missing when it does not.
- Notices unanswered questions, tasks without an owner, and stalled work, then follows up until they are resolved — with hard limits so it never turns into a nagging bot.
- Coordinates people and meetings, with human confirmation for high-impact actions.
- Records every decision (including the decision to stay silent) so behavior can be inspected, replayed against real history, and compared across models and policies.

## What Tars is not

- Not a Q&A chatbot that replies to every message.
- Not a multi-agent platform, workflow builder, or skill marketplace.
- Not a hosted service: you run it yourself, and your chat data stays in your environment.

## Platforms & Tech Stack

- **First channel:** Feishu / Lark (self-built enterprise app, WebSocket long-connection event subscription — no public IP required), with native UX polish including CardKit 2.0 streaming cards, sub-second interactive card acknowledgements, reaction-based feedback, adaptive quote/thread replies, and silent on-join history backfill with opt-in summary cards.
- **Dual-track cognitive memory:** Silently absorbs facts, matters, decisions, and knowledge across chats into a permissioned entity-relation graph (chat-private isolation + configurable shared spaces), surfaced in the built-in Web Console and exportable as wiki-linked Markdown.
- **Later:** other IM platforms through channel adapters. The core agent does not depend on any IM SDK.
- **Stack:** TypeScript + Node.js (LTS), single-process modular monolith with SQLite by default.

## Documentation

Design documents are currently written in Chinese; English versions are planned.

- [Product requirements (zh-CN)](docs/zh-CN/prd.md)
- [System architecture (zh-CN)](docs/zh-CN/architecture.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## About the name

Inspired by **TARS** from *Interstellar* — a dependable, observant teammate with tunable directness who keeps track of the big picture across parallel threads and steps in right when it matters.

## License

Licensed under the [Apache License 2.0](LICENSE).

Feishu and Lark are trademarks of their respective owners. Tars is an independent project and is not affiliated with or endorsed by them.
