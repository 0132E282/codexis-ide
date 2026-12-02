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
import { ClaudeIcon, CodexIcon } from '@/icons';
import { errorText } from '@/lib/ide';
import { ideAuth, type AuthStatus, type LimitUsage } from '@/lib/ide-auth';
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

/** Plan chosen for each CLI in the settings; null when the settings cannot be read. */
export type ChosenPlans = Record<LimitCli, string> | null;

/** One signed-in Claude or Codex account and the limits its CLI reports for it. */
type QuotaAccount = {
    key: string;
    cli: LimitCli;
    profileId: number;
    /** Email the CLI reports, else the account's name in the IDE. */
    login: string;
    /** Plan the CLI itself reports (Claude's `subscriptionType`); null when it reports none. */
    reportedPlan: string | null;
    /** The account new chats of this CLI use. */
    active: boolean;
    /** Undefined while they load, null when unreadable or not offered. */
    limits: LimitUsage[] | null | undefined;
    /** This account's limits are being read again on request. */
    isRefreshing: boolean;
    /** Why the last refresh of this account failed; null when it did not. */
    refreshFailure: string | null;
};

// * Claude sells extra usage on its own settings page (the link `claude` itself prints on a limit message); there is no early reset the IDE can trigger.
const CLAUDE_USAGE_URL = 'https://claude.ai/settings/usage';

const PROVIDERS: Record<
    LimitCli,
    { label: string; Icon: ComponentType<{ className?: string }>; home: string }
> = {
    claude: { label: 'Claude Code', Icon: ClaudeIcon, home: '~/.claude' },
    codex: { label: 'Codex', Icon: CodexIcon, home: '~/.codex' },
};

const QUOTA_CLIS = ['claude', 'codex'] as const;
// * Account 0 is the CLI's own login on this machine; the others live in a folder of the IDE.
const DEFAULT_PROFILE = 0;
const HIDE_EMAILS_KEY = 'codexis.usage.hide_emails';

