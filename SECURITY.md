# Security Policy

Tars processes live team conversations and can execute actions in your workspace IM. Security and data boundaries are treated as core product requirements.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately via GitHub Security Advisories on this repository (once enabled), or email the maintainer at `heyudev@gmail.com` with:

- A description of the vulnerability and its potential impact
- Steps to reproduce (using synthetic data only — never include real customer or team chat logs)
- Any suggested fix or mitigation, if available

## Scope & Threat Model Notes

Key security boundaries in Tars include:

- **Untrusted chat input (prompt injection):** Group messages, cards, and documents are untrusted data. Deterministic policy gates — not prompts — enforce channel allowlists, action tiers (L1/L2), rate limits, and confirmation checks.
- **Workspace and chat isolation:** Context and memory queries are scoped by workspace, channel, and chat to prevent cross-chat leakage.
- **Self-hosted data ownership:** Tars sends no telemetry by default. Chat content is only transmitted to the IM platform and the model provider configured by the deployer.
- **Credentials:** App secrets and API keys must be supplied via environment variables or mounted secret files, never committed to source control.
