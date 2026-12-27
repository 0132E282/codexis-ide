---
title: Codex agent team workflow
description: Architecture for Codex to delegate bounded analysis to subagents, then implement in the same selected repository without an external Claude handoff.
tags: [system, chat, codex, agent-team, workflow]
---

# Codex agent team workflow

## 1. Problem and scope

The app already exposes an agent-team switch for Codex. `CodexAgent` sets `agents.enabled` and adds prompt guidance to split complex tasks, spawn independent agents, and wait for integration results. The user still sees long `Running` tasks and no visible coding because enabling Codex's team capability does not define a visible plan-to-implementation phase, a bounded policy for stale child work, or a clear rule that the main Codex agent must continue coding after collecting useful findings. The workflow needs to make Codex the sole coordinator and implementer in the selected repository.

| ID  | Requirement                                                                 | Priority | Acceptance criteria                                                                                                                                        | Satisfying component                                  |
| --- | --------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| R1  | Keep direct Codex as the default and offer an opt-in team workflow per turn | P0       | Without the workflow option, existing single-agent Codex behavior is unchanged; opting in enables Codex agents and shows that the team workflow is active. | Chat composer/settings and turn payload               |
| R2  | Codex delegates bounded analysis, then the main Codex agent codes           | P0       | The main agent starts implementation after collecting the necessary findings; it does not wait for unrelated/stalled subagents before making progress.     | Codex per-turn instructions and event lifecycle       |
| R3  | Keep all work in the same selected repo/worktree                            | P0       | Main Codex and its subagents use the same validated project context and Codex sandbox boundaries.                                                          | `agent_send`, Codex CLI invocation                    |
| R4  | Make child status and overall completion understandable                     | P0       | UI shows child states and main-agent activity; stop ends the whole run; the turn reaches `Done` when Codex finishes or errors.                             | Existing subagent events, run registry, chat timeline |
| R5  | Do not route work to Claude                                                 | P0       | The opt-in workflow invokes Codex and Codex-managed subagents only.                                                                                        | Workflow selection and backend                        |

In scope: a per-turn Codex team workflow, delegation guidance that prioritizes parallel analysis and a prompt-to-code handoff, visible phase/status wording, and robust stop/error completion. Out of scope: Claude CLI, cross-repository delegation, automatic commit/push, multiple concurrent main Codex runs, or UI redesign.

## 2. Overall architecture — HLD

Reuse the current Codex CLI adapter, `agent_send`, `TurnRegistry`, event parsing, workspace validation, worktree selection, and existing chat controls. Make the workflow an explicit per-turn option. Direct Codex remains the default. In team mode, the main Codex CLI process is the coordinator and final implementer; its native subagents are helpers. There is no separate Claude phase, CLI relay, or second writable workspace.

Expected flow:

1. UI sends the original request plus the opt-in workflow setting. Backend validates the same workspace and mode as a normal Codex turn and starts exactly one Codex process under the existing `runId`.
2. Codex divides complex work into bounded, non-overlapping analysis/review tasks. Child agents inspect and report findings; they do not own final integration or leave the parent idle. For small tasks, Codex skips delegation.
3. The main Codex agent begins coding as soon as it has the findings it needs, while unrelated child work may continue. If a child is slow or fails, the main agent continues with available information and reports the missing input instead of blocking the whole implementation.
4. The existing event adapter displays child creation/activity/completion alongside main Codex output. Stop cancels the Codex run and child work through the CLI process lifecycle. Only the existing terminal result/done ends the turn.

```mermaid
sequenceDiagram
    participant UI as Chat composer
    participant Cmd as agent_send
    participant Guard as Workspace/worktree guard
    participant Codex as Codex coordinator
    participant Child as Codex subagents
    UI->>Cmd: Codex + team workflow + prompt + runId
    Cmd->>Guard: validate workspace and execution mode
    Guard-->>Cmd: scoped root/worktree
    Cmd->>Codex: one Codex process, agents enabled
    Codex->>Child: bounded independent analysis tasks
    Child-->>Codex: findings / completed or failed status
    Codex->>Codex: implement in the same root; integrate useful findings
    Codex-->>UI: main output, child events, final result
```

Design choice: keep delegation inside Codex's native agent-team support. The current explicit relay in `docs/system/ai-relay.md` is a separate feature that routes a turn to another CLI only when a relay block is emitted; it is not part of this workflow. Do not add a second orchestration process or run separate child CLI processes from the app unless Codex's native team support proves insufficient.

## 3. Data and API — LLD

