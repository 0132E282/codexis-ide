import { useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';
import { splitPrompt } from '@/components/shell/chat/turn';
import {
    mergeWaiting,
    parsePayload,
    withDelta,
    withSpeaker,
    withSubtext,
    withText,
    withToolCall,
    withToolResult,
} from '@/components/shell/chat/turn-events';
import type {
    ContextUsage,
    SubagentEvent,
    SubtextEvent,
    ToolCallEvent,
    ToolResultEvent,
} from '@/components/shell/chat/turn-events';
import { waitForSession } from '@/components/shell/chat/session-wait';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { errorText, ide, onAgentEvent, onRemoteSend } from '@/lib/ide';
import { noteAgentFileEdit } from '@/lib/workbench-tabs';
import { ideProfiles } from '@/lib/ide-profiles';
import { ideUsage } from '@/lib/ide-usage';
import type {
    AgentCli,
    ClaudeReasoningEffort,
    ChangedFile,
    CodexReasoningEffort,
    Subagent,
} from '@/lib/ide';
import { t, translateError } from '@/lib/i18n';

type Waiting = {
    prompt: string;
    replyContext?: string;
    cli: AgentCli;
    conversation: number | null;
};

const recordUsage = (turn: Turn, model: string | null): Promise<boolean> =>
    ideUsage
        .record({
            cli: turn.cli,
            promptCharacters: turn.prompt.length,
            answerCharacters: turn.answer.length,
            model,
            error: turn.error,
        })
        .catch(() => false);

function changeSignature(file: ChangedFile): string {
    return `${file.status}:${file.added}:${file.removed}`;
}

type RunSession = {
    setTurns: Dispatch<SetStateAction<Turn[]>>;
    setContext: Dispatch<SetStateAction<ContextUsage | null>>;
    setSubagents: Dispatch<SetStateAction<Subagent[]>>;
    sessions: MutableRefObject<Partial<Record<AgentCli, string>>>;
    workspace: MutableRefObject<string | null>;
    conversation: MutableRefObject<number | null>;
};

export function useAgentTurns({
    root,
    projects,
    cli,
    models,
    modes,
    agentTeam,
    codexReasoningEffort,
    claudeReasoningEffort,
    extraRoots,
    worktree,
    acceptsRemote,
    session,
    onComposerSent,
}: {
    root: string;
    projects: { root: string; name: string }[];
    cli: AgentCli;
    models: Partial<Record<AgentCli, string>>;
    modes: Record<AgentCli, string>;
    agentTeam: boolean;
    codexReasoningEffort: CodexReasoningEffort;
    claudeReasoningEffort: ClaudeReasoningEffort;
    extraRoots: string[];
    worktree: boolean;
    acceptsRemote: boolean;
    session: {
        busy: boolean;
        setTurns: Dispatch<SetStateAction<Turn[]>>;
        setContext: Dispatch<SetStateAction<ContextUsage | null>>;
        setSubagents: Dispatch<SetStateAction<Subagent[]>>;
        sessions: MutableRefObject<Partial<Record<AgentCli, string>>>;
        workspace: MutableRefObject<string | null>;
        conversation: MutableRefObject<number | null>;
        notifyChanged: () => void;
    };
    onComposerSent: () => void;
}) {
    const {
        busy,
        setTurns,
        setContext,
        setSubagents,
        sessions,
        workspace,
        conversation,
        notifyChanged,
    } = session;
    const runs = useRef(new Map<string, AgentCli>());
    const sessionBinding: RunSession = {
        setTurns,
        setContext,
        setSubagents,
        sessions,
        workspace,
        conversation,
    };
    const latestBinding = useRef(sessionBinding);
    const runSessions = useRef(new Map<string, RunSession>());

    useEffect(() => {
        latestBinding.current = sessionBinding;
    });
    const drafts = useRef(new Map<string, Turn>());
    const chains = useRef(new Map<string, AgentCli[]>());
    const accountChains = useRef(new Map<string, number[]>());
    const turnModels = useRef(new Map<string, string | null>());
    const replyContexts = useRef(new Map<string, string>());
    const working = useRef(new Set<string>());
    const queued = useRef<Waiting[]>([]);
    const [waiting, setWaiting] = useState<Waiting[]>([]);
    const keepQueue = (next: Waiting[]) => {
        queued.current = next;
        setWaiting(next);
    };
    const flushQueue = useRef<(() => void) | null>(null);
    const sessionWaiters = useRef(new Set<() => void>());
    const counter = useRef(0);
    const readChanges = useStableCallback(() => ide.localChanges(root));
    const before = useRef(new Map<string, Map<string, string>>());

    const persist = useStableCallback(
        (turn: Turn, bound: RunSession = sessionBinding) => {
            if (
                bound.workspace.current !== null &&
                bound.conversation.current !== null
            ) {
                void ide
                    .chatSaveTurn(
                        bound.workspace.current,
                        bound.conversation.current,
                        {
                            id: turn.id,
                            cli: turn.cli,
                            prompt: turn.prompt,
                            answer: turn.answer,
                            error: turn.error,
                            steps:
                                turn.steps !== undefined &&
                                turn.steps.length > 0
                                    ? JSON.stringify(
                                          turn.steps,
                                          (key, value) =>
                                              key === 'images'
                                                  ? undefined
                                                  : value,
                                      )
                                    : null,
                            context:
                                turn.context === undefined
                                    ? null
                                    : JSON.stringify(turn.context),
                        },
                    )
                    .then(() => notifyChanged())
                    .catch((caught) => console.error(errorText(caught)));
            } else {
                console.error(t('use_agent_turns.could_not_save_the'));
            }
        },
    );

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
                    drafts.current.set(id, change(draft));
                }

                setTurns((current) =>
                    current.map((turn) =>
                        turn.id === id ? change(turn) : turn,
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
                        flushQueue.current?.();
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
                case 'background':
                    break;
                case 'idle':
                    if (working.current.size > 0) {
                        update(runId, (turn) => ({
                            ...turn,
                            running: false,
                            permissions: undefined,
                        }));
                        flushQueue.current?.();
                    }

                    break;
                // * After `result` the chat is free even if the CLI lingers; the `done` after it is ignored.
                case 'result':
                default: {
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

                    turnModels.current.delete(runId);

                    if (finished !== undefined) {
                        persist(finished, bound);
                        void recordUsage(finished, model).then((limited) => {
                            if (!limited) {
                                flushQueue.current?.();
                            }
                        });
                        drafts.current.delete(runId);
                    } else {
                        flushQueue.current?.();
                    }
                }
            }
        });

        return () => void stop.then((unlisten) => unlisten());
    }, [persist, readChanges]);

    const startTurn = (
        prompt: string,
        target: AgentCli,
        tried: AgentCli[],
        fromComposer: boolean,
        triedAccounts: number[] = [],
        replyContext?: string,
    ) => {
        const overlapping = runs.current.size > 0;

        if (!overlapping) {
            setSubagents([]);
        }

        const id = `run-${Date.now().toString(36)}-${counter.current++}`;
        if (replyContext !== undefined)
            replyContexts.current.set(id, replyContext);
        const turn: Turn = {
            id,
            prompt,
            answer: '',
            error: null,
            running: true,
            cli: target,
        };

        runs.current.set(id, target);
        runSessions.current.set(id, sessionBinding);
        chains.current.set(id, tried);
        accountChains.current.set(id, triedAccounts);
        drafts.current.set(id, turn);

        if (fromComposer) {
            onComposerSent();
        }

        setTurns((current) => [...current, turn]);

        // * Overlapping turns edit the same files: no baseline, so none claims the other's changes.
        if (!overlapping) {
            void readChanges()
                .then((files) =>
                    before.current.set(
                        id,
                        new Map(
                            files.map((file) => [
                                file.path,
                                changeSignature(file),
                            ]),
                        ),
                    ),
                )
                .catch(() => undefined);
        }
        persist(turn);
        const sessionKnown = waitForSession(
            sessionWaiters.current,
            () => !overlapping || sessions.current[target] !== undefined,
        );

        void sessionKnown
            .then(() => {
                const session = sessions.current[target] ?? null;
                const model = models[target] || null;

                turnModels.current.set(id, model);

                const imagePaths = splitPrompt(prompt)
                    .files.filter((file) =>
                        /\.(png|jpe?g|gif|webp)$/i.test(file.path),
                    )
                    .map((file) => file.path);
                const agentPrompt = [
                    replyContext === undefined
                        ? ''
                        : `Ngữ cảnh tin nhắn được trả lời: ${JSON.stringify(replyContext)}`,
                    prompt,
                    imagePaths.length === 0
                        ? ''
                        : `Đường dẫn tệp ảnh trên máy: ${JSON.stringify(imagePaths)}`,
                ]
                    .filter(Boolean)
                    .join('\n');

                return ide.agentSend(
                    id,
                    target,
                    agentPrompt,
                    session,
                    models[target] ?? null,
                    modes[target] === 'default' ? null : modes[target],
                    target === 'claude' && agentTeam,
                    root,
                    extraRoots.filter((extra) =>
                        projects.some((project) => project.root === extra),
                    ),
                    worktree && conversation.current !== null
                        ? `c${conversation.current}`
                        : undefined,
                    target === 'claude' &&
                        session !== null &&
                        runs.current.size > 1,
                    target === 'codex'
                        ? codexReasoningEffort
                        : target === 'claude'
                          ? claudeReasoningEffort
                          : null,
                );
            })
            .catch((caught) => {
                runs.current.delete(id);
                runSessions.current.delete(id);
                drafts.current.delete(id);

                const failed = {
                    ...turn,
                    error: errorText(caught),
                    running: false,
                };

                setTurns((current) =>
                    current.map((item) => (item.id === id ? failed : item)),
                );
                persist(failed);
                recordUsage(failed, turnModels.current.get(id) ?? null);
                turnModels.current.delete(id);
            });
    };

    const choose = useStableCallback((picked: string) => {
        startTurn(picked, cli, [], false);
    });

    const send = (
        prompt: string,
        fromComposer = true,
        replyContext?: string,
    ) => {
        if (runs.current.size > 0 && working.current.size === 0) {
            keepQueue([
                ...queued.current,
                {
                    prompt,
                    cli,
                    conversation: conversation.current,
                    replyContext,
                },
            ]);

            if (fromComposer) {
                onComposerSent();
            }

            return;
        }

        startTurn(prompt, cli, [], fromComposer, [], replyContext);
    };

    const flush = () => {
        if (
            queued.current.length > 0 &&
            (runs.current.size === 0 || working.current.size > 0)
        ) {
            const merged = mergeWaiting(queued.current);
            const contexts = queued.current.flatMap((item) =>
                item.replyContext === undefined ? [] : [item.replyContext],
            );

            keepQueue([]);

            if (merged !== null) {
                startTurn(
                    merged.prompt,
                    merged.cli,
                    [],
                    true,
                    [],
                    contexts.length ? contexts.join('\n\n') : undefined,
                );
            }
        }
    };

    useEffect(() => {
        flushQueue.current = flush;

        const stale = (item: Waiting) =>
            item.conversation !== null &&
            item.conversation !== conversation.current;

        if (queued.current.some(stale)) {
            keepQueue(queued.current.filter((item) => !stale(item)));
        }
    });

    const sendFromComposer = useStableCallback(
        (prompt: string, replyContext?: string) => {
            if (prompt !== '') {
                send(prompt, true, replyContext);
            }
        },
    );

    const sendPrompt = useStableCallback((prompt: string) => {
        if (prompt !== '') {
            send(prompt, false);
        }
    });

    const remoteSend = useStableCallback((prompt: string) => {
        if (acceptsRemote && prompt.trim() !== '') {
            send(prompt.trim());
        }
    });

    useEffect(() => {
        const stop = onRemoteSend((prompt) => remoteSend(prompt));

        return () => void stop.then((unlisten) => unlisten());
    }, [remoteSend]);

    const stopTurns = useStableCallback(() => {
        for (const runId of runs.current.keys()) {
            const bound = runSessions.current.get(runId);
            if (
                bound?.conversation !== conversation ||
                bound.workspace !== workspace
            ) {
                continue;
            }
            ide.agentStop(runId).catch((caught) =>
                console.error(errorText(caught)),
            );
        }
    });

    const answerPermission = useStableCallback(
        (turn: Turn, request: PermissionRequest, allow: boolean) => {
            void ide
                .agentPermission(turn.id, request.id, allow, request.input)
                .catch((caught) => console.error(errorText(caught)));

            const answered = (current: Turn): Turn => ({
                ...current,
                permissions: current.permissions?.filter(
                    (item) => item.id !== request.id,
                ),
            });
            const draft = drafts.current.get(turn.id);

            if (draft !== undefined) {
                drafts.current.set(turn.id, answered(draft));
            }

            setTurns((current) =>
                current.map((item) =>
                    item.id === turn.id ? answered(item) : item,
                ),
            );
        },
    );

    const switchAccount = useStableCallback(
        (finished: Turn, account: number) => {
            if (
                busy ||
                finished.cli === 'ollama' ||
                finished.cli === 'openclaw'
            )
                return;
            const cli = finished.cli;
            const originalWorkspace = workspace.current;
            const originalConversation = conversation.current;
            const triedAccounts = accountChains.current.get(finished.id) ?? [];
            void ideProfiles
                .select(cli, account)
                .then(() => {
                    if (
                        workspace.current !== originalWorkspace ||
                        conversation.current !== originalConversation
                    )
                        return;
                    delete sessions.current[cli];
                    startTurn(
                        finished.prompt,
                        cli,
                        chains.current.get(finished.id) ?? [],
                        false,
                        [...triedAccounts, account],
                        replyContexts.current.get(finished.id),
                    );
                })
                .catch((caught) => console.error(errorText(caught)));
        },
    );

    return {
        waiting,
        choose,
        sendFromComposer,
        sendPrompt,
        switchAccount,
        answerPermission,
        stopTurns,
    };
}
