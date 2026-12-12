import { waitForSession } from '@/components/shell/chat/session-wait';
import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';
import type { ContextUsage } from '@/components/shell/chat/turn-events';
import { mergeWaiting } from '@/components/shell/chat/turn-events';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { t } from '@/lib/i18n';
import type { AgentCli, Subagent } from '@/lib/ide';
import { errorText, ide, onRemoteSend } from '@/lib/ide';
import { ideProfiles } from '@/lib/ide-profiles';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import {
    attemptKey,
    changeSignature,
    isFailoverCli,
    nextQuotaAttempt,
    recordUsage,
    type Waiting,
} from './quota-failover';
import { useAgentEvents } from './use-agent-events';
import { useAgentRunState } from './use-agent-run-state';

export function useAgentTurns({
    root,
    projects,
    cli,
    models,
    modes,
    agentTeam,
    extraRoots,
    worktree,
    acceptsRemote,
    session,
    onComposerSent,
    onQuotaFallback,
}: {
    root: string;
    projects: { root: string; name: string }[];
    cli: AgentCli;
    models: Partial<Record<AgentCli, string>>;
    modes: Record<AgentCli, string>;
    agentTeam: boolean;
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
    onQuotaFallback: (cli: AgentCli) => void;
}) {
    const state = useAgentRunState({
        root,
        projects,
        cli,
        models,
        modes,
        agentTeam,
        extraRoots,
        worktree,
        acceptsRemote,
        session,
        onComposerSent,
        onQuotaFallback,
    });
    const {
        busy,
        setTurns,
        setSubagents,
        sessions,
        conversation,
        runs,
        sessionBinding,
        runSessions,
        drafts,
        chains,
        failoverChains,
        runProfiles,
        quotaRuns,
        turnModels,
        working,
        queued,
        waiting,
        keepQueue,
        flushQueueRef,
        startTurnRef,
        sessionWaiters,
        counterRef,
        readChanges,
        before,
        persist,
    } = state;

    const completedAttempts = useRef(
        new Map<string, { profile?: number; tried: Set<string> }>(),
    );
    const switchingRuns = useRef(new Set<string>());
    useAgentEvents(state, onQuotaFallback, completedAttempts, switchingRuns);

    const startTurn = (
        prompt: string,
        target: AgentCli,
        tried: AgentCli[],
        fromComposer: boolean,
        profile?: number,
        sharedFailoverChain?: Set<string>,
    ) => {
        const overlapping = runs.current.size > 0;

        if (!overlapping) {
            setSubagents([]);
        }

        const id = `run-${Date.now().toString(36)}-${counterRef.current++}`;
        const turn: Turn = {
            id,
            prompt,
            answer: '',
            error: null,
            running: true,
            cli: target,
            startedAt: Date.now(),
        };

        runs.current.set(id, target);
        runSessions.current.set(id, sessionBinding);
        chains.current.set(id, tried);
        const failoverChain = sharedFailoverChain ?? new Set<string>();
        if (isFailoverCli(target)) {
            failoverChains.current.set(id, failoverChain);
        }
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
            .then(async () => {
                const session = sessions.current[target] ?? null;
                const model = models[target] || null;
                let selectedProfile = profile;

                if (selectedProfile === undefined && isFailoverCli(target)) {
                    const profiles = await ideProfiles.list().catch(() => null);
                    selectedProfile = profiles?.find(
                        (candidate) =>
                            candidate.cli === target && candidate.active,
                    )?.id;
                }

                if (selectedProfile !== undefined) {
                    runProfiles.current.set(id, selectedProfile);
                }

                if (isFailoverCli(target) && selectedProfile !== undefined) {
                    failoverChain.add(
                        attemptKey({ cli: target, profile: selectedProfile }),
                    );
                }

                turnModels.current.set(id, model);

                return ide.agentSend(
                    id,
                    target,
                    prompt,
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
                    selectedProfile,
                );
            })
            .catch((caught) => {
                runs.current.delete(id);
                runSessions.current.delete(id);
                drafts.current.delete(id);
                const failedProfile = runProfiles.current.get(id);
                runProfiles.current.delete(id);
                const failedModel = turnModels.current.get(id) ?? null;
                turnModels.current.delete(id);
                failoverChains.current.delete(id);
                quotaRuns.current.delete(id);

                const failed = {
                    ...turn,
                    error: errorText(caught),
                    running: false,
                };

                setTurns((current) =>
                    current.map((item) => (item.id === id ? failed : item)),
                );
                persist(failed);
                void recordUsage(failed, failedModel, failedProfile);
            });
    };

    useEffect(() => {
        startTurnRef.current = startTurn;
    });

    const choose = useStableCallback((picked: string) => {
        startTurn(picked, cli, [], false);
    });

    const send = (prompt: string, fromComposer = true) => {
        if (runs.current.size > 0 && working.current.size === 0) {
            keepQueue([
                ...queued.current,
                { prompt, cli, conversation: conversation.current },
            ]);

            if (fromComposer) {
                onComposerSent();
            }

            return;
        }

        startTurn(prompt, cli, [], fromComposer);
    };

    const flush = () => {
        if (
            queued.current.length > 0 &&
            (runs.current.size === 0 || working.current.size > 0)
        ) {
            const merged = mergeWaiting(queued.current);

            keepQueue([]);

            if (merged !== null) {
                startTurn(merged.prompt, merged.cli, [], true);
            }
        }
    };

    useEffect(() => {
        flushQueueRef.current = flush;

        const stale = (item: Waiting) =>
            item.conversation !== null &&
            item.conversation !== conversation.current;

        if (queued.current.some(stale)) {
            keepQueue(queued.current.filter((item) => !stale(item)));
        }
    });

    const sendFromComposer = useStableCallback((prompt: string) => {
        if (prompt !== '') {
            send(prompt);
        }
    });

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

    const switchAccount = useStableCallback((finished: Turn) => {
        if (
            busy ||
            switchingRuns.current.has(finished.id) ||
            !isFailoverCli(finished.cli)
        ) {
            return;
        }

        const previous = completedAttempts.current.get(finished.id);
        const tried = new Set(
            previous?.tried ?? failoverChains.current.get(finished.id),
        );
        const provider = finished.cli;
        switchingRuns.current.add(finished.id);
        void (async () => {
            const profile =
                previous?.profile ??
                (await ideProfiles.list()).find(
                    (candidate) =>
                        candidate.cli === provider && candidate.active,
                )?.id;
            if (profile !== undefined)
                tried.add(attemptKey({ cli: provider, profile }));
            return nextQuotaAttempt(provider, tried);
        })()
            .then(async (next) => {
                if (next === null) {
                    const exhausted = {
                        ...finished,
                        error: `${finished.error ?? ''}\n${t('use_agent_turns.no_other_account_has')}`.trim(),
                    };

                    setTurns((current) =>
                        current.map((turn) =>
                            turn.id === finished.id ? exhausted : turn,
                        ),
                    );

                    return;
                }

                await ideProfiles.select(next.cli, next.profile);
                onQuotaFallback(next.cli);
                delete sessions.current[next.cli];
                startTurn(
                    finished.prompt,
                    next.cli,
                    [],
                    false,
                    next.profile,
                    tried,
                );
            })
            .catch((caught) => toast.error(errorText(caught)))
            .finally(() => switchingRuns.current.delete(finished.id));
    });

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
