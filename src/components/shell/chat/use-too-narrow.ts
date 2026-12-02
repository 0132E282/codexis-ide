import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';

const CHAT_TOO_NARROW = 220;
const REOPEN_GRACE_MS = 800;

export function useTooNarrow(
    section: RefObject<HTMLElement | null>,
    watching: boolean,
    onTooNarrow: () => void,
) {
    const notify = useStableCallback(onTooNarrow);

    useEffect(() => {
        const element = section.current;

        if (element === null || !watching) {
            return;
        }

        // * Just reopened: the columns are still making room.
        const openedAt = performance.now();
        const observer = new ResizeObserver(([entry]) => {
            if (
                entry.contentRect.width < CHAT_TOO_NARROW &&
                performance.now() - openedAt > REOPEN_GRACE_MS
            ) {
                notify();
            }
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, [section, watching, notify]);
}
