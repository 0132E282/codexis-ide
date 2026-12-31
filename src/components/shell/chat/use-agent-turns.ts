import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';
import { splitPrompt, turnStartedAt } from '@/components/shell/chat/turn';
import {
    parsePayload,
    withDelta,
    withSubagent,
    withSubagentEnd,
    withSubagentTokens,
    withSpeaker,
    withSubtext,
    withText,
    withToolCall,
    withToolResult,
    withUserMessage,
} from '@/components/shell/chat/turn-events';
import type {
    ContextUsage,
    SubagentEvent,
    SubtextEvent,
    ToolCallEvent,
    ToolResultEvent,
} from '@/components/shell/chat/turn-events';
import {
    handoverMode,
    handoverPrompt,
    isClaudeLimit,
    isHandoverTurn,
    useFallbackEnabled,
} from '@/components/shell/chat/limit-fallback';
import type { ClaudeLaunch } from '@/components/shell/chat/limit-fallback';
import { selectRetryAccount } from '@/components/shell/chat/account-retry';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import {
    createRunId,
    registerRun,
    releaseRun,
    stopConversationRuns,
} from '@/components/shell/chat/agent-runs';
import { errorText, ide, onRemoteSend } from '@/lib/ide';
import { noteAgentFileEdit } from '@/lib/workbench-tabs';
import { ideProfiles } from '@/lib/ide-profiles';
import { ideUsage } from '@/lib/ide-usage';
import type {
    AgentCli,
    AgentEvent,
    ClaudeReasoningEffort,
    ChangedFile,
    CodexReasoningEffort,
    Subagent,
} from '@/lib/ide';
import { t, translateError } from '@/lib/i18n';

type Waiting = {
    id: string;
    prompt: string;
    replyContext?: string;
    cli: AgentCli;
    conversation: number | null;
    bound: RunSession;
    steeredTo?: string;
    start: (
        prompt: string,
        target: AgentCli,
        tried: AgentCli[],
        fromComposer: boolean,
        triedAccounts: number[],
        replyContext?: string,
    ) => void;
};

function isStale(item: Waiting): boolean {
    return (
        item.conversation !== null &&
        item.conversation !== item.bound.conversation.current
    );
}

