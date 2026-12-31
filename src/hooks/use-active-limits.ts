import { cachedRequest, forgetRequest } from '@/lib/ai-chat-cache';
import { ideAuth, type LimitCli } from '@/lib/ide-auth';

export type { LimitCli } from '@/lib/ide-auth';

const LIMITS_TTL_MILLISECONDS = 60_000;

/** Cached per-account reads for the usage page. */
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
