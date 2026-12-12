import { waitForSession } from '@/components/shell/chat/session-wait';
import type { Turn } from '@/components/shell/chat/turn';
import type {
    SubtextEvent,
    ToolCallEvent,
    ToolResultEvent,
} from '@/components/shell/chat/turn-events';
import {
    parsePayload,
    withDelta,
    withSubtext,
    withText,
    withToolCall,
    withToolResult,
} from '@/components/shell/chat/turn-events';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { translateError } from '@/lib/i18n';
import { errorText, ide, onAgentEvent } from '@/lib/ide';
import { useCallback, useEffect, useRef, useState } from 'react';

const READ_ONLY_MODE = 'plan';
// * `remote.rs` does not forward events of runs with this prefix to the phone.
const RUN_PREFIX = 'side-';

export type SideTab = {
    id: string;
    number: number;
    turns: Turn[];
    sessionId: string | null;
    running: boolean;
};

const makeTab = (number: number): SideTab => ({
    id: `${RUN_PREFIX}tab-${crypto.randomUUID()}`,
    number,
    turns: [],
    sessionId: null,
    running: false,
});

export function useSideChat(root: string) {
    const counter = useRef(1);
    const [tabs, setTabs] = useState<SideTab[]>(() => [makeTab(1)]);
    const [activeId, setActiveId] = useState<string | null>(() => tabs[0].id);
    const runs = useRef(new Map<string, string>());
    const sessionWaiters = useRef(new Set<() => void>());
    const sessionIds = useRef(new Map<string, string>());

    useEffect(() => {
        const updateTab = (tabId: string, change: (tab: SideTab) => SideTab) =>
            setTabs((current) =>
                current.map((tab) => (tab.id === tabId ? change(tab) : tab)),
            );
        const updateTurn = (
            runId: string,
            tabId: string,
            change: (turn: Turn) => Turn,
        ) =>
            updateTab(tabId, (tab) => ({
                ...tab,
                turns: tab.turns.map((turn) =>
                    turn.id === runId
                        ? { ...change(turn), lastActivityAt: Date.now() }
                        : turn,
                ),
            }));
        const stop = onAgentEvent(({ runId, kind, text: payload }) => {
            const tabId = runs.current.get(runId);

            if (tabId === undefined) {
                return;
            }

            switch (kind) {
                case 'session':
                    sessionIds.current.set(tabId, payload);

                    for (const resume of sessionWaiters.current) {
                        resume();
                    }

                    updateTab(tabId, (tab) => ({
                        ...tab,
                        sessionId: payload,
                    }));
                    break;
                case 'text':
                    updateTurn(runId, tabId, (turn) => withText(turn, payload));
                    break;
                case 'delta':
                    updateTurn(runId, tabId, (turn) =>
                        withDelta(turn, payload),
                    );
                    break;
                case 'tool': {
                    const call = parsePayload<ToolCallEvent>(payload);

                    if (call !== null) {
                        updateTurn(runId, tabId, (turn) =>
                            withToolCall(turn, call),
                        );
                    }

                    break;
                }
                case 'toolresult': {
                    const result = parsePayload<ToolResultEvent>(payload);

                    if (result !== null) {
                        updateTurn(runId, tabId, (turn) =>
                            withToolResult(turn, result),
                        );
                    }

                    break;
                }
                case 'subtext': {
                    const spoken = parsePayload<SubtextEvent>(payload);

                    if (spoken !== null) {
                        updateTurn(runId, tabId, (turn) =>
                            withSubtext(turn, spoken),
                        );
                    }

                    break;
                }
                case 'quota':
                case 'error':
                    updateTurn(runId, tabId, (turn) => ({
                        ...turn,
                        error: translateError(payload),
                    }));
                    break;
                case 'subagent':
                case 'subagentdone':
                case 'permission':
                case 'context':
                    break;
                case 'result':
                case 'done':
                    runs.current.delete(runId);
                    updateTurn(runId, tabId, (turn) => ({
                        ...turn,
                        running: false,
                    }));
                    updateTab(tabId, (tab) => ({
                        ...tab,
                        running: [...runs.current.values()].includes(tabId),
                    }));
                    break;
                default:
                    break;
            }
        });
        const liveRuns = runs.current;

        return () => {
            void stop.then((unlisten) => unlisten());

            for (const runId of liveRuns.keys()) {
                void ide.agentStop(runId).catch(() => undefined);
            }

            liveRuns.clear();
        };
    }, []);

    const active =
        tabs.find((tab) => tab.id === activeId) ?? tabs[tabs.length - 1];

    const add = useCallback(() => {
        counter.current += 1;

        const tab = makeTab(counter.current);

        setTabs((current) => [...current, tab]);
        setActiveId(tab.id);
    }, []);

    const close = useStableCallback((id: string): boolean => {
        for (const [runId, tabId] of [...runs.current]) {
            if (tabId === id) {
                runs.current.delete(runId);
                void ide.agentStop(runId).catch(() => undefined);
            }
        }

        const wasLast = tabs.length === 1 && tabs[0].id === id;
        const fresh = makeTab(counter.current + 1);

        setTabs((current) => {
            const remaining = current.filter((tab) => tab.id !== id);

            if (remaining.length > 0) {
                return remaining;
            }

            counter.current = fresh.number;

            return [fresh];
        });
        setActiveId((currentId) => (currentId === id ? null : currentId));

        return wasLast;
    });

    const ask = useStableCallback(
        (tabId: string, question: string, sessionId: string | null) => {
            const overlapping = [...runs.current.values()].includes(tabId);
            const runId = `${RUN_PREFIX}${crypto.randomUUID()}`;
            const turn: Turn = {
                id: runId,
                prompt: question,
                answer: '',
                error: null,
                running: true,
                cli: 'claude',
                startedAt: Date.now(),
            };

            runs.current.set(runId, tabId);
            setTabs((current) =>
                current.map((tab) =>
                    tab.id === tabId
                        ? { ...tab, turns: [...tab.turns, turn], running: true }
                        : tab,
                ),
            );

            const sessionKnown = waitForSession(
                sessionWaiters.current,
                () =>
                    !overlapping ||
                    sessionId !== null ||
                    sessionIds.current.has(tabId),
            );

            void sessionKnown
                .then(() => {
                    const session =
                        sessionId ?? sessionIds.current.get(tabId) ?? null;

                    return ide.agentSend(
                        runId,
                        'claude',
                        question,
                        session,
                        null,
                        READ_ONLY_MODE,
                        false,
                        root,
                        [],
                        undefined,
                        session !== null && overlapping,
                    );
                })
                .catch((caught) => {
                    runs.current.delete(runId);
                    setTabs((current) =>
                        current.map((tab) =>
                            tab.id === tabId
                                ? {
                                      ...tab,
                                      running: [
                                          ...runs.current.values(),
                                      ].includes(tabId),
                                      turns: tab.turns.map((item) =>
                                          item.id === runId
                                              ? {
                                                    ...item,
                                                    error: errorText(caught),
                                                    running: false,
                                                }
                                              : item,
                                      ),
                                  }
                                : tab,
                        ),
                    );
                });
        },
    );

    const send = useStableCallback((prompt: string) => {
        const question = prompt.trim();

        if (question !== '') {
            ask(active.id, question, active.sessionId);
        }
    });

    const stop = useStableCallback(() => {
        for (const [runId, tabId] of runs.current) {
            if (tabId === active.id) {
                void ide.agentStop(runId).catch(() => undefined);
            }
        }
    });

    return { tabs, active, select: setActiveId, add, close, send, stop };
}
