import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { readLimits, type LimitCli } from '@/hooks/use-active-limits';
import { ClaudeIcon, CodexIcon } from '@/icons';
import type { LimitUsage } from '@/lib/ide-auth';
import { ideAuth } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';
import type { Profile } from '@/lib/ide-profiles';
import {
    formatResetShort,
    limitColor,
    limitLabel,
    limitWindows,
} from '@/lib/limit-usage';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type UsageAccount = {
    key: string;
    cli: LimitCli;
    profileId: number;
    login: string;
    isProfileActive: boolean;
    limits: LimitUsage[] | null | undefined;
};

type UsageAccountsResult =
    | { cli: LimitCli; status: 'failed' }
    | { cli: LimitCli; status: 'loaded'; accounts: UsageAccount[] };

const ACCOUNTS_PER_PAGE = 2;

function isLimitProfile(
    profile: Profile,
): profile is Profile & { cli: LimitCli } {
    return profile.cli === 'claude' || profile.cli === 'codex';
}

function UsageRow({
    limit,
    provider,
}: {
    limit: LimitUsage;
    provider: string;
}) {
    const percent = Math.min(100, Math.max(0, limit.percent));
    const name = limitLabel(limit.label);

    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1">
            <span className="truncate text-muted-foreground">{name}</span>
            <span className="tabular-nums">{percent}%</span>
            <span
                role="progressbar"
                aria-label={`${provider} ${name}: ${percent}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="col-span-2 h-1.5 overflow-hidden rounded-full bg-muted"
            >
                <span
                    className={`block h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${limitColor(percent)}`}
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

function UsageAccountCard({
    account,
    selectedCli,
}: {
    account: UsageAccount;
    selectedCli: LimitCli;
}) {
    const isCurrent = account.cli === selectedCli && account.isProfileActive;
    const provider = account.cli === 'claude' ? 'Claude' : 'Codex';
    const ProviderIcon = account.cli === 'claude' ? ClaudeIcon : CodexIcon;
    const { session, week } = limitWindows(account.limits);
    const windows = [session, week].filter(
        (limit): limit is LimitUsage => limit !== null,
    );

    return (
        <article
            role="group"
            aria-label={`${provider} · ${account.login}`}
            className={cn(
                'flex h-full min-h-44 min-w-0 flex-col overflow-hidden rounded-xl border text-sm transition-colors duration-150 motion-reduce:transition-none',
                isCurrent
                    ? 'border-primary bg-primary/5 shadow-[0_0_18px_color-mix(in_oklab,var(--color-primary)_12%,transparent)]'
                    : 'border-border bg-card/40',
            )}
        >
            <header
                className={cn(
                    'flex min-w-0 items-center gap-2 border-b px-2.5 py-2 sm:px-3',
                    isCurrent && 'border-primary/20',
                )}
            >
                <ProviderIcon
                    aria-hidden="true"
                    className={cn(
                        'size-6 shrink-0',
                        account.cli === 'claude' && 'text-[#d97757]',
                    )}
                />
                <span className="min-w-0 flex-1 truncate" title={account.login}>
                    {account.login}
                </span>
                <span
                    className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                        isCurrent
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-muted text-muted-foreground',
                    )}
                >
                    <span
                        aria-hidden="true"
                        className={cn(
                            'size-1.5 rounded-full',
                            isCurrent
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground/50',
                        )}
                    />
                    {t(
                        isCurrent
                            ? 'chat_start_usage.active'
                            : 'chat_start_usage.inactive',
                    )}
                </span>
            </header>
            <div className="grid flex-1 content-start gap-2 px-2.5 py-2 sm:px-3 sm:py-2.5">
                {account.limits === undefined ? (
                    <p className="text-xs text-muted-foreground">
                        {t('sidebar.limit_loading', { provider })}
                    </p>
                ) : account.limits === null || windows.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                        {t('sidebar.limit_unavailable', { provider })}
                    </p>
                ) : (
                    windows.map((limit) => (
                        <UsageRow
                            key={limit.label}
                            limit={limit}
                            provider={provider}
                        />
                    ))
                )}
            </div>
        </article>
    );
}

export function ChatStartUsage({ cli }: { cli: LimitCli }) {
    const [result, setResult] = useState<UsageAccountsResult>();
    const [selectedPage, setSelectedPage] = useState<{
        cli: LimitCli;
        index: number;
    } | null>(null);
    const currentResult = result?.cli === cli ? result : undefined;
    const accounts =
        currentResult?.status === 'loaded' ? currentResult.accounts : undefined;
    const pageCount =
        accounts === undefined
            ? 0
            : Math.ceil(accounts.length / ACCOUNTS_PER_PAGE);
    const pageIndex =
        selectedPage?.cli === cli
            ? Math.min(selectedPage.index, Math.max(0, pageCount - 1))
            : 0;
    const firstVisibleIndex = pageIndex * ACCOUNTS_PER_PAGE;
    const visibleAccounts = useMemo(
        () =>
            accounts?.slice(
                firstVisibleIndex,
                firstVisibleIndex + ACCOUNTS_PER_PAGE,
            ) ?? [],
        [accounts, firstVisibleIndex],
    );

    useEffect(() => {
        let isCurrent = true;

        const load = async () => {
            try {
                const profiles = await ideProfiles.list();
                const candidates = profiles.filter(isLimitProfile);
                const signedIn = await Promise.all(
                    candidates.map(async (profile) => {
                        const status = await ideAuth
                            .statusProfile(profile.cli, profile.id)
                            .catch(() => null);

                        return status !== null && !status.loggedIn
                            ? null
                            : ({
                                  key: `${profile.cli}:${profile.id}`,
                                  cli: profile.cli,
                                  profileId: profile.id,
                                  login: status?.account || profile.name,
                                  isProfileActive: profile.active,
                                  limits: undefined,
                              } satisfies UsageAccount);
                    }),
                );
                const orderedAccounts = signedIn
                    .filter(
                        (account): account is UsageAccount => account !== null,
                    )
                    .sort((left, right) => {
                        const priority = (account: UsageAccount) => {
                            if (
                                account.cli === cli &&
                                account.isProfileActive
                            ) {
                                return 0;
                            }
                            if (account.isProfileActive) {
                                return 1;
                            }

                            return 2;
                        };

                        return priority(left) - priority(right);
                    });

                if (isCurrent) {
                    setResult({
                        cli,
                        status: 'loaded',
                        accounts: orderedAccounts,
                    });
                }
            } catch {
                if (isCurrent) {
                    setResult({ cli, status: 'failed' });
                }
            }
        };

        void load();

        return () => {
            isCurrent = false;
        };
    }, [cli]);

    useEffect(() => {
        if (accounts === undefined) {
            return;
        }

        const pending = visibleAccounts.filter(
            (account) => account.limits === undefined,
        );
        if (pending.length === 0) {
            return;
        }

        let isCurrent = true;
        void Promise.all(
            pending.map(async (account) => ({
                key: account.key,
                limits: await readLimits(account.cli, account.profileId).catch(
                    () => null,
                ),
            })),
        ).then((updates) => {
            if (!isCurrent) {
                return;
            }

            const limitsByKey = new Map(
                updates.map(({ key, limits }) => [key, limits]),
            );
            setResult((current) => {
                if (current?.cli !== cli || current.status !== 'loaded') {
                    return current;
                }

                return {
                    ...current,
                    accounts: current.accounts.map((account) =>
                        limitsByKey.has(account.key)
                            ? {
                                  ...account,
                                  limits: limitsByKey.get(account.key),
                              }
                            : account,
                    ),
                };
            });
        });

        return () => {
            isCurrent = false;
        };
    }, [accounts, cli, visibleAccounts]);

    return (
        <section
            aria-label={t('app.usage')}
            className="w-full max-w-3xl text-sm"
        >
            <h2 className="mb-2 text-center text-xs font-medium text-muted-foreground">
                {t('app.usage')}
            </h2>
            {currentResult === undefined ? (
                <p
                    role="status"
                    className="px-3 py-5 text-center text-xs text-muted-foreground"
                >
                    {t('usage_page.loading')}
                </p>
            ) : currentResult.status === 'failed' ? (
                <p
                    role="alert"
                    className="px-3 py-5 text-center text-xs text-muted-foreground"
                >
                    {t('chat_start_usage.load_failed')}
                </p>
            ) : accounts.length === 0 ? (
                <p
                    role="status"
                    className="px-3 py-5 text-center text-xs text-muted-foreground"
                >
                    {t('usage_limits.no_accounts')}
                </p>
            ) : (
                <>
                    <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('chat_start_usage.previous_accounts')}
                            title={t('chat_start_usage.previous_accounts')}
                            disabled={pageIndex === 0}
                            onClick={() =>
                                setSelectedPage({ cli, index: pageIndex - 1 })
                            }
                            className="size-8 shrink-0 rounded-full bg-muted/70 hover:bg-muted"
                        >
                            <ArrowLeft aria-hidden="true" className="size-4" />
                        </Button>
                        <div
                            className={cn(
                                'grid min-w-0 flex-1 grid-cols-1 gap-2 sm:gap-2.5',
                                visibleAccounts.length > 1 && 'sm:grid-cols-2',
                            )}
                        >
                            {visibleAccounts.map((account) => (
                                <UsageAccountCard
                                    key={account.key}
                                    account={account}
                                    selectedCli={cli}
                                />
                            ))}
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('chat_start_usage.next_accounts')}
                            title={t('chat_start_usage.next_accounts')}
                            disabled={pageIndex >= pageCount - 1}
                            onClick={() =>
                                setSelectedPage({ cli, index: pageIndex + 1 })
                            }
                            className="size-8 shrink-0 rounded-full bg-muted/70 hover:bg-muted"
                        >
                            <ArrowRight aria-hidden="true" className="size-4" />
                        </Button>
                    </div>
                    {pageCount > 1 && (
                        <nav
                            aria-label={t('chat_start_usage.account_pages')}
                            className="mt-3 flex justify-center gap-2"
                        >
                            {Array.from({ length: pageCount }, (_, index) => (
                                <button
                                    key={index}
                                    type="button"
                                    aria-label={t('chat_start_usage.page', {
                                        page: index + 1,
                                    })}
                                    aria-current={
                                        index === pageIndex ? 'page' : undefined
                                    }
                                    onClick={() =>
                                        setSelectedPage({ cli, index })
                                    }
                                    className={cn(
                                        'size-2.5 rounded-full transition-colors duration-150 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                        index === pageIndex
                                            ? 'bg-primary'
                                            : 'bg-muted-foreground/40 hover:bg-muted-foreground/70',
                                    )}
                                />
                            ))}
                        </nav>
                    )}
                </>
            )}
        </section>
    );
}