- Add an optional turn-level workflow discriminator (closed value such as `codexTeam`) to the existing `agent_send` payload and TypeScript API wrapper. Preserve absent/null semantics for existing callers. Reject unknown values before spawning. The field is only meaningful for Codex; the UI hides/disables the option for other CLIs and the backend rejects invalid combinations.
- The selected workflow maps to the existing Codex team flag (`agents.enabled=true`) plus a dedicated, concise instruction block. Avoid changing the ordinary direct-Codex prompt or agent-team behavior outside the new choice.
- Team instructions: delegate only useful independent work; give each child a concrete question and expected short deliverable; never delegate vague tasks; keep coding on independent/main-owned files while children work; wait only for findings required to avoid a correctness error; impose a practical short wait budget and proceed with available results if a child stalls; then integrate, edit, and summarize. Child work is advisory; main Codex owns the final changes and validation.
- Reuse the same root, `add_dirs`, blocked roots, worktree, selected account/profile, and Codex sandbox for the entire turn. Do not let a child receive broader permissions or roots than the Codex process.
- Use existing `subagent`, `subtext`, `tool`, `idle`, `result`, and `done` events. If current UI cannot distinguish the main agent from a child waiting state, add a small phase/status label in the current chat timeline, not a new pane or duplicated project structure. The visible wording should indicate “Codex đang phân tích/chia việc” and later “Codex đang coding”; it must not infer coding from a child merely being `Running`.
- Store/display the selected workflow in the turn model if it needs to survive session restore. Do not introduce DB schema changes unless the existing turn metadata cannot represent it; a new migration is not assumed by this design.

## 4. Reliability, security, performance

- The UI's stop action continues to call the one `runId`; stop must terminate the parent process and its CLI-managed child processes. The backend must not create detached child processes that can outlive the turn.
- Preserve Codex's selected execution mode and sandbox. In particular, a read-only mode cannot perform the requested implementation; the UI should explain the incompatibility or disable team coding mode there instead of silently overriding permissions. Never widen from the selected sandbox or workspace roots.
- Do not add an app-side child timeout that kills the parent indiscriminately. Use bounded task instructions and let main Codex continue where native behavior allows. If native Codex still cannot continue until every child exits, make this limitation visible and report child states; a guaranteed per-child timeout requires CLI support or a separately designed process manager.
- Bound the number and scope of delegated tasks in instructions, keep them independent, and avoid delegating for small tasks. This limits excess context and prevents a pile of redundant `Running` tasks.
- Preserve parse errors and failed child states as visible outcomes. Main result and terminal `done` must not be suppressed because a child status event was missing; use the parent CLI's terminal completion as the source of turn completion.

## 5. Risks and open questions

| Risk / question                                                                                         | Impact                                                                 | Mitigation / decision                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex native agent-team scheduling may still wait for a child even when the prompt asks it to continue. | The user can continue seeing a long-running turn without code changes. | Verify in the installed CLI; do not promise a hard timeout based on prompt text. If reproduced, investigate Codex CLI event/process controls as a separate backend follow-up.                                                         |
| Current `agentTeam` switch already enables Codex agents.                                                | A new mode could duplicate a control or confuse users.                 | Reuse the existing switch as the per-turn opt-in if it is already visible in the composer; relabel its behavior to “Codex chia việc và coding” and clarify that direct Codex stays the default when off. Avoid adding another switch. |
| Codex may choose to code before children return or may delegate code edits.                             | Changes can overlap or the parent can appear inactive.                 | Instruct children to return bounded analysis/review findings; main Codex owns integration and coding. Keep child tasks non-overlapping and advisory.                                                                                  |
| `pnpm typecheck` has known unrelated baseline errors in this repository.                                | Broad typecheck cannot prove this feature's correctness.               | Scope checks to changed code and distinguish existing failures from new ones; do not alter unrelated baseline code.                                                                                                                   |

Assumption: the existing Codex team toggle is the intended opt-in control, and user wants Codex's native subagents only. Root `DESIGN.md` is absent in this checkout, so the UI should follow current composer/model/settings controls and existing design docs.

## 6. Handoff

Implement this architecture in the existing Codex per-turn path. Relevant evidence: `src-tauri/src/agent/codex.rs` currently toggles `agents.enabled` and prepends `CODEX_AGENT_TEAM_INSTRUCTIONS`; `src/components/shell/chat/use-agent-turns.ts` passes the team setting; `src/components/shell/chat/project-row.tsx` exposes a team toggle; the adapter parses `collab_tool_call` and `sub_agent_activity`; and `src-tauri/src/commands/agent.rs` already owns workspace, worktree, and cancellation boundaries. Preserve unrelated Claude relay behavior from `docs/system/ai-relay.md`. Resolve the prompt-versus-native-scheduler limitation with real CLI evidence before claiming stalled child runs are fixed.