function composePrompt(prompt: string, replyContext?: string): string {
    const imagePaths = splitPrompt(prompt)
        .files.filter((file) => /\.(png|jpe?g|gif|webp)$/i.test(file.path))
        .map((file) => file.path);

    return [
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
}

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

type Handover = {
    launch: ClaudeLaunch;
    bound: RunSession;
    remaining: AgentCli[];
};

function readTurns(bound: RunSession): Turn[] {
    let turns: Turn[] = [];

    bound.setTurns((current) => (turns = current));

    return turns;
}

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
    const retries = useRef(new Map<string, (accounts: number[]) => void>());
    const turnModels = useRef(new Map<string, string | null>());
    const replyContexts = useRef(new Map<string, string>());
    const working = useRef(new Map<string, string>());
    const queued = useRef<Waiting[]>([]);
    const [waiting, setWaiting] = useState<Waiting[]>([]);
    const keepQueue = (next: Waiting[]) => {
        queued.current = next;
        setWaiting(next);
    };
    const flushQueue = useRef<((bound: RunSession) => void) | null>(null);
    const releaseSteered = (runId: string) => {
        if (queued.current.some((item) => item.steeredTo === runId)) {
            keepQueue(
                queued.current.map((item) =>
                    item.steeredTo === runId
                        ? { ...item, steeredTo: undefined }
                        : item,
                ),
            );
        }
    };
    const release = useStableCallback(releaseSteered);
    const readChanges = useStableCallback(() => ide.localChanges(root));
    const before = useRef(new Map<string, Map<string, string>>());
    const isFallbackEnabled = useFallbackEnabled();
    const launches = useRef(new Map<string, ClaudeLaunch>());
    const handoverRemaining = useRef(new Map<string, AgentCli[]>());
    const limitedRuns = useRef(new Set<string>());
    const takeOver = useRef<
        ((finished: Turn, handover: Handover) => void) | null
    >(null);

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

    const complete = useStableCallback(
        async (finished: Turn, bound: RunSession, isTakenOver = false) => {
            const { id, cli } = finished;
            const model = turnModels.current.get(id) ?? null;
            turnModels.current.delete(id);
            const retry = retries.current.get(id);
            const canSwitch =
                retry !== undefined &&
                !isTakenOver &&
                !!finished.error &&
                (cli === 'claude' || cli === 'codex' || cli === 'antigravity');
            const workspace = bound.workspace.current;
            const conversation = bound.conversation.current;
            const isCurrent = () =>
                retries.current.has(id) &&
                workspace === bound.workspace.current &&
                conversation === bound.conversation.current;

            if (!canSwitch) runSessions.current.delete(id);
            else
                bound.setTurns((turns) =>
                    turns.map((turn) =>
                        turn.id === id ? { ...turn, running: true } : turn,
                    ),
                );
            persist(finished, bound);
            const limited = await recordUsage(finished, model);
            const candidate =
                canSwitch && isCurrent()
                    ? await selectRetryAccount(
                          finished,
                          accountChains.current.get(id) ?? [],
                          isCurrent,
                      ).catch((caught) => {
                          console.error(errorText(caught));
                          return null;
                      })
                    : null;

            const switched = candidate !== null && isCurrent();
            retries.current.delete(id);
            runSessions.current.delete(id);

            if (canSwitch)
                bound.setTurns((turns) =>
                    turns.map((turn) =>
                        turn.id === id ? { ...turn, running: false } : turn,
                    ),
                );

            if (switched && retry) {
                delete bound.sessions.current[cli];
                if (candidate.action === 'retry') retry(candidate.tried);
                else flushQueue.current?.(bound);
            } else if (!limited && !isTakenOver) {
                flushQueue.current?.(bound);
            }
        },
    );

    const handleAgentEvent = useStableCallback(
        ({ runId, kind, text: payload }: AgentEvent) => {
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
                            .then(() => notifyChanged())
                            .catch((caught) =>
                                console.error(errorText(caught)),
                            );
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
                        working.current.set(started.id, runId);
                        update(runId, (turn) =>
                            withSubagent(turn, started, Date.now()),
                        );
                        setSubagents((current) =>
                            current.some((agent) => agent.id === started.id)
                                ? current
                                : [
                                      ...current,
                                      {
                                          ...started,
                                          done: false,
                                          startedAt: Date.now(),
                                      },
                                  ],
                        );
                    }

                    break;
                }
                case 'subagentdone':
                    working.current.delete(payload);
                    update(runId, (current) => {
                        const turn = withSubagentEnd(
                            current,
                            Date.now(),
                            payload,
                        );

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
                                ? { ...agent, done: true, endedAt: Date.now() }
                                : agent,
                        ),
                    );
                    break;
                case 'subagentusage': {
                    const usage = parsePayload<{ id: string; tokens: number }>(
                        payload,
                    );

                    if (usage !== null) {
                        update(runId, (turn) =>
                            withSubagentTokens(turn, usage.id, usage.tokens),
                        );
                    }

                    break;
                }
                case 'steered': {
                    const taken = queued.current.find(
                        (item) => item.id === payload,
                    );

                    if (taken !== undefined) {
                        keepQueue(
                            queued.current.filter((item) => item !== taken),
                        );
                        update(runId, (turn) =>
                            withUserMessage(turn, taken.prompt),
                        );
                    }

                    break;
                }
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
                    // * A relayed hop speaks after the chat's own AI answered: it is not taken over.
                    const isHandover = isHandoverTurn(
                        drafts.current.get(runId) ?? { steps: [] },
                    );
                    if (
                        (runCli === 'claude' || isHandover) &&
                        (isClaudeLimit(payload) ||
                            /agent\.(command_missing|command_failed)|connect(?:ion)? failed|failed to connect|network error/i.test(
                                payload,
                            )) &&
                        drafts.current.get(runId)?.answer === '' &&
                        (isHandover ||
                            !drafts.current
                                .get(runId)
                                ?.steps?.some(
                                    (step) => step.kind === 'speaker',
                                ))
                    ) {
                        limitedRuns.current.add(runId);
                    }

                    update(runId, (turn) => ({
                        ...turn,
                        error: isHandoverTurn(turn)
                            ? t('limit_fallback.codex_failed', {
                                  error: translateError(payload),
                              })
                            : translateError(payload),
                    }));
                    break;
                case 'idle':
                case 'background':
                    break;
                // * After `result` the chat is free even if the CLI lingers; the `done` after it is ignored.
                case 'result':
                default: {
                    runs.current.delete(runId);
                    release(runId);
                    const ended = new Set<string>();

                    for (const [agentId, owner] of working.current) {
                        if (owner === runId) {
                            ended.add(agentId);
                            working.current.delete(agentId);
                        }
                    }

                    setSubagents((current) =>
                        current.map((agent) =>
                            ended.has(agent.id)
                                ? { ...agent, done: true, endedAt: Date.now() }
                                : agent,
                        ),
                    );
                    update(runId, (turn) => ({
                        ...withSubagentEnd(turn, Date.now()),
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

                    const launch = launches.current.get(runId);
                    const remaining = handoverRemaining.current.get(runId) ?? [
                        'codex',
                        'antigravity',
                    ];
                    handoverRemaining.current.delete(runId);
                    const canTakeOver =
                        limitedRuns.current.delete(runId) &&
                        isFallbackEnabled.current &&
                        finished?.answer === '';

                    launches.current.delete(runId);

                    if (finished !== undefined) {
                        void complete(finished, bound, canTakeOver).finally(
                            () => releaseRun(runId),
                        );
                        drafts.current.delete(runId);

                        if (canTakeOver && launch !== undefined) {
                            takeOver.current?.(finished, {
                                launch,
                                bound,
                                remaining,
                            });
                        }
                    } else {
                        releaseRun(runId);
                        retries.current.delete(runId);
                        runSessions.current.delete(runId);
                        flushQueue.current?.(bound);
                    }
                }
            }
        },
    );

    const startTurn = function startTurn(
        prompt: string,
        target: AgentCli,
        tried: AgentCli[],
        fromComposer: boolean,
        triedAccounts: number[] = [],
        replyContext?: string,
        handover?: Handover,
    ) {
        const bound = handover?.bound ?? sessionBinding;
        const { setTurns, setSubagents, sessions, conversation } = bound;
        const place = handover?.launch ?? {
            root,
            worktree,
            extraRoots: extraRoots.filter((extra) =>
                projects.some((project) => project.root === extra),
            ),
        };
        const mode =
            handover === undefined
                ? modes[target]
                : handoverMode(handover.launch.mode, modes.claude);
        const overlapping = runs.current.size > 0;

        setSubagents([]);

        const id = createRunId();
        if (replyContext !== undefined)
            replyContexts.current.set(id, replyContext);
        const turn: Turn = {
            id,
            startedAt: turnStartedAt(id) ?? Date.now(),
            prompt,
            answer: '',
            error: null,
            running: true,
            cli: target,
            steps:
                handover === undefined
                    ? undefined
                    : [{ kind: 'speaker', cli: target, handover: true }],
        };

        if (target === 'claude' || handover !== undefined) {
            launches.current.set(id, { ...place, mode });
        }
        if (handover !== undefined) {
            handoverRemaining.current.set(id, handover.remaining);
        }

        runs.current.set(id, target);
        runSessions.current.set(id, bound);
        chains.current.set(id, tried);
        accountChains.current.set(id, triedAccounts);
        retries.current.set(id, (accounts) =>
            startTurn(
                prompt,
                target,
                tried,
                false,
                accounts,
                replyContext,
                handover,
            ),
        );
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
        persist(turn, bound);
        let sent = false;
        void registerRun(id, {
            conversation,
            handle: handleAgentEvent,
            stop: () => {
                retries.current.delete(id);
                if (!runs.current.has(id)) return;
                if (!sent) {
                    handleAgentEvent({ runId: id, kind: 'done', text: '' });
                    return;
                }
                void ide
                    .agentStop(id)
                    .catch((caught) => console.error(errorText(caught)));
            },
        })
            .then(() => {
                if (!runs.current.has(id)) return;
                // * A takeover starts a new thread: the history is in its prompt, and no earlier thread's choices come with it.
                const session =
                    handover === undefined
                        ? (sessions.current[target] ?? null)
                        : null;
                const model = models[target] || null;

                turnModels.current.set(id, model);

                const agentPrompt = [
                    handover === undefined
                        ? ''
                        : handoverPrompt(
                              readTurns(bound).filter((item) => item.id !== id),
                              prompt,
                              handover.launch,
                          ),
                    composePrompt(prompt, replyContext),
                ]
                    .filter(Boolean)
                    .join('\n');

                sent = true;
                return ide.agentSend(
                    id,
                    target,
                    agentPrompt,
                    session,
                    models[target] ?? null,
                    mode === 'default' ? null : mode,
                    // * Sub-agent roles may set their own sandbox, so a takeover runs without them.
                    handover === undefined &&
                        (target === 'claude' ||
                            target === 'codex' ||
                            target === 'antigravity') &&
                        agentTeam,
                    place.root,
                    // * `--add-dir` grants writing, which a read-only takeover must not get.
                    handover !== undefined && mode === 'read-only'
                        ? []
                        : place.extraRoots,
                    place.worktree && conversation.current !== null
                        ? `c${conversation.current}`
                        : undefined,
                    target === 'codex'
                        ? codexReasoningEffort
                        : target === 'claude'
                          ? claudeReasoningEffort
                          : null,
                );
            })
            .catch((caught) => {
                if (!runs.current.delete(id)) return;
                launches.current.delete(id);
                limitedRuns.current.delete(id);
                drafts.current.delete(id);
                release(id);

                const failed = {
                    ...turn,
                    error:
                        handover === undefined
                            ? errorText(caught)
                            : t('limit_fallback.codex_failed', {
                                  error: errorText(caught),
                              }),
                    running: false,
                };

                setTurns((current) =>
                    current.map((item) => (item.id === id ? failed : item)),
                );
                void complete(failed, bound).finally(() => releaseRun(id));
            });
    };

    const runOf = (bound: RunSession) =>
        [...runSessions.current].find(
            ([, run]) => run.conversation === bound.conversation,
        )?.[0];

    const flush = (bound: RunSession) => {
        if (runOf(bound) !== undefined) {
            return;
        }

        const pending = queued.current.filter(
            (item) => item.bound.conversation === bound.conversation,
        );

        if (pending.length === 0) {
            return;
        }

        const [first] = pending;
        const isCommand = (item: Waiting) => item.prompt.startsWith('/');
        const end = pending.findIndex(
            (item, index) =>
                index > 0 &&
                (item.cli !== first.cli || isCommand(item) || isCommand(first)),
        );
        const batch = end === -1 ? pending : pending.slice(0, end);

        keepQueue(queued.current.filter((item) => !batch.includes(item)));

        if (isStale(first)) {
            flush(bound);

            return;
        }

        const replied = batch.flatMap((item) => item.replyContext ?? []);
        const start =
            bound.conversation === conversation ? startTurn : first.start;

        start(
            batch.map((item) => item.prompt).join('\n\n'),
            first.cli,
            [],
            false,
            [],
            replied.length === 0 ? undefined : replied.join('\n\n'),
        );
    };

    const steer = (runId: string, message: Waiting) => {
        const mustWait =
            runs.current.get(runId) !== 'claude' ||
            message.cli !== 'claude' ||
            message.prompt.startsWith('/') ||
            queued.current.some(
                (item) =>
                    item !== message &&
                    item.bound.conversation === message.bound.conversation &&
                    item.steeredTo !== runId,
            );

        if (mustWait) {
            return;
        }

        keepQueue(
            queued.current.map((item) =>
                item === message ? { ...item, steeredTo: runId } : item,
            ),
        );
        void ide
            .agentSteer(
                runId,
                message.id,
                composePrompt(message.prompt, message.replyContext),
            )
            .catch((caught) => {
                console.error(errorText(caught));
                releaseSteered(runId);
            });
    };

    const send = (
        prompt: string,
        fromComposer = true,
        replyContext?: string,
    ) => {
        const runId = runOf(sessionBinding);
        const held = queued.current.filter(
            (item) =>
                item.bound.conversation === conversation && !isStale(item),
        );

        if (runId === undefined && held.length === 0) {
            startTurn(prompt, cli, [], fromComposer, [], replyContext);

            return;
        }

        const message: Waiting = {
            id: crypto.randomUUID(),
            prompt,
            cli,
            conversation: conversation.current,
            replyContext,
            bound: sessionBinding,
            start: startTurn,
        };

        keepQueue([
            ...queued.current.map((item) =>
                runId === undefined && held.includes(item)
                    ? { ...item, cli }
                    : item,
            ),
            message,
        ]);

        if (fromComposer) {
            onComposerSent();
        }

        if (runId === undefined) {
            flush(sessionBinding);
        } else {
            steer(runId, message);
        }
    };

    const choose = useStableCallback((picked: string) => {
        send(picked, false);
    });

    useEffect(() => {
        flushQueue.current = flush;
        takeOver.current = (finished, handover) => {
            const [target, ...remaining] = handover.remaining;
            if (target === undefined) return;
            startTurn(
                finished.prompt,
                target,
                [],
                false,
                [],
                replyContexts.current.get(finished.id),
                { ...handover, remaining },
            );
        };

        if (queued.current.some(isStale)) {
            keepQueue(queued.current.filter((item) => !isStale(item)));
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

    const stopTurns = useStableCallback(() =>
        stopConversationRuns(conversation),
    );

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
                        isHandoverTurn(finished)
                            ? {
                                  launch: {
                                      mode: modes.claude,
                                      root,
                                      extraRoots,
                                      worktree,
                                  },
                                  bound: sessionBinding,
                                  remaining: ['antigravity'],
                              }
                            : undefined,
                    );
                })
                .catch((caught) => console.error(errorText(caught)));
        },
    );

    const removeWaiting = useStableCallback(
        (id: string): Waiting | undefined => {
            const found = queued.current.find((item) => item.id === id);
            if (found === undefined || found.steeredTo !== undefined) {
                return undefined;
            }
            keepQueue(queued.current.filter((item) => item !== found));
            return found;
        },
    );

    const waitingHere = useMemo(
        () =>
            waiting.filter((item) => item.bound.conversation === conversation),
        [waiting, conversation],
    );

    return {
        waiting: waitingHere,
        removeWaiting,
        choose,
        sendFromComposer,
        sendPrompt,
        switchAccount,
        answerPermission,
        stopTurns,
    };
}