const readHideEmails = (): boolean => {
    try {
        return localStorage.getItem(HIDE_EMAILS_KEY) === 'true';
    } catch {
        // * Storage can be blocked; the emails are then shown, as by default.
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

/** "k•••@geteasy.ai"; a login that is not an email stays as it is. */
export const maskEmail = (login: string): string => {
    const at = login.indexOf('@');

    return at <= 0 ? login : `${login[0]}•••${login.slice(at)}`;
};

/** The plan to show on an account: what the CLI reports, else what was chosen in the settings. */
function planBadge(account: QuotaAccount, plans: ChosenPlans): string | null {
    if (account.reportedPlan !== null) {
        return account.reportedPlan.toUpperCase();
    }

    const chosen = plans?.[account.cli] ?? '';

    return (
        CLI_PLANS[account.cli].find((option) => option.value === chosen)
            ?.label ?? null
    );
}

const reportedPlanOf = (status: AuthStatus | null): string | null => {
    const label = translateError('auth.detail.plan');

    return (
        status?.details.find((row) => row.label === label)?.value.trim() || null
    );
};

/** Short label of a limit as the reference names them: "Session (5h)", "Weekly", "Weekly · Fable". */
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
                        'block h-full rounded-full',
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
        <article className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card/40 px-4 py-3 text-sm">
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
                        // * Claude sells extra usage on its website; neither CLI offers a per-window reset the IDE can trigger.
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
                    {limits.map((limit) => (
                        <LimitRow key={limit.label} limit={limit} />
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

/**
 * Plan limits of every signed-in Claude and Codex account, one block per provider, read from the CLIs themselves.
 * Antigravity is not shown: the IDE does not read an Antigravity quota.
 */
export function QuotaSection({
    plans,
    onManage,
}: {
    plans: ChosenPlans;
    /** Opens the existing account page of a CLI (add, sign in, sign out). */
    onManage: (cli: LimitCli) => void;
}) {
    /** Null while they load. */
    const [accounts, setAccounts] = useState<QuotaAccount[] | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [isEmailHidden, setIsEmailHidden] = useState(readHideEmails);
    const [reload, setReload] = useState(0);
    const [actionFailure, setActionFailure] = useState<string | null>(null);

    // * Each reload after the first asks the CLIs again, past the one-minute cache the rail rings share.
    useEffect(() => {
        let cancelled = false;
        const isFresh = reload > 0;
        const setLimitsOf = (key: string, limits: LimitUsage[] | null) =>
            setAccounts(
                (current) =>
                    current?.map((account) =>
                        account.key === key ? { ...account, limits } : account,
                    ) ?? null,
            );

        ideProfiles
            .list()
            .then(async (profiles) => {
                const candidates = profiles.filter(
                    (profile) =>
                        profile.cli === 'claude' || profile.cli === 'codex',
                );
                const entries = await Promise.all(
                    candidates.map(async (profile) => ({
                        profile,
                        cli: profile.cli as LimitCli,
                        status: await ideAuth
                            .statusProfile(profile.cli as LimitCli, profile.id)
                            .catch(() => null),
                    })),
                );

                if (cancelled) {
                    return;
                }

                // * An account that is not signed in is left out; one whose state cannot be read stays.
                const next = entries
                    .filter(({ status }) => status === null || status.loggedIn)
                    .map(({ profile, cli, status }): QuotaAccount => ({
                        key: `${cli}:${profile.id}`,
                        cli,
                        profileId: profile.id,
                        login: status?.account ?? profile.name,
                        reportedPlan: reportedPlanOf(status),
                        active: profile.active,
                        limits: undefined,
                        isRefreshing: false,
                        refreshFailure: null,
                    }));

                setFailure(null);
                setAccounts(next);

                for (const account of next) {
                    readLimits(account.cli, account.profileId, isFresh).then(
                        (limits) =>
                            !cancelled && setLimitsOf(account.key, limits),
                        () => !cancelled && setLimitsOf(account.key, null),
                    );
                }
            })
            .catch(
                (caught: unknown) =>
                    !cancelled && setFailure(errorText(caught)),
            );

        return () => {
            cancelled = true;
        };
    }, [reload]);

    const toggleEmails = () =>
        setIsEmailHidden((current) => {
            saveHideEmails(!current);

            return !current;
        });

    // * One account read again past the one-minute cache; a failure stays in its card.
    const refreshAccount = useCallback((target: QuotaAccount) => {
        const patch = (changes: Partial<QuotaAccount>) =>
            setAccounts(
                (current) =>
                    current?.map((account) =>
                        account.key === target.key
                            ? { ...account, ...changes }
                            : account,
                    ) ?? null,
            );

        patch({ isRefreshing: true, refreshFailure: null });
        readLimits(target.cli, target.profileId, true).then(
            (limits) => patch({ limits, isRefreshing: false }),
            (caught: unknown) =>
                patch({
                    isRefreshing: false,
                    refreshFailure: errorText(caught),
                }),
        );
    }, []);

    const use = useCallback((account: QuotaAccount) => {
        setActionFailure(null);
        ideProfiles
            .select(account.cli, account.profileId)
            .then(() => setReload((value) => value + 1))
            .catch((caught: unknown) => setActionFailure(errorText(caught)));
    }, []);

    const blocks = QUOTA_CLIS.map((cli) => ({
        cli,
        accounts: (accounts ?? []).filter((account) => account.cli === cli),
    })).filter((block) => block.accounts.length > 0);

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
                    className="inline-flex items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
            {failure !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {failure}
                </p>
            )}
            {actionFailure !== null && (
                <p role="alert" className="text-sm text-destructive">
                    {actionFailure}
                </p>
            )}
            {accounts === null && failure === null && (
                <p className="text-xs text-muted-foreground">
                    {t('usage_page.loading')}
                </p>
            )}
            {accounts !== null && blocks.length === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground">
                    {t('usage_limits.no_accounts')}
                    <div className="flex gap-2">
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
                                className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
