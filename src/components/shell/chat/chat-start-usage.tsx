import { useEffect, useState } from 'react';
import type { LimitCli } from '@/hooks/use-active-limits';
import { readLimits } from '@/hooks/use-active-limits';
import type { LimitUsage } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';
import {
    formatResetShort,
    limitColor,
    limitLabel,
    limitWindows,
} from '@/lib/limit-usage';
import { t } from '@/lib/i18n';

function UsageRow({ limit }: { limit: LimitUsage }) {
    const percent = Math.min(100, Math.max(0, limit.percent));

    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span className="truncate text-muted-foreground">
                {limitLabel(limit.label)}
            </span>
            <span className="tabular-nums">{percent}%</span>
            <span
                role="progressbar"
                aria-label={`${limitLabel(limit.label)}: ${percent}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted"
            >
                <span
                    className={`block h-full rounded-full ${limitColor(percent)}`}
                    style={{ width: `${percent}%` }}
                />
            </span>
            {limit.resets !== null && (
                <span className="col-span-2 text-xs text-muted-foreground">
                    {t('common.resets_time', {
                        time: formatResetShort(limit.resets),
                    })}
                </span>
            )}
        </div>
    );
}

export function ChatStartUsage({
    cli,
    compact = false,
}: {
    cli: LimitCli;
    compact?: boolean;
}) {
    const [limits, setLimits] = useState<LimitUsage[] | null>();

    useEffect(() => {
        let isActive = true;
        setLimits(undefined);

        const load = async () => {
            try {
                const profiles = await ideProfiles.list();
                const profile =
                    profiles.find(
                        (candidate) =>
                            candidate.cli === cli && candidate.active,
                    )?.id ?? 0;
                const currentLimits = await readLimits(cli, profile);

                if (isActive) {
                    setLimits(currentLimits);
                }
            } catch {
                if (isActive) {
                    setLimits(null);
                }
            }
        };

        void load();

        return () => {
            isActive = false;
        };
    }, [cli]);

    const provider = cli === 'claude' ? 'Claude' : 'Codex';
    const { session, week } = limitWindows(limits);
    const windows = [session, week].filter(
        (limit): limit is LimitUsage => limit !== null,
    );

    if (compact && windows.length === 0) {
        return (
            <p className="px-2 text-xs text-muted-foreground">
                {t(
                    limits === undefined
                        ? 'sidebar.limit_loading'
                        : 'sidebar.limit_unavailable',
                    { provider },
                )}
            </p>
        );
    }

    return (
        <section
            aria-label={t('app.usage')}
            className="w-full rounded-[1.5rem] border border-border/70 bg-card/60 px-5 py-3 text-sm"
        >
            <h2 className="mb-2 text-xs font-medium text-muted-foreground">
                {provider} · {t('app.usage')}
            </h2>
            {limits === undefined ? (
                <p className="text-xs text-muted-foreground">
                    {t('sidebar.limit_loading', { provider })}
                </p>
            ) : limits === null || windows.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                    {t('sidebar.limit_unavailable', { provider })}
                </p>
            ) : (
                <div className="grid gap-2">
                    {windows.map((limit) => (
                        <UsageRow key={limit.label} limit={limit} />
                    ))}
                </div>
            )}
        </section>
    );
}
