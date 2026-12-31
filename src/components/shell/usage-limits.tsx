import {
    CheckCircle2,
    Clock3,
    ExternalLink,
    EyeOff,
    Eye,
    Plus,
    RefreshCw,
    RotateCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { Button } from '@/components/ui/button';
import { RowActionsMenu } from '@/components/tables/row-actions-menu';
import { readLimits, type LimitCli } from '@/hooks/use-active-limits';
import { AntigravityIcon, ClaudeIcon, CodexIcon } from '@/icons';
import { errorText } from '@/lib/ide';
import {
    ideAuth,
    type AuthStatus,
    type LimitUsage,
    type QuotaRingCli,
} from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';
import { CLI_PLANS } from '@/lib/ide-settings';
import {
    formatResetTitle,
    formatResetShort,
    limitColor,
    limitLabel,
} from '@/lib/limit-usage';
import { t, translateError } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type ChosenPlans = Record<LimitCli, string> | null;

type QuotaAccount = {
    key: string;
    cli: QuotaRingCli;
    profileId: number;
    login: string;
    reportedPlan: string | null;
    active: boolean;
    limits: LimitUsage[] | null | undefined;
    isRefreshing: boolean;
    refreshFailure: string | null;
};

const CLAUDE_USAGE_URL = 'https://claude.ai/settings/usage';

const PROVIDERS: Record<
    QuotaRingCli,
    { label: string; Icon: ComponentType<{ className?: string }>; home: string }
> = {
    claude: { label: 'Claude Code', Icon: ClaudeIcon, home: '~/.claude' },
    codex: { label: 'Codex', Icon: CodexIcon, home: '~/.codex' },
    antigravity: {
        label: 'Antigravity',
        Icon: AntigravityIcon,
        home: '~/.gemini/antigravity-cli',
    },
};

const QUOTA_CLIS = ['claude', 'codex', 'antigravity'] as const;
const DEFAULT_PROFILE = 0;
const HIDE_EMAILS_KEY = 'codexis.usage.hide_emails';

const readHideEmails = (): boolean => {
    try {
        return localStorage.getItem(HIDE_EMAILS_KEY) === 'true';
    } catch {
        return false;
    }
};

const saveHideEmails = (isHidden: boolean) => {
    try {
        localStorage.setItem(HIDE_EMAILS_KEY, String(isHidden));
    } catch {
        // * Storage can be blocked; the choice then lasts for this page only.
    }
};

export const maskEmail = (login: string): string => {
    const at = login.indexOf('@');

    return at <= 0 ? login : `${login[0]}•••${login.slice(at)}`;
};

function planBadge(account: QuotaAccount, plans: ChosenPlans): string | null {
    if (account.reportedPlan !== null) {
        return account.reportedPlan.toUpperCase();
    }

    if (account.cli === 'antigravity') {
        return null;
    }

    const chosen = plans?.[account.cli] ?? '';

    return (
        CLI_PLANS[account.cli].find((option) => option.value === chosen)
            ?.label ?? null
    );
}

const patchAccount = (
    accounts: QuotaAccount[],
    key: string,
    changes: Partial<QuotaAccount>,
) =>
    accounts.map((account) =>
        account.key === key ? { ...account, ...changes } : account,
    );

const reportedPlanOf = (status: AuthStatus | null): string | null => {
    const label = translateError('auth.detail.plan');

    return (
        status?.details.find((row) => row.label === label)?.value.trim() || null
    );
};

function limitName(limit: LimitUsage): string {
    const model = /^Current week \((.+)\)$/.exec(limit.label)?.[1];

    if (limit.label === 'Current session') {
        return t('usage_limits.session');
    }

    if (limit.label === 'Current week (all models)') {
        return t('usage_limits.weekly');
    }

    return model === undefined
        ? limitLabel(limit.label)
        : t('usage_limits.weekly_model', { model });
}

function LimitRow({ limit }: { limit: LimitUsage }) {
    const percent = Math.min(100, Math.max(0, limit.percent));
    const name = limitName(limit);
    const used = `${name} · ${t('usage_limits.percent_used', {
        percent: Math.round(percent),
    })}`;
    const reset = limit.resets === null ? null : formatResetShort(limit.resets);

    return (
        <li
            className="col-span-4 grid grid-cols-subgrid items-center"
            title={
                limit.resets === null
                    ? used
                    : `${used}\n${formatResetTitle(limit.resets)}`
            }
        >
            <span className="truncate text-muted-foreground">{name}</span>
            <span
                role="progressbar"
                aria-label={used}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
                className="h-1 overflow-hidden rounded-full bg-muted"
            >
                <span
                    className={cn(
                        'block h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none',
                        limitColor(percent),
                    )}
                    style={{ width: `${Math.max(percent, 1)}%` }}
                />
            </span>
            <span className="text-right font-medium tabular-nums">
                {Math.round(percent)}%
            </span>
            <span className="inline-flex min-w-[6.5rem] items-center justify-end gap-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {reset !== null && (
                    <>
                        <Clock3 aria-hidden="true" className="size-3" />
                        {reset}
                    </>
                )}
            </span>
        </li>
    );
}

