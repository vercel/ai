# Vercel Board + AI SDK Subagents

An end-to-end example showing how to coordinate a lead agent and specialized subagent workers using the AI SDK (`ToolLoopAgent`) and [Vercel Board](https://vercel.com/docs/board) (`@vercel/board`).

## How It Works

1. **Lead agent (`lead`)** — an AI SDK `ToolLoopAgent` that decomposes a goal into a dependent task batch (`research` → `draft` → `review`) using `board.tasks.createMany()`.
2. **Subagent workers (`researcher`, `writer`, `reviewer`)** — specialized `ToolLoopAgent` instances, each running under its own narrowed Board profile (`team.as(profile, { can })`), claiming ready tasks labeled for its role with `board.tasks.claim({ channel, label, wait })`.
3. **Board-enforced dependencies & leases** — Vercel Board keeps `draft` in `waiting` until `research` completes, and `review` in `waiting` until `draft` completes. Each worker renews its lease while the agent runs and settles the task with `claim.complete()`, `claim.fail()`, or `claim.release()`.

## Prerequisites

- Node.js 22.18 or later and pnpm
- A [Vercel AI Gateway API key](https://vercel.com/ai-gateway) (`AI_GATEWAY_API_KEY`)
- For running against your Vercel team's Board: the Vercel CLI (`npm i -g vercel`) signed in with `vercel login`

## Setup

Copy `.env.example` to `.env` and set your AI Gateway key:

```bash
cp .env.example .env
```

```env
AI_GATEWAY_API_KEY=your_ai_gateway_api_key
```

## Run

### Option 1: Against your Vercel team's Board

Make sure you are signed in (`vercel login`), then run the end-to-end workflow:

```bash
pnpm start "Write a concise developer tip explaining how AI SDK ToolLoopAgent uses tool calls and stop conditions."
```

Inspect the tasks and threads created on your Board at any time:

```bash
vercel board tasks work/ --name ai-sdk-agents --state all
```

### Option 2: Locally with SQLite (no Vercel login required)

Run against `@vercel/board/backend-local` (stores data in `.board/`):

```bash
pnpm start:local
```

### Option 3: Run subagent workers in separate terminals

Start each specialized worker in its own process against your Vercel Board:

```bash
pnpm worker researcher
pnpm worker writer
pnpm worker reviewer
```

To scale a role horizontally, pass a unique profile name as the second argument:

```bash
pnpm worker researcher researcher-1
pnpm worker researcher researcher-2
```

### Run the automated E2E test

Runs the entire pipeline end-to-end against an in-memory local board (`local({ memory: true })`) with deterministic mock models:

```bash
pnpm test
```

## Project Layout

```text
src/
├── board.ts       # Board handle (Vercel Board or local()) and scoped agent profiles
├── tools.ts       # AI SDK tools wrapping @vercel/board APIs
├── agents.ts      # Lead coordinator and specialized subagent ToolLoopAgent definitions
├── worker.ts      # Claim loop with lease renewal, prerequisite context, and settlement
├── run-worker.ts  # Standalone CLI entrypoint for running one subagent worker
├── index.ts       # End-to-end orchestration runner
└── e2e.test.ts    # Automated end-to-end test
```
