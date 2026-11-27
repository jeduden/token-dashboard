# Token Dashboard

A local dashboard that reads the JSONL transcripts Claude Code writes to `~/.claude/projects/` and turns them into per-prompt cost analytics, tool/file heatmaps, subagent attribution, cache analytics, project comparisons, and a rule-based tips engine.

**Everything runs locally.** No data leaves your machine — no telemetry, no API calls for your data, no login.

![Overview tab — totals and daily charts](docs/images/dashboard-overview-top.jpg)

![Overview tab — per-project, per-model, top tools, recent sessions](docs/images/dashboard-overview-bottom.jpg)

## What this is useful for

- Seeing which of your prompts are expensive (surprise: they usually involve large tool results).
- Comparing token usage across projects you've worked on.
- Spotting wasteful patterns — the same file read twenty times in a session, a tool call returning 80k tokens.
- Understanding what a "cache hit" actually saves you.
- If you're on Pro or Max, confirming you're getting your money's worth in API-equivalent dollars.

## Prerequisites

- **Python 3.8 or newer** — already installed on macOS and most Linux. On Windows: `winget install Python.Python.3.12` or download from python.org.
- **Claude Code** — installed and with at least one session run. The dashboard reads those sessions. If you just installed Claude Code and haven't used it yet, run at least one prompt first.
- **A web browser.** Any modern one.

No `pip install`. No Node.js. No build step.

## Quickstart

```bash
git clone https://github.com/nateherkai/token-dashboard.git
cd token-dashboard
python3 cli.py dashboard
```

> On Windows, if `python3` isn't on your PATH, substitute `py -3` for `python3` in every command below.