function AccountCard({
    account,
    plans,
    isEmailHidden,
    onUse,
    onManage,
    onRefresh,
}: {
    account: QuotaAccount;
    plans: ChosenPlans;
    isEmailHidden: boolean;
    onUse: () => void;
    onManage: () => void;
    onRefresh: () => void;
}) {
    const plan = planBadge(account, plans);
    const { limits } = account;

    return (
        <article className="flex min-w-0 animate-in flex-col gap-2.5 rounded-lg border bg-card/40 px-4 py-3 text-sm duration-200 fade-in-0 motion-reduce:animate-none">
            <header className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold">
                    {isEmailHidden ? maskEmail(account.login) : account.login}
                </span>
                {plan !== null && (
                    <span className="shrink-0 rounded-sm bg-muted px-1.5 py-px text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {plan}
                    </span>
                )}
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {account.profileId === DEFAULT_PROFILE
                        ? PROVIDERS[account.cli].home
                        : t('usage_limits.profile_folder')}
                </span>
                {account.isRefreshing && (
                    <RotateCw
                        role="status"
                        aria-label={t('usage_limits.refreshing')}
                        className="size-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                    />
                )}
                <RowActionsMenu
                    triggerLabel={t('usage_limits.account_actions')}
                    triggerClassName="size-6"
                    items={[
                        {
                            label: t('usage_limits.refresh_account'),
                            icon: RotateCw,
                            disabled: account.isRefreshing,
                            onSelect: onRefresh,
                        },
                        ...(account.cli === 'claude'
                            ? [
                                  {
                                      label: t('usage_limits.extra_usage'),
                                      icon: ExternalLink,
                                      onSelect: () => {
                                          window.open(
                                              CLAUDE_USAGE_URL,
                                              '_blank',
                                              'noopener',
                                          );
                                      },
                                  },
                              ]
                            : []),
                        ...(account.active
                            ? []
                            : [
                                  {
                                      label: t(
                                          'usage_limits.use_for_new_agents',
                                      ),
                                      separatorBefore: true,
                                      onSelect: onUse,
                                  },
                              ]),
                        {
                            label: t('usage_limits.manage_accounts'),
                            separatorBefore: account.active,
                            onSelect: onManage,
                        },
                    ]}
                />
            </header>
            {limits === undefined || limits === null || limits.length === 0 ? (
                <p className="text-muted-foreground">
                    {limits === undefined
                        ? t('usage_page.reading_usage')
                        : limits === null
                          ? t('usage_limits.no_data')
                          : t('usage_page.no_quotas_reported')}
                </p>
            ) : (
                <ul className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3rem_auto] gap-x-3 gap-y-2">
                    {limits.map((limit, index) => (
                        <LimitRow
                            key={`${limit.label}:${index}`}
                            limit={limit}
                        />
                    ))}
                </ul>
            )}
            {account.refreshFailure !== null && (
                <p role="alert" className="text-destructive">
                    {account.refreshFailure}
                </p>
            )}
            {account.active && (
                <footer className="flex items-center gap-1.5 border-t pt-2 text-xs">
                    <CheckCircle2 aria-hidden="true" className="size-3.5" />
                    {t('usage_limits.default_for_new_agents')}
                </footer>
            )}
        </article>
    );
}

