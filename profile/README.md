# SageOx

**The hivemind for human-agent teams: shared memory, and the tools that put it to work.**

SageOx captures decisions, meetings, and coding-agent sessions so every new agent starts with full team awareness — not from zero. Built for software and product teams that develop primarily through AI coding agents and assistants.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="trace-chain-dark.svg">
  <img alt="A pull request traced back through the agent session and decision to the meeting where it originated" src="trace-chain.svg">
</picture>

→ [sageox.ai](https://sageox.ai)

---

## The problem

Without shared team memory, every coding agent session starts cold. Agents repeat work already done by teammates, make implementation choices inconsistent with prior decisions, and have no awareness of what other agents on the team are doing in parallel.

SageOx captures context from where your team actually works — meetings, Slack discussions, past agent sessions — and continuously primes new agent sessions with it.

> **Every commit and pull request traces back to the decision or meeting that originated it.**

---

## Who SageOx is for

Software and product engineering teams that:

- Build primarily through prompts, using AI coding agents and assistants
- Run parallel agent sessions across multiple developers, repos, and machines
- Treat team context as core IP, not data exhaust

---

## Ox — the CLI

**[sageox/ox](https://github.com/sageox/ox)** is our open source client. It connects your coding agent sessions to your team's memory.

```bash
brew tap sageox/tap
brew install ox
```

Setup and commands live in the **[ox README](https://github.com/sageox/ox#readme)**. Everything else is in the **[docs](https://sageox.ai/docs/)**.

---

## The platform behind it

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="platform-diagram-dark.svg">
  <img alt="SageOx captures from conversations, agent sessions, assistant chats, and automations, and makes that shared memory available to humans, coding agents, assistants, and automations" src="platform-diagram.svg">
</picture>

The CLI talks to the hosted SageOx platform. These are products, not repos:

- **Ox MCP** — the same team memory inside AI assistants, over Model Context Protocol
- **Ox Dot** — records in-person technical meetings and extracts the decisions
- **Ox Console** — search team memory, manage context, configure agent sessions

Get access at **[sageox.ai](https://sageox.ai)**.

---

## Also open source

Building Ox meant building a CLI that agents drive as often as people do. Two libraries came out of that, and they work in any Go CLI — not just ours.

| | |
|---|---|
| **[agentx](https://github.com/sageox/agentx)**<br>[![Go Reference](https://pkg.go.dev/badge/github.com/sageox/agentx.svg)](https://pkg.go.dev/github.com/sageox/agentx) | Go library that detects which of 14 coding agents is calling your CLI, and reads its config, context files, and capabilities. MIT |
| **[frictionax](https://github.com/sageox/frictionax)**<br>[![Go Reference](https://pkg.go.dev/badge/github.com/sageox/frictionax.svg)](https://pkg.go.dev/github.com/sageox/frictionax) | Go library that catches CLI command errors, suggests corrections, and reports telemetry — so your CLI gets easier for agents to use. MIT |
| **[homebrew-tap](https://github.com/sageox/homebrew-tap)** | `brew tap sageox/tap` |

---

## Founders

| | | |
|---|---|---|
| **Ajit Banerjee** | Founder & CEO | [@port8080](https://github.com/port8080) |
| **Ryan Snodgrass** | Founder & CTO | [@rsnodgrass](https://github.com/rsnodgrass) |
| **Milkana Brace** | Founder & CPO | [@milkana-stack](https://github.com/milkana-stack) |
