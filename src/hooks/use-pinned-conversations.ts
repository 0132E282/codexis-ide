import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { t } from '@/lib/i18n';

const STORAGE_KEY = 'ide.pinned-conversations';

type PinnedConversations = Record<string, number[]>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPinnedConversations(): PinnedConversations {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = stored === null ? null : JSON.parse(stored);

        if (!isRecord(parsed)) {
            return {};
        }

        return Object.fromEntries(
            Object.entries(parsed).flatMap(([root, ids]) =>
                Array.isArray(ids) &&
                ids.every(
                    (id): id is number =>
                        typeof id === 'number' && Number.isSafeInteger(id),
                )
                    ? [[root, [...new Set(ids)]]]
                    : [],
            ),
        );
    } catch {
        return {};
    }
}

export function usePinnedConversations() {
    const [pinnedConversations, setPinnedConversations] = useState(
        readPinnedConversations,
    );
    const initialPinnedConversations = useRef(pinnedConversations);

    useEffect(() => {
        if (pinnedConversations === initialPinnedConversations.current) {
            return;
        }

        try {
            window.localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(pinnedConversations),
            );
        } catch {
            toast.error(t('sidebar.pinned_conversations_save_failed'));
        }
    }, [pinnedConversations]);

    const togglePinnedConversation = useCallback(
        (root: string, conversationId: number) => {
            setPinnedConversations((current) => {
                const currentIds = current[root] ?? [];
                const nextIds = currentIds.includes(conversationId)
                    ? currentIds.filter((id) => id !== conversationId)
                    : [conversationId, ...currentIds];

                return { ...current, [root]: nextIds };
            });
        },
        [],
    );

    return { pinnedConversations, togglePinnedConversation };
}