export function QuotaSection({
    plans,
    onManage,
}: {
    plans: ChosenPlans;
    onManage: (cli: QuotaRingCli) => void;
}) {
    const [groups, setGroups] = useState<
        Partial<Record<QuotaRingCli, QuotaAccount[]>>
    >({});
    const [failures, setFailures] = useState<
        Partial<Record<QuotaRingCli, string | null>>
    >({});
    const [isEmailHidden, setIsEmailHidden] = useState(readHideEmails);
    const [reload, setReload] = useState(0);
    const [actionFailure, setActionFailure] = useState<string | null>(null);

    const patch = useCallback(
        (account: QuotaAccount, changes: Partial<QuotaAccount>) => {
            setGroups((current) => ({
                ...current,
                [account.cli]: patchAccount(
                    current[account.cli] ?? [],
                    account.key,
                    changes,
                ),
            }));
        },
        [],
    );

    useEffect(() => {
        let cancelled = false;
        for (const cli of QUOTA_CLIS) {
            ideAuth
                .accounts(cli, cli === 'antigravity')
                .then((entries) => {
                    if (cancelled) {
                        return;
                    }

                    const next = entries
                        .filter(
                            ({ status }) => status === null || status.loggedIn,
                        )
                        .map(({ profile, status, limits }): QuotaAccount => ({
                            key: `${cli}:${profile.id}`,
                            cli,
                            profileId: profile.id,
                            login: status?.account ?? profile.name,
                            reportedPlan: reportedPlanOf(status),
                            active: profile.active,
                            limits: cli === 'antigravity' ? limits : undefined,
                            isRefreshing: false,
                            refreshFailure: null,
                        }));

                    setFailures((current) => ({ ...current, [cli]: null }));
                    setGroups((current) => ({ ...current, [cli]: next }));

                    if (cli === 'antigravity') {
                        return;
                    }

                    for (const account of next) {
                        readLimits(cli, account.profileId, reload > 0).then(
                            (limits) =>
                                !cancelled && patch(account, { limits }),
                            () =>
                                !cancelled && patch(account, { limits: null }),
                        );
                    }
                })
                .catch((caught: unknown) => {
                    if (!cancelled) {
                        setFailures((current) => ({
                            ...current,
                            [cli]: errorText(caught),
                        }));
                    }
                });
        }

        return () => {
            cancelled = true;
        };
    }, [reload, patch]);

    const toggleEmails = () =>
        setIsEmailHidden((current) => {
            saveHideEmails(!current);

            return !current;
        });

    const refreshAccount = useCallback(
        (target: QuotaAccount) => {
            patch(target, { isRefreshing: true, refreshFailure: null });
            const request =
                target.cli === 'antigravity'
                    ? ideAuth
                          .accounts(target.cli, true)
                          .then(
                              (entries) =>
                                  entries.find(
                                      ({ profile }) =>
                                          profile.id === target.profileId,
                                  )?.limits ?? null,
                          )
                    : readLimits(target.cli, target.profileId, true);
            request.then(
                (limits) => patch(target, { limits, isRefreshing: false }),
                (caught: unknown) =>
                    patch(target, {
                        isRefreshing: false,
                        refreshFailure: errorText(caught),
                    }),
            );
        },
        [patch],
    );

    const use = useCallback((account: QuotaAccount) => {
        setActionFailure(null);
        ideProfiles
            .select(account.cli, account.profileId)
            .then(() => setReload((value) => value + 1))
            .catch((caught: unknown) => setActionFailure(errorText(caught)));
    }, []);

    const isLoading = QUOTA_CLIS.some((cli) => !groups[cli] && !failures[cli]);
    const hasAccounts = QUOTA_CLIS.some((cli) => groups[cli]?.length);
    const blocks = QUOTA_CLIS.map((cli) => ({
        cli,
        accounts: groups[cli] ?? [],
    })).filter(
        (block) =>
            block.accounts.length > 0 ||
            (hasAccounts && block.cli === 'antigravity' && groups.antigravity),
    );

    return (
        <section
            aria-label={t('usage_limits.title')}
            className="flex flex-col gap-4"
        >
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{t('usage_limits.official_quota')}</span>
                <button
                    type="button"
                    aria-pressed={isEmailHidden}
                    onClick={toggleEmails}
                    className="inline-flex items-center gap-1.5 rounded-sm transition-colors duration-150 hover:text-foreground motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    {isEmailHidden ? (
                        <Eye aria-hidden="true" className="size-3.5" />
                    ) : (
                        <EyeOff aria-hidden="true" className="size-3.5" />
                    )}
                    {isEmailHidden
                        ? t('usage_limits.show_emails')
                        : t('usage_limits.hide_emails')}
                </button>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('usage_limits.refresh')}
                    title={t('usage_limits.refresh')}
                    onClick={() => setReload((value) => value + 1)}
                    className="size-6"
                >
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                </Button>
            </div>
            {QUOTA_CLIS.map(
                (cli) =>
                    failures[cli] && (
                        <p
                            key={cli}
                            role="alert"
                            className="text-sm text-destructive"
                        >
                            {PROVIDERS[cli].label} · {failures[cli]}
                        </p>
                    ),
            )}
            {actionFailure !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {actionFailure}
                </p>
            )}
            {isLoading && (
                <p className="text-xs text-muted-foreground">
                    {t('usage_page.loading')}
                </p>
            )}
            {!isLoading &&
                !hasAccounts &&
                !Object.values(failures).some(Boolean) && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
                        {t('usage_limits.no_accounts')}
                        <div className="flex flex-wrap gap-2">
                            {QUOTA_CLIS.map((cli) => (
                                <Button
                                    key={cli}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onManage(cli)}
                                >
                                    <Plus aria-hidden="true" />
                                    {t('usage_limits.add_account_for', {
                                        name: PROVIDERS[cli].label,
                                    })}
                                </Button>
                            ))}
                        </div>
                    </div>
                )}
            {blocks.map(({ cli, accounts: ofCli }) => {
                const { Icon, label } = PROVIDERS[cli];

                return (
                    <section key={cli} className="flex flex-col gap-2">
                        <header className="flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-2 text-sm font-semibold">
                                <Icon aria-hidden="true" className="size-4" />
                                {label}
                            </h3>
                            <button
                                type="button"
                                onClick={() => onManage(cli)}
                                className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground transition-colors duration-150 hover:text-foreground motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                <Plus aria-hidden="true" className="size-3.5" />
                                {t('usage_limits.add_account')}
                            </button>
                        </header>
                        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                            {ofCli.map((account) => (
                                <AccountCard
                                    key={account.key}
                                    account={account}
                                    plans={plans}
                                    isEmailHidden={isEmailHidden}
                                    onUse={() => use(account)}
                                    onRefresh={() => refreshAccount(account)}
                                    onManage={() => onManage(cli)}
                                />
                            ))}
                        </div>
                    </section>
                );
            })}
        </section>
    );
}
