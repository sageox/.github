# Agent files guard

Stops anyone outside SageOx from changing the files that steer AI agents in our public repos. Agent instructions run with our credentials in every agent session, so an outside edit is a prompt-injection path. This check makes the rule hold for people too, not just for Devin.

```mermaid
flowchart TD
  PR[PR opened or updated] --> Q{Merge-queue branch<br/>in this repo?}
  Q -- yes --> Pass[Pass]
  Q -- no --> A{PR author and every<br/>commit author in sageox org<br/>or a trusted bot?}
  A -- yes --> Pass
  A -- no --> F{Changes a protected file<br/>or a file one references?}
  F -- no --> Pass
  F -- yes --> Fail[Fail + comment listing files to drop]
```

## What is protected

- Instruction files at any depth: `AGENTS.md`, `AGENT.md`, `CLAUDE.md`, `GEMINI.md`, `SKILL.md`, `.cursorrules`, `.windsurfrules`, `.clinerules`, `.mcp.json`, `mcp.json`, `.github/copilot-instructions.md`.
- Anything under `.agents/`, `.amp/`, `.claude/`, `.claude-plugin/`, `claude-plugin/`, `.codex/`, `.continue/`, `.cursor/`, `.cursor-plugin/`, `cursor-plugin/`, `.devin/`, `.gemini/`, `.goose/`, `.roo/`, `.windsurf/`, `skills/`, `.github/instructions/`, `.github/prompts/`, `.github/agents/`.
- `.github/workflows/agent-files-guard.yml` itself.
- **Directly referenced files:** anything the base-branch versions of those files link to (`[x](path)`), `@`-import, name as a backticked `.md` path, or run from a hook config. Only one level deep. In `sageox/ox` this adds 22 files today, including `README.md`, `CONTRIBUTING.md` and `CHANGELOG.md`.

## Who is trusted

- The PR author when GitHub marks them `OWNER` or `MEMBER` of the org.
- Every other commit author who is a public org member, or a private member when `members-token` is set.
- Bots in `trusted-bots` (default `devin-ai-integration[bot]`). Other bots (Dependabot, Renovate) are untrusted for protected files.
- Commits whose author email is not linked to a GitHub account are untrusted. Emails and `Co-Authored-By` lines are never trusted.

## Use

Copy [`.github/workflows/agent-files-guard.yml`](../../.github/workflows/agent-files-guard.yml) into the repo (it is also offered as an org workflow template), then make the `agent-files-guard` check required in a branch ruleset.

| Input | Default | Purpose |
|---|---|---|
| `github-token` | `github.token` | Reads the PR; comments when it has `pull-requests: write`. |
| `members-token` | empty | Token with `read:org`, so private members count. The template passes the `AGENT_GUARD_MEMBERS_TOKEN` org secret. |
| `trusted-bots` | `devin-ai-integration[bot]` | Comma-separated bot logins trusted like members. |
| `comment` | `true` | Post or update one comment naming the files to drop. |

Tests: `node --test actions/agent-files-guard/guard.test.js`.
