import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useSyncExternalStore,
} from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ContextUsage } from '@/components/shell/chat/turn-events';
import { isHandoverTurn } from '@/components/shell/chat/limit-fallback';
import { restoreContext, restoreTurns } from '@/components/shell/chat/turn';
import type { Turn } from '@/components/shell/chat/turn';
import { toast } from 'sonner';
import { errorText, ide } from '@/lib/ide';
import { chatTabKey, removeTab } from '@/lib/workbench-tabs';
import { store } from '@/store';
import { EMPTY_SNAPSHOT, snapshotPublished } from '@/store/chat-sessions-slice';
import type { SessionSnapshot } from '@/store/chat-sessions-slice';
import type { AgentCli, Subagent } from '@/lib/ide';

type SharedSession = {
    id: string;
    sessions: MutableRefObject<Partial<Record<AgentCli, string>>>;
    workspace: MutableRefObject<string | null>;
    conversation: MutableRefObject<number | null>;
    loaded: boolean;
    loading: boolean;
};

const sharedSessions = new Map<string, SharedSession>();

const sessionKey = (root: string, conversation: number | null) =>
    `${root}\u0000${conversation ?? 'current'}`;

let nextSessionId = 1;

const snapshotOf = (shared: SharedSession) =>
    store.getState().chatSessions.snapshots[shared.id] ?? EMPTY_SNAPSHOT;

function createSharedSession(conversation: number | null): SharedSession {
    return {
        id: String(nextSessionId++),
        sessions: { current: {} },
        workspace: { current: null },
        conversation: { current: conversation },
        loaded: false,
        loading: false,
    };
}

function getSharedSession(root: string, conversation: number | null) {
    const key = sessionKey(root, conversation);
    let shared = sharedSessions.get(key);

    if (shared === undefined) {
        shared = createSharedSession(conversation);
        sharedSessions.set(key, shared);
    }

    return shared;
}

export async function clearConversation(root: string, conversation: number) {
    await ide.chatDelete(conversation, root);
    const key = sessionKey(root, conversation);
    const shared = sharedSessions.get(key);
    if (shared !== undefined) {
        shared.sessions.current = {};
        shared.conversation.current = null;
        sharedSessions.delete(key);
        publish(shared, EMPTY_SNAPSHOT);
    }
    removeTab(root, chatTabKey(conversation));
    return ide.chatNew(root);
}

function aliasSession(
    root: string,
    conversation: number,
    shared: SharedSession,
) {
    const prefix = `${root}\u0000`;

    for (const [key, value] of sharedSessions) {
        if (
            value === shared &&
            key.startsWith(prefix) &&
            key !== sessionKey(root, null) &&
            key !== sessionKey(root, conversation)
        ) {
            sharedSessions.delete(key);
        }
    }

    sharedSessions.set(sessionKey(root, conversation), shared);
}

function publish(shared: SharedSession, snapshot: SessionSnapshot) {
    store.dispatch(snapshotPublished({ id: shared.id, snapshot }));
}

/** A primitive so the store hands React a stable snapshot. */
function runningRootsKey() {
    const roots = new Set<string>();

    for (const [key, shared] of sharedSessions) {
        if (snapshotOf(shared).turns.some((turn) => turn.running)) {
            roots.add(key.slice(0, key.indexOf('\u0000')));
        }
    }

    return [...roots].sort().join('\n');
}

export function useRunningRoots(): ReadonlySet<string> {
    const key = useSyncExternalStore(
        store.subscribe,
        runningRootsKey,
        runningRootsKey,
    );

    return useMemo(() => new Set(key === '' ? [] : key.split('\n')), [key]);
}

