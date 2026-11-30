# Zilu

**An open-source autonomous teammate for team chat — it knows when to speak, when to act, and when to stay quiet.**

> [!NOTE]
> Zilu is in **early active development (P0 baseline complete: M0–M4)**. Interfaces, policy schemas, and storage migrations may still change before v0.1.0.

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

## What Zilu is

Zilu is a single AI agent that joins your team's group chats as a member. Instead of waiting to be @-mentioned, it continuously follows the conversation and decides, for each discussion, whether to **act**, **observe**, or **ignore**:

- Answers questions it has grounds to answer, and says what information is missing when it does not.
- Notices unanswered questions, tasks without an owner, and stalled work, then follows up until they are resolved — with hard limits so it never turns into a nagging bot.
- Coordinates people and meetings, with human confirmation for high-impact actions.
- Records every decision (including the decision to stay silent) so behavior can be inspected, replayed against real history, and compared across models and policies.

## What Zilu is not

- Not a Q&A chatbot that replies to every message.
- Not a multi-agent platform, workflow builder, or skill marketplace.
- Not a hosted service: you run it yourself, and your chat data stays in your environment.

## Platforms & Tech Stack

- **First channel:** Feishu / Lark (self-built enterprise app, WebSocket long-connection event subscription — no public IP required), with native UX polish including CardKit streaming cards, sub-second interactive card acknowledgements, reaction-based feedback, and thread-first replies.
- **Later:** other IM platforms through channel adapters. The core agent does not depend on any IM SDK.
- **Stack:** TypeScript + Node.js (LTS), single-process modular monolith with SQLite by default.

## Documentation

Design documents are currently written in Chinese; English versions are planned.

- [Product requirements (zh-CN)](docs/zh-CN/prd.md)
- [System architecture (zh-CN)](docs/zh-CN/architecture.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## About the name

Zilu (子路) was a disciple of Confucius, remembered for *"子路无宿诺"* — he never let a promise sit overnight. Zilu aims for the same: whatever it picks up, it follows through.

## License

Licensed under the [Apache License 2.0](LICENSE).

Feishu and Lark are trademarks of their respective owners. Zilu is an independent project and is not affiliated with or endorsed by them.
