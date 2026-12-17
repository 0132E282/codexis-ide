const STORAGE_KEY = 'codexis.chat-extra-roots';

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
}