The command:
1. Scans `~/.claude/projects/` (first run can take 20–60 seconds on a heavy user's machine).
2. Starts a local server at http://127.0.0.1:8080.
3. Opens your default browser to that URL.

Leave it running; it re-scans every 30 seconds and pushes updates live. Stop with `Ctrl+C`.

## Where the data comes from

Claude Code writes one JSONL file per session here:

| OS | Path |
|---|---|
| macOS / Linux | `~/.claude/projects/<project-slug>/<session-id>.jsonl` |
| Windows | `C:\Users\<you>\.claude\projects\<project-slug>\<session-id>.jsonl` |

The dashboard never modifies those files — it only reads them and keeps a local SQLite cache at `~/.claude/token-dashboard.db`.

To point at a different location:

```bash
python3 cli.py dashboard --projects-dir /path/to/projects --db /path/to/cache.db
```

### Environment variables

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | Port the local web server listens on |
| `HOST` | `127.0.0.1` | Bind address. Keep the default. Setting `0.0.0.0` exposes your entire prompt history to anyone on your local network — don't do this on any network you don't fully control (no coffee-shop Wi-Fi, no coworking spaces). |
| `CLAUDE_PROJECTS_DIR` | `~/.claude/projects` | Where to scan for session JSONL files |
| `TOKEN_DASHBOARD_DB` | `~/.claude/token-dashboard.db` | SQLite cache location |

Pricing lives in [`pricing.json`](pricing.json). To change a price or add a model without editing the repo, put the entries in `~/.claude/token-dashboard.pricing.json` (or the file named by `TOKEN_DASHBOARD_PRICING`); they replace same-named entries. See [`docs/PRICING.md`](docs/PRICING.md) for the file format and how to keep prices current.

## CLI reference

```bash
python3 cli.py scan          # populate / refresh the local DB, then exit
python3 cli.py today         # today's totals (terminal)
python3 cli.py stats         # all-time totals (terminal)
python3 cli.py tips          # active suggestions (terminal)
python3 cli.py dashboard     # scan + serve the UI at http://localhost:8080

# dashboard flags
python3 cli.py dashboard --no-open   # don't auto-open the browser
python3 cli.py dashboard --no-scan   # skip the initial scan (use cached DB only)
```

Change the port: `PORT=9000 python3 cli.py dashboard`.

## The tabs

The dashboard is a single page with a hash-router tab bar across the top. Each tab is backed by its own JSON API under `/api/`:

- **Overview** — all-time input/output/cache tokens, sessions, turns, estimated cost on your chosen plan, daily work and cache-read charts, tokens-by-project, token share by model, top tools by call count, and recent sessions. This is the landing tab.
- **Prompts** — your most expensive prompts, counting everything that ran because of each: its own turns and the subagents it started (`/api/prompts?sort=cost|tokens|recent&kind=human|automated&limit=`; per prompt `cost_main_usd`, `cost_sub_usd`, `api_calls`, `subagent_calls`, `kind`). Messages that agents and tasks send into a session (idle notices, teammate messages, task results) start turns of their own and are listed with a `kind` (`idle_notification`, `teammate_message`, `task_notification`), so you can filter them out or look at only them. Click a row for the full prompt.
- **Sessions** — turn-by-turn view of any single session, with per-turn tokens and tool calls. A chart section on top (`/api/session-timeline?id=`) plots per-turn cost over time stacked by token type (input / output / cache read / cache write) with a cumulative-cost line, your prompts and compactions as vertical markers, a context-size-per-turn chart, and cost breakdowns by token type, turn kind (text reply / tool-calling / subagent) and model. A **Subagents** table (`/api/session-subagents?id=`) lists every subagent the session started — what it was asked to do (the spawning Agent call's description and type, plus the first 300 characters of its prompt), when it ran, turns, top tools and cost — and the "side" badges in the turn table carry the agent's name. Spawn info is recorded in the `subagent_spawns` table, which needs a one-time rescan after upgrading (automatic on first start); sessions whose transcripts have since been deleted show a name guessed from the agent id or its first prompt. Click a bar or point (or a "biggest context jumps" chip) to see which prompt and previous-turn tool results grew the context at that turn, and step through turns with prev/next. The session list and the turn table have cost columns (`cost_usd` on `/api/sessions` and `/api/sessions/<id>`). Costs are estimates from `pricing.json`.
- **Recent** — activity across *all* sessions over time: a stacked bar chart of cost, tokens or messages **per hour or per day** (UTC), split by session (top 6 + "other"), with 24h/7d/30d/90d/All ranges (`/api/recent/buckets?bucket=hour|day&since&until&sessions=<id,id>`; hourly buckets are capped at 31 days). Below it, every session in the range with first/last activity, totals and a sparkline, so sessions that started far apart can be compared; click rows to filter to chosen sessions. Click a bar to list that hour's or day's messages (`/api/recent?limit&since&until&sessions`).
- **Projects** — token spend per project, with a **By repo | By worktree** toggle (default: by repo). By repo rolls every git worktree of one repository into a single expandable row (`/api/repos`); by worktree is one row per directory Claude Code was started in (`/api/projects`, which also carries `repo`/`repo_name`). Honors the 7d/30d/90d/All tabs. Repo detection reads `.git` on disk and falls back to folder-name heuristics for deleted worktrees; see [limitations](docs/KNOWN_LIMITATIONS.md#repo-grouping-is-resolved-from-paths).
- **Skills** — which skills you invoke most often, and (where we can measure them) their token cost. See [limitations](docs/KNOWN_LIMITATIONS.md#skills-token-counts-are-partial).
- **Cache** — prompt-cache miss analytics (`/api/cache`): hit ratio, miss turns, cold starts, estimated wasted USD, daily read-vs-created tokens, a likely cause per miss (TTL expiry, model switch, prefix change), the worst sessions, and an idle-gap breakdown of cache expiries (how long the thread had been idle, 5m vs 1h expiries, and a simple estimate of what the 1h cache would change). Heuristic; see [limitations](docs/KNOWN_LIMITATIONS.md#cache-miss-analytics-are-heuristic).
- **Compactions** — real context-compaction events recorded in the transcripts (`/api/compactions?since&until`): count, auto vs manual, median context before → after, duration, per-day chart, how long you were idle before each compaction, context-size distribution, per repo/project, sessions with the most compactions, and a clearly-labelled upper-bound what-if for compactions that started after the prompt cache had expired. The Costs tab uses the same events as the carry cutoff (`meta.compaction_source`). The first start after upgrading replays all transcripts once to backfill older compactions; see [limitations](docs/KNOWN_LIMITATIONS.md#compactions-are-recorded-events-with-a-heuristic-fallback).
- **Costs** — which tool calls and skills were most expensive (estimated: result tokens written to cache once, re-read from cache on every later turn until compaction, and written again when the cache expired after an idle gap; the "expiry" column is that re-write cost, using the same expiry decision as the Cache tab), plus diagnostics such as repeated file reads, huge Bash/Grep output and high error rates. Click a tool to drill into what drives its cost (`#/costs/<tool>`: group-by selector with "By parameter" modes such as command/extension/host and "By dimension" modes valid for every tool: project, repo, day, session (links to the session), hour of day, consuming model and result size; top-15 or per-day bar chart, cost-per-day trend, calls-vs-cost-per-call quadrant chart with "high volume"/"lower volume" x "expensive"/"cheap" labels, sortable table, repeat-call summary). API: `/api/tool-costs`, `/api/skill-costs`, `/api/tool-costs/calls`, `/api/tool-costs/params?tool=<name>&group=<auto|...>&since&until&limit` (response adds a `time.days` series and per-row `label`/`session_id`/`repo` fields where relevant). Click a skill to see what makes it expensive and how often (`#/costs/skill/<name>?range=&group=`: KPIs incl. rank vs the average skill, group-by project / repo / day / session / hour of day / model, average turns the skill stayed in context, daily timeline, same-session reloads, top sessions linking to the session view, diagnostics with suggestions). API: `/api/skill-costs/detail?skill=<name>&group=<project|repo|day|session|hour_of_day|model>&since&until&limit` (400 with an error message for a missing or unknown skill or group). Needs a rescan after upgrading (`tool_use_id` is stored per call). Each row of the "Most expensive calls" table opens a single-call view (`#/costs/call/<id>`): target, cost split into create vs carry, rank and percentile among that tool's calls, a cost-accrual chart over the later turns (marking why carrying stopped: session end, compaction or still ongoing), the other calls in the same parallel batch plus the three calls before/after, repeats of the same tool+target, and the diagnostics that fired with a suggestion. API: `/api/tool-costs/call?id=<tool_calls.id>` (400 for a missing/non-integer id, 404 for an unknown one; each call row of `/api/tool-costs/calls` carries `call_id`).
- **Compare** — what the same token counts would have cost on other models: the current Claude lineup, OpenAI and Kimi, each Claude model paired with its class peer. Group by total, day, project, session or model, with a Δ% per vendor and the equivalent-model table. A "compare" pill in the top bar (kept in your browser) adds a muted `≈$X OpenAI · ≈$Y Kimi` line under the costs on Overview, Sessions, a session's turns and subagents, and Recent. API: `/api/whatif?group=total|day|project|session|model&compare=openai,kimi&since&until&limit`, and `compare=` on `/api/overview`, `/api/by-model`, `/api/sessions`, `/api/sessions/<id>`, `/api/session-timeline`, `/api/session-subagents`, `/api/recent` and `/api/recent/buckets` (adds `alt_costs` and `alt_unpriced_tokens`); `/api/pricing/targets` lists the mapping. These are estimates, see [known limitations](docs/KNOWN_LIMITATIONS.md#what-if-costs-on-other-models-are-estimates).
- **Agents** — what subagents cost across all sessions (`/api/agent-types?since&until&limit=`): by type (runs, turns, tokens, cost, average and biggest run, share of all cost) and the most expensive single runs, linked to their sessions.
- **Activity** — when you and your agents were working (`/api/activity?since&until`): active versus wall-clock hours, the most sessions working at once, and a per-day timeline (UTC) with one bar per working stretch of each session. A pause over 10 minutes ends a stretch.
- **Tips** — two cards of findings on top (`/api/findings?days=7`). **Findings from Claude** are written on demand: press **Generate with Claude**. The dashboard shows exactly what will be sent (project names, agent labels, costs and counts for 7 days; the first 200 characters of your most expensive prompts only if you tick the box), and nothing leaves your machine until you confirm. Then it runs your installed `claude` command in print mode with every tool off, no saved session and a temporary working directory (`TOKEN_DASHBOARD_CLAUDE` names another executable, `TOKEN_DASHBOARD_FINDINGS_MODEL` a model), using your Claude login; it costs a few cents of usage. The answer is checked and stored (`POST /api/findings/generate` needs `confirm: true` and an `X-Token-Dashboard: 1` header; `/api/findings/preview` shows the payload; `/api/findings/status` reports progress). From a terminal, the project skill `/dashboard-findings` does the same through `python3 cli.py findings-data` and `findings-save FILE`; `findings-clear` removes the saved findings. The dashboard makes no network call itself and never generates anything unasked. **Rule-based checks** are always shown: the subagent share of cost, the most expensive run, the project that dominates, what automated messages cost, cache breaks and hit rate, and active time, each as a figure and a sentence with recommendations. Below them, rule-based suggestions for reducing token usage (repeated file reads, oversized tool results, low cache-hit rate, etc.).
- **Settings** — switch pricing between API / Pro / Max / Max-20x so cost figures everywhere else reflect your actual plan; shows the equivalent-model table and every rate in use (with fast-mode rates).

**Live refresh.** When a scan finds new messages, the open page asks again for the data it shows and redraws only if an answer actually changed (a small "checking…" / "updating…" pill in the top bar shows the check; time windows and ages are ignored when comparing). It waits until the tab is visible and you have been idle for 15 seconds, so it never collapses a row you are reading, and charts do not replay their entrance animation.

The Overview tab also has a built-in "What do these numbers mean?" panel that explains input/output/cache tokens in plain English.

## Troubleshooting

**"No data" or empty charts.** Run `python3 cli.py scan` once to populate the DB, then reload.

**Port 8080 already in use.** `PORT=9000 python3 cli.py dashboard`.

**Numbers look wrong / stuck.** The DB lives at `~/.claude/token-dashboard.db`. Delete it and re-run `python3 cli.py scan` to rebuild from scratch.

**Running the dashboard twice at the same time.** Don't — both processes will fight over the SQLite DB. Stop all instances before starting a new one.

## Accuracy note

Claude Code writes each assistant response 2–3 times to disk while it streams (the same API message gets snapshotted as output grows). The dashboard dedupes these by `message.id` so the final tally matches what the API actually billed. If you compare against another tool that sums every JSONL row, expect this dashboard's numbers to be lower — and closer to reality.

## Privacy

Nothing leaves your machine. No telemetry. No remote calls for your data. The browser fetches its JSON from `127.0.0.1`, and all JS/CSS/fonts are served from that same local server — ECharts is vendored into `web/`, and the UI falls back to system fonts rather than pulling from a font CDN. If you want to verify: `grep -r "https://" token_dashboard/ web/` — you'll find nothing.

## Tech stack

Python 3 (stdlib only) for the CLI, scanner, and HTTP server. SQLite for the local cache. Vanilla JS + ECharts for the UI, no build step. Dark theme, hash-based router, server-sent events for live refresh.

Data flow: `cli.py` → `token_dashboard/scanner.py` → SQLite DB; `token_dashboard/server.py` exposes `/api/*` JSON routes and serves `web/`.

## Further reading

- [`CLAUDE.md`](CLAUDE.md) — conventions and architecture overview (also picked up automatically by Claude Code)
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to develop and test
- [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md) — rough edges
- [`docs/inspiration.md`](docs/inspiration.md) — prior art and how this project diverges

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Short version: fork, `python3 -m unittest discover tests` before opening a PR, keep it stdlib-only.

## License

[MIT](LICENSE).
