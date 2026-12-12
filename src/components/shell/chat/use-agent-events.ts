import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';

import type {
    ContextUsage,
    SubagentEvent,
    SubtextEvent,
    ToolCallEvent,
    ToolResultEvent,
} from '@/components/shell/chat/turn-events';

import {
    parsePayload,
    withDelta,
    withSpeaker,
    withSubtext,
    withText,
    withToolCall,
    withToolResult,
} from '@/components/shell/chat/turn-events';

import { translateError } from '@/lib/i18n';

import { errorText, ide, onAgentEvent } from '@/lib/ide';

import { ideProfiles } from '@/lib/ide-profiles';

import { noteAgentFileEdit } from '@/lib/workbench-tabs';
import { emitWorkspaceFilesChanged } from '@/lib/workspace-file-events';

import { useEffect, type MutableRefObject } from 'react';

import { toast } from 'sonner';

import {
    changeSignature,
    isFailoverCli,
    nextQuotaAttempt,
    recordUsage,
} from './quota-failover';

import { useAgentRunState } from './use-agent-run-state';
import type { useAgentTurns } from './use-agent-turns';

export function useAgentEvents(
    state: ReturnType<typeof useAgentRunState>,
    onQuotaFallback: Parameters<typeof useAgentTurns>[0]['onQuotaFallback'],
    completedAttempts: MutableRefObject<
        Map<string, { profile?: number; tried: Set<string> }>
    >,
    switchingRuns: MutableRefObject<Set<string>>,
) {
    const {
        runs,
        latestBinding,
        runSessions,
        drafts,
        chains,
        failoverChains,
        runProfiles,
        quotaRuns,
        turnModels,
        working,
        flushQueueRef,
        startTurnRef,
        sessionWaiters,
        readChanges,
        before,
        persist,
    } = state;

    useEffect(() => {
        const stop = onAgentEvent(({ runId, kind, text: payload }) => {
            const runCli = runs.current.get(runId);

            if (runCli === undefined) {
                return;
            }

            const bound =
                runSessions.current.get(runId) ?? latestBinding.current;
            const {
                setTurns,
                setContext,
                setSubagents,
                sessions,
                workspace,
                conversation,
            } = bound;
            const update = (id: string, change: (turn: Turn) => Turn) => {
                const draft = drafts.current.get(id);

                if (draft !== undefined) {
                    drafts.current.set(id, {
                        ...change(draft),
                        lastActivityAt: Date.now(),
                    });
                }

                setTurns((current) =>
                    current.map((turn) =>
                        turn.id === id
                            ? { ...change(turn), lastActivityAt: Date.now() }
                            : turn,
                    ),
                );
            };

            switch (kind) {
                case 'session':
                    sessions.current[runCli] = payload;

                    for (const resume of sessionWaiters.current) {
                        resume();
                    }

                    if (
                        workspace.current !== null &&
                        conversation.current !== null
                    ) {
                        void ide
                            .chatSaveSession(
                                workspace.current,
                                conversation.current,
                                runCli,
                                payload,
                            )
                            .catch(() => undefined);
                    }

                    break;
                case 'text':
                    update(runId, (turn) => withText(turn, payload));
                    break;
                case 'delta':
                    update(runId, (turn) => withDelta(turn, payload));
                    break;
                case 'tool': {
                    const call = parsePayload<ToolCallEvent>(payload);

                    if (call !== null) {
                        update(runId, (turn) => withToolCall(turn, call));

                        if (
                            call.after !== undefined &&
                            workspace.current !== null
                        ) {
                            noteAgentFileEdit(workspace.current, call.input);
                        }
                    }

                    break;
                }
                case 'toolresult': {
                    const result = parsePayload<ToolResultEvent>(payload);

                    if (result !== null) {
                        update(runId, (turn) => withToolResult(turn, result));
                    }

                    break;
                }
                case 'subtext': {
                    const spoken = parsePayload<SubtextEvent>(payload);

                    if (spoken !== null) {
                        update(runId, (turn) => withSubtext(turn, spoken));
                    }

                    break;
                }
                case 'subagent': {
                    const started = parsePayload<SubagentEvent>(payload);

                    if (started !== null) {
                        working.current.add(started.id);
                        flushQueueRef.current?.();
                        setSubagents((current) =>
                            current.some((agent) => agent.id === started.id)
                                ? current
                                : [...current, { ...started, done: false }],
                        );
                    }

                    break;
                }
                case 'subagentdone':
                    working.current.delete(payload);
                    update(runId, (turn) => {
                        if (turn.sub?.[payload] === undefined) {
                            return turn;
                        }

                        const rest = { ...turn.sub };

                        delete rest[payload];

                        return { ...turn, sub: rest };
                    });
                    setSubagents((current) =>
                        current.map((agent) =>
                            agent.id === payload
                                ? { ...agent, done: true }
                                : agent,
                        ),
                    );
                    break;
                case 'permission': {
                    const asked = parsePayload<PermissionRequest>(payload);

                    if (asked !== null) {
                        update(runId, (turn) => ({
                            ...turn,
                            permissions: [...(turn.permissions ?? []), asked],
                        }));
                    }

                    break;
                }
                case 'context': {
                    const usage = parsePayload<ContextUsage>(payload);

                    if (usage !== null) {
                        setContext(usage);
                        update(runId, (turn) => ({ ...turn, context: usage }));
                    }

                    break;
                }
                case 'speaker':
                    if (
                        payload === 'claude' ||
                        payload === 'codex' ||
                        payload === 'ollama' ||
                        payload === 'antigravity' ||
                        payload === 'openclaw'
                    ) {
                        update(runId, (turn) => withSpeaker(turn, payload));
                    }

                    break;
                case 'error':
                    update(runId, (turn) => ({
                        ...turn,
                        error: translateError(payload),
                    }));
                    break;
                case 'quota':
                    quotaRuns.current.add(runId);
                    update(runId, (turn) => ({
                        ...turn,
                        error: translateError(payload),
                    }));
                    break;
                case 'activity':
                    update(runId, (turn) => turn);
                    break;
                case 'plan':
                case 'background':
                    break;
                case 'idle':
                    if (working.current.size > 0) {
                        update(runId, (turn) => ({
                            ...turn,
                            running: false,
                            permissions: undefined,
                        }));
                        flushQueueRef.current?.();
                    }

                    break;
                // * After `result` the chat is free even if the CLI lingers; the `done` after it is ignored.
                case 'result':
                case 'done': {
                    if (workspace.current !== null) {
                        emitWorkspaceFilesChanged(workspace.current);
                    }

                    runs.current.delete(runId);
                    runSessions.current.delete(runId);
                    working.current.clear();
                    setSubagents((current) =>
                        current.map((agent) => ({ ...agent, done: true })),
                    );
                    update(runId, (turn) => ({
                        ...turn,
                        running: false,
                        permissions: undefined,
                    }));

                    const finished = drafts.current.get(runId);
                    const baseline = before.current.get(runId);

                    before.current.delete(runId);

                    if (baseline !== undefined) {
                        void readChanges()
                            .then((files) => {
                                const changed = files.filter(
                                    (file) =>
                                        baseline.get(file.path) !==
                                        changeSignature(file),
                                );

                                if (changed.length > 0) {
                                    setTurns((current) =>
                                        current.map((turn) =>
                                            turn.id === runId
                                                ? { ...turn, changed }
                                                : turn,
                                        ),
                                    );
                                }
                            })
                            .catch(() => undefined);
                    }

                    const model = turnModels.current.get(runId) ?? null;
                    const profile =
                        finished?.cli === runCli
                            ? runProfiles.current.get(runId)
                            : undefined;
                    const quotaReached = quotaRuns.current.delete(runId);
                    const failoverChain = failoverChains.current.get(runId);

                    completedAttempts.current.set(runId, {
                        profile,
                        tried: new Set(failoverChain),
                    });
                    while (completedAttempts.current.size > 128) {
                        const oldest = completedAttempts.current
                            .keys()
                            .next().value;
                        if (oldest !== undefined)
                            completedAttempts.current.delete(oldest);
                    }
                    failoverChains.current.delete(runId);
                    turnModels.current.delete(runId);
                    runProfiles.current.delete(runId);
                    switchingRuns.current.add(runId);

                    if (finished !== undefined) {
                        persist(finished, bound);
                        void recordUsage(finished, model, profile)
                            .then(async (limited) => {
                                if (
                                    (quotaReached || limited) &&
                                    isFailoverCli(finished.cli) &&
                                    failoverChain !== undefined
                                ) {
                                    const next = await nextQuotaAttempt(
                                        finished.cli,
                                        failoverChain,
                                    );

                                    if (next !== null) {
                                        failoverChains.current.delete(runId);
                                        await ideProfiles.select(
                                            next.cli,
                                            next.profile,
                                        );
                                        onQuotaFallback(next.cli);
                                        delete sessions.current[next.cli];
                                        startTurnRef.current(
                                            finished.prompt,
                                            next.cli,
                                            chains.current.get(runId) ?? [],
                                            false,
                                            next.profile,
                                            failoverChain,
                                        );

                                        return;
                                    }
                                }

                                if (quotaReached || limited) {
                                    failoverChains.current.delete(runId);
                                }
                                flushQueueRef.current?.();
                            })
                            .catch((caught) => {
                                toast.error(errorText(caught));
                                flushQueueRef.current?.();
                            })
                            .finally(() => switchingRuns.current.delete(runId));
                        drafts.current.delete(runId);
                    } else {
                        flushQueueRef.current?.();
                    }
                }
            }
        });

        return () => void stop.then((unlisten) => unlisten());
    }, [
        onQuotaFallback,
        persist,
        readChanges,
        before,
        chains,
        completedAttempts,
        drafts,
        failoverChains,
        flushQueueRef,
        latestBinding,
        quotaRuns,
        runProfiles,
        runSessions,
        runs,
        sessionWaiters,
        startTurnRef,
        switchingRuns,
        turnModels,
        working,
    ]);
}
