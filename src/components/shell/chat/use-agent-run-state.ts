import {
    type RunSession,
    type StartTurn,
    type Waiting,
} from './quota-failover';

import type { Turn } from '@/components/shell/chat/turn';

import { useStableCallback } from '@/components/shell/chat/use-stable-callback';

import { t } from '@/lib/i18n';

import type { AgentCli } from '@/lib/ide';

import { errorText, ide } from '@/lib/ide';

import { useEffect, useRef, useState } from 'react';
import { type useAgentTurns } from './use-agent-turns';

export function useAgentRunState({
    root,
    session,
}: Parameters<typeof useAgentTurns>[0]) {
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
    const failoverChains = useRef(new Map<string, Set<string>>());
    const runProfiles = useRef(new Map<string, number>());
    const quotaRuns = useRef(new Set<string>());
    const turnModels = useRef(new Map<string, string | null>());
    const working = useRef(new Set<string>());
    const queued = useRef<Waiting[]>([]);
    const [waiting, setWaiting] = useState<Waiting[]>([]);
    const keepQueue = (next: Waiting[]) => {
        queued.current = next;
        setWaiting(next);
    };
    const flushQueueRef = useRef<(() => void) | null>(null);
    const startTurnRef = useRef<StartTurn>(() => undefined);
    const sessionWaiters = useRef(new Set<() => void>());
    const counterRef = useRef(0);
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
    return {
        busy,
        setTurns,
        setContext,
        setSubagents,
        sessions,
        workspace,
        conversation,
        runs,
        sessionBinding,
        latestBinding,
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
    };
}
