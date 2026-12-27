import { useMemo, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'codexis.chat-extra-roots';

const listeners = new Set<() => void>();

type SavedRoots = Record<string, string[]>;

const keyOf = (root: string, conversation: number) =>
    `${root}\n${conversation}`;

function readAll(): SavedRoots {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(STORAGE_KEY) ?? '{}',
        );

        return typeof parsed === 'object' && parsed !== null
            ? (parsed as SavedRoots)
            : {};
    } catch {
        return {};
    }
}

export function loadChatExtraRoots(
    root: string,
    conversation: number,
): string[] | null {
    const saved = readAll()[keyOf(root, conversation)];

    return Array.isArray(saved)
        ? saved.filter((item) => typeof item === 'string')
        : null;
}

export function saveChatExtraRoots(
    root: string,
    conversation: number,
    extraRoots: string[],
) {
    const all = readAll();

    if (extraRoots.length === 0) {
        delete all[keyOf(root, conversation)];
    } else {
        all[keyOf(root, conversation)] = extraRoots;
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
};

const NO_ROOTS = '[]';

export function useChatExtraRoots(
    root: string | null,
    conversation: number | null,
): string[] {
    const saved = useSyncExternalStore(subscribe, () =>
        root === null || conversation === null
            ? NO_ROOTS
            : JSON.stringify(loadChatExtraRoots(root, conversation) ?? []),
    );

    return useMemo(() => JSON.parse(saved) as string[], [saved]);
}