export function useChatSession({
    root,
    newChat,
    openConversation,
    onConversation,
    onChanged,
    onSubagents,
    onRestoreCli,
    onReset,
}: {
    root: string;
    newChat: number;
    openConversation: { id: number; n: number } | null;
    onConversation: (id: number) => void;
    onChanged: () => void;
    onSubagents: (subagents: Subagent[]) => void;
    onRestoreCli: (cli: AgentCli) => void;
    onReset: () => void;
}) {
    const requestedConversation = openConversation?.id ?? null;
    const requestedKey = `${root}\u0000${requestedConversation ?? 'current'}\u0000${openConversation?.n ?? 0}`;
    const requestedSession = getSharedSession(root, requestedConversation);
    const selected = useRef({
        root,
        key: requestedKey,
        shared: requestedSession,
    });

    if (selected.current.root !== root) {
        selected.current = {
            root,
            key: requestedKey,
            shared: requestedSession,
        };
    } else if (selected.current.key !== requestedKey) {
        selected.current.key = requestedKey;
        selected.current.shared = requestedSession;
    }

    const shared = selected.current.shared;
    const snapshot = useSyncExternalStore(
        store.subscribe,
        () => snapshotOf(shared),
        () => snapshotOf(shared),
    );
    const { turns, subagents, context } = snapshot;
    const setTurns: Dispatch<SetStateAction<Turn[]>> = useCallback(
        (change) =>
            publish(shared, {
                ...snapshotOf(shared),
                turns:
                    typeof change === 'function'
                        ? change(snapshotOf(shared).turns)
                        : change,
            }),
        [shared],
    );
    const setContext: Dispatch<SetStateAction<ContextUsage | null>> =
        useCallback(
            (change) =>
                publish(shared, {
                    ...snapshotOf(shared),
                    context:
                        typeof change === 'function'
                            ? change(snapshotOf(shared).context)
                            : change,
                }),
            [shared],
        );
    const setSubagents: Dispatch<SetStateAction<Subagent[]>> = useCallback(
        (change) =>
            publish(shared, {
                ...snapshotOf(shared),
                subagents:
                    typeof change === 'function'
                        ? change(snapshotOf(shared).subagents)
                        : change,
            }),
        [shared],
    );
    const notifyConversation = useCallback(
        (id: number) => {
            shared.conversation.current = id;
            aliasSession(root, id, shared);
            onConversation(id);
        },
        [onConversation, root, shared],
    );
    const notifyChanged = onChanged;
    const busy = turns.some((turn) => turn.running);

    useEffect(() => {
        if (shared.loaded) {
            if (shared.conversation.current !== null) {
                notifyConversation(shared.conversation.current);
            }

            return;
        }

        if (shared.loading) {
            return;
        }

        shared.loading = true;
        const load =
            openConversation?.id === undefined
                ? ide.chatLoad(undefined, root)
                : ide.chatLoad(openConversation.id, root);

        void load
            .then((history) => {
                if (shared.loaded) {
                    return;
                }

                shared.workspace.current = history.workspace;
                shared.conversation.current = history.conversation;
                shared.sessions.current = { ...history.sessions };
                const restored = restoreTurns(history);
                const last = restored.at(-1);

                // * A takeover leaves the chat on Claude, with Claude's permission mode.
                if (last !== undefined) {
                    onRestoreCli(isHandoverTurn(last) ? 'claude' : last.cli);
                }

                publish(shared, {
                    turns: restored,
                    subagents: [],
                    context: restoreContext(history),
                });
                shared.loaded = true;
                if (openConversation !== null) {
                    onReset();
                }
                notifyConversation(history.conversation);
            })
            .catch(() => {
                shared.loaded = true;
            })
            .finally(() => {
                shared.loading = false;
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shared]);

    useEffect(() => {
        onSubagents(subagents);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subagents]);

    const startNewChat = (deleteCurrent = false) => {
        if (busy || shared.workspace.current === null) {
            return false;
        }

        const current = shared.conversation.current;
        const next =
            deleteCurrent && current !== null
                ? clearConversation(root, current)
                : ide.chatNew(shared.workspace.current);
        void next
            .then((id) => {
                shared.conversation.current = id;
                shared.sessions.current = {};
                shared.loaded = true;
                aliasSession(root, id, shared);
                publish(shared, { turns: [], subagents: [], context: null });
                onReset();
                onConversation(id);
                onChanged();
            })
            .catch((caught) => toast.error(errorText(caught)));

        return true;
    };

    const handledNewChat = useRef(newChat);

    useEffect(() => {
        if (newChat === handledNewChat.current) {
            return;
        }

        handledNewChat.current = newChat;
        startNewChat();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newChat]);

    return {
        turns,
        subagents,
        setTurns,
        context,
        setContext,
        setSubagents,
        busy,
        sessions: shared.sessions,
        workspace: shared.workspace,
        conversation: shared.conversation,
        notifyChanged,
        startNewChat,
    };
}
