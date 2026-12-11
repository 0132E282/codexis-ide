import { type AgentCli } from '@/lib/ide';

import { type LimitUsage } from '@/lib/ide-auth';

import {
    formatReset,
    formatResetTitle,
    limitColor,
    limitLabel,
} from '@/lib/limit-usage';

import { type CliUsage } from '@/lib/ide-usage';

import { type ProfileCli } from '@/lib/ide-profiles';

import { t } from '@/lib/i18n';

export const DEFAULT_PROFILE = 0;

export const PROVIDER: Record<ProfileCli, string> = {
    claude: 'Anthropic',
    codex: 'ChatGPT',
    gemini: 'Google',
    antigravity: 'Google',
    github: 'GitHub',
};

export const NO_USAGE: ProfileCli[] = ['github', 'gemini'];

export const hasUsage = (
    cli: ProfileCli,
): cli is Exclude<AgentCli, 'ollama' | 'openclaw'> => !NO_USAGE.includes(cli);

export const POLL_MILLISECONDS = 3000;

export const formatTokens = (value: number): string =>
    new Intl.NumberFormat('vi', { notation: 'compact' }).format(value);

export const describeUsage = (usage: CliUsage): string[] =>
    usage.turns7d === 0
        ? [t('common.not_used')]
        : [
              t('manage_accounts_page.24h_turns_turns_tokens', {
                  turns: usage.turns24h,
                  tokens: formatTokens(usage.tokens24h),
              }),
              t('manage_accounts_page.7d_turns_turns_tokens', {
                  turns: usage.turns7d,
                  tokens: formatTokens(usage.tokens7d),
              }),
              ...(usage.limitReached
                  ? [t('manage_accounts_page.limit_reached')]
                  : []),
          ];

export function ClaudeLimits({ limits }: { limits: LimitUsage[] | null }) {
    if (limits === null) {
        return t('manage_accounts_page.unreadable');
    }

    return limits.map((limit) => (
        <div
            key={limit.label}
            className="flex items-center gap-2 py-0.5"
            title={
                limit.resets === null
                    ? undefined
                    : formatResetTitle(limit.resets)
            }
        >
            <span className="w-20 shrink-0 truncate" title={limit.label}>
                {limitLabel(limit.label)}
            </span>
            <span
                role="progressbar"
                aria-valuenow={limit.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="relative h-1 w-16 shrink-0 rounded-full bg-muted"
            >
                <span
                    className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${limitColor(limit.percent)}`}
                    style={{ width: `${limit.percent}%` }}
                />
            </span>
            <span className="w-8 shrink-0 text-right">{limit.percent}%</span>
            {limit.resets !== null && (
                <span className="text-[11px] whitespace-nowrap opacity-70">
                    {t('common.resets_time', {
                        time: formatReset(limit.resets),
                    })}
                </span>
            )}
        </div>
    ));
}
