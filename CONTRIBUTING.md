# Contributing to Tars

Thank you for your interest in contributing to Tars.

> Tars is currently in its early design and scaffolding phase. Before opening a large pull request, please open an issue to align on scope and architecture.

## Core Principles for Contributors

1. **Keep the collaboration core IM-agnostic.**  
   Code under the core agent kernel must not import any platform SDK (such as `@larksuiteoapi/node-sdk`) or vendor-specific model SDK directly. Platform-specific behavior (such as Feishu CardKit streaming or callback handling) belongs behind channel adapter interfaces and capability declarations.
2. **Never commit real chat logs or secrets.**  
   Issues, pull requests, test fixtures, and replay benchmarks must only use synthetic data or data processed through the redaction pipeline with participant consent. Never include real tokens, app secrets, user IDs, or private group messages.
3. **Preserve deterministic guardrails.**  
   Models propose actions; deterministic policy gates decide whether they can execute. Changes must not weaken scope isolation, rate limits, or L2 confirmation checks.
4. **Verify failure paths first.**  
   When adding behavior, test edge and failure cases (duplicate event delivery, timeouts, stale drafts when new messages arrive, malformed model output, unauthorized actions) before happy paths.

## Language & Style

- **Code, comments, commit messages, PRs, and issues:** English.
- **Design docs:** Currently maintained in Chinese under `docs/zh-CN/`; English translations under `docs/en/` are welcome once interfaces stabilize.
- **Commits:** Clear, imperative subject lines (e.g. `docs: add Feishu streaming UX design`, `feat(feishu): handle card callback ack within 500ms`).

## License

By contributing to Tars, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).
