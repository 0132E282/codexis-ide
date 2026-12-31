import { createContext, useEffect, useMemo, useRef, useState } from 'react';
import { useShowQuotaRings } from '@/hooks/use-show-quota-rings';
import { canChat } from '@/hooks/use-auth-status';
import { ideAuth, type AuthStatus, type CliAvailability } from '@/lib/ide-auth';
import { errorText } from '@/lib/ide';
import { SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';

const REFRESH_MILLISECONDS = 5 * 60_000;

export const AvailableCliContext = createContext<
    (CliAvailability & { showQuotaRings: boolean }) | null
>(null);

export function useAvailableCli(
    statuses: AuthStatus[] | null,
    refreshAuth: () => Promise<void>,
) {
    const [availability, setAvailability] = useState<CliAvailability | null>(
        null,
    );
    const showQuotaRings = useShowQuotaRings();
    const pending = useRef(Promise.resolve());

    useEffect(() => {
        window.addEventListener('focus', refreshAuth);
        return () => window.removeEventListener('focus', refreshAuth);
    }, [refreshAuth]);

    useEffect(() => {
        if (!statuses || !canChat(statuses)) return;
        let active = true;
        let queued = false;
        const refresh = () => {
            if (queued) return;
            queued = true;
            // Serialize CLI probes and coalesce repeated refreshes while a read is pending.
            pending.current = pending.current
                .then(async () => {
                    if (!active) return;
                    queued = false;
                    const snapshot = await ideAuth.availability();
                    if (active && !queued) setAvailability(snapshot);
                })
                .catch((error) => console.error(errorText(error)));
        };
        refresh();
        window.addEventListener(SETTINGS_SAVED_EVENT, refresh);
        const interval = window.setInterval(refresh, REFRESH_MILLISECONDS);
        return () => {
            active = false;
            window.removeEventListener(SETTINGS_SAVED_EVENT, refresh);
            window.clearInterval(interval);
        };
    }, [statuses]);

    return useMemo(
        () => availability && { ...availability, showQuotaRings },
        [availability, showQuotaRings],
    );
}
