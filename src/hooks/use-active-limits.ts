import { useEffect, useState } from 'react';
import { cachedRequest, forgetRequest } from '@/lib/ai-chat-cache';
import { ideAuth, type LimitUsage } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';

export type LimitCli = 'claude' | 'codex';

/** Limits of the account each CLI uses now: undefined while loading, null when unreadable or not signed in. */
export type ActiveLimits = Record<LimitCli, LimitUsage[] | null | undefined>;

// * Each read starts the CLI (`/usage`, app-server), so one answer is reused for a minute: focus changes within it do not ask again.
const LIMITS_TTL_MILLISECONDS = 60_000;
// * Background refresh while the window stays open.
const REFRESH_MILLISECONDS = 5 * 60_000;

/** Plan limits of one account, shared through the same one-minute cache as the rail rings; `fresh` asks the CLI again even within that minute. */
export const readLimits = (cli: LimitCli, profile: number, fresh = false) => {
    const key = `limits.${cli}.${profile}`;

    if (fresh) {
        forgetRequest(key);
    }

    return cachedRequest(key, LIMITS_TTL_MILLISECONDS, () =>
        cli === 'claude'
            ? ideAuth.claudeUsage(profile)
            : ideAuth.codexUsage(profile),
    );
};

/** Plan limits of the active Claude and Codex accounts, read on mount, on window focus and every few minutes; nothing is read while `enabled` is off. */
export function useActiveLimits(enabled = true): ActiveLimits {
    const [limits, setLimits] = useState<ActiveLimits>({
        claude: undefined,
        codex: undefined,
    });

    useEffect(() => {
        if (!enabled) {
            return;
        }

        let cancelled = false;
        const store = (cli: LimitCli, value: LimitUsage[] | null) => {
            if (!cancelled) {
                setLimits((current) =>
                    current[cli] === value
                        ? current
                        : { ...current, [cli]: value },
                );
            }
        };

        const refresh = () => {
            ideProfiles
                .list()
                .then((profiles) => {
                    for (const cli of ['claude', 'codex'] as const) {
                        const active =
                            profiles.find(
                                (profile) =>
                                    profile.cli === cli && profile.active,
                            )?.id ?? 0;

                        readLimits(cli, active).then(
                            (value) => store(cli, value),
                            () => store(cli, null),
                        );
                    }
                })
                .catch(() => {
                    store('claude', null);
                    store('codex', null);
                });
        };

        refresh();
        window.addEventListener('focus', refresh);
        const interval = window.setInterval(refresh, REFRESH_MILLISECONDS);

        return () => {
            cancelled = true;
            window.removeEventListener('focus', refresh);
            window.clearInterval(interval);
        };
    }, [enabled]);

    return limits;
}
