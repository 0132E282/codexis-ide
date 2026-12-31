import { ArrowLeft, MoreHorizontal, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { API_KEY_MAX_LENGTH } from '@/lib/limits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import InputField from '@/components/form/field/input-field';
import { RowActionsMenu } from '@/components/tables/row-actions-menu';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorText, type AgentCli } from '@/lib/ide';
import { ideAuth, type AuthStatus, type LimitUsage } from '@/lib/ide-auth';
import {
    formatResetTitle,
    formatReset,
    limitColor,
    limitLabel,
} from '@/lib/limit-usage';
import { ideUsage, type CliUsage } from '@/lib/ide-usage';
import { ideProfiles, type Profile, type ProfileCli } from '@/lib/ide-profiles';
import type { ReactNode } from 'react';
import { LoginCodeDialog } from '@/components/shell/login-code-dialog';
import { t } from '@/lib/i18n';

const DEFAULT_PROFILE = 0;

const PROVIDER: Record<ProfileCli, string> = {
    claude: 'Anthropic',
    codex: 'ChatGPT',
    gemini: 'Google',
    antigravity: 'Google',
    github: 'GitHub',
};

const NO_USAGE: ProfileCli[] = ['github', 'gemini'];

const hasUsage = (
    cli: ProfileCli,
): cli is Exclude<AgentCli, 'ollama' | 'openclaw'> => !NO_USAGE.includes(cli);

const POLL_MILLISECONDS = 3000;

const formatTokens = (value: number): string =>
    new Intl.NumberFormat('vi', { notation: 'compact' }).format(value);

const describeUsage = (usage: CliUsage): string[] =>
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

function ClaudeLimits({ limits }: { limits: LimitUsage[] | null }) {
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

export function ManageAccountsPage({
    cli,
    title,
    onBack,
    onChanged,
    apiKey,
}: {
    cli: ProfileCli;
    title: string;
    onBack: () => void;
    onChanged: () => void;
    apiKey?: ReactNode;
}) {
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [statuses, setStatuses] = useState<Record<number, AuthStatus>>({});
    const [usages, setUsages] = useState<Record<number, CliUsage>>({});
    const [limits, setLimits] = useState<Record<number, LimitUsage[] | null>>(
        {},
    );
    const requested = useRef(new Set<number>());
    const unfinishedProfile = useRef<number | null>(null);
    const [detailId, setDetailId] = useState<number | null>(null);
    const [addOpen, setAddOpen] = useState(false);
    const [code, setCode] = useState<string | null>(null);
    const [codeLogin, setCodeLogin] = useState<{
        id: number;
        url: string;
    } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            ideProfiles
                .list()
                .then(async (all) => {
                    const mine = all.filter((profile) => profile.cli === cli);
                    const read = await Promise.all(
                        mine.map((profile) =>
                            ideAuth.statusProfile(cli, profile.id),
                        ),
                    );
                    if (
                        mine.some(
                            (profile, index) =>
                                profile.id === unfinishedProfile.current &&
                                read[index].loggedIn,
                        )
                    ) {
                        unfinishedProfile.current = null;
                    }
                    const used = !hasUsage(cli)
                        ? []
                        : await Promise.all(
                              mine.map((profile) =>
                                  ideUsage.statsProfile(cli, profile.id),
                              ),
                          );

                    setProfiles(mine);
                    setUsages(
                        Object.fromEntries(
                            used.map((usage, index) => [mine[index].id, usage]),
                        ),
                    );
                    setStatuses(
                        Object.fromEntries(
                            mine.map((profile, index) => [
                                profile.id,
                                read[index],
                            ]),
                        ),
                    );
                })
                .catch((caught) => setError(errorText(caught))),
        [cli],
    );

    useEffect(() => {
        void load();

        let reading = false;
        const timer = window.setInterval(() => {
            if (reading) {
                return;
            }

            reading = true;
            void load().finally(() => {
                reading = false;
            });
        }, POLL_MILLISECONDS);

        return () => window.clearInterval(timer);
    }, [load]);

    const signedIn = profiles
        .filter((profile) => statuses[profile.id]?.loggedIn)
        .map((profile) => profile.id)
        .join(',');

    useEffect(() => {
        if (cli !== 'claude') {
            return;
        }

        for (const id of signedIn.split(',').filter(Boolean).map(Number)) {
            if (requested.current.has(id)) {
                continue;
            }

            requested.current.add(id);
            ideAuth
                .claudeUsage(id)
                .then((read) => setLimits((all) => ({ ...all, [id]: read })))
                .catch(() => setLimits((all) => ({ ...all, [id]: null })));
        }
    }, [cli, signedIn]);

    const detail = detailId === null ? undefined : statuses[detailId];
    const defaultProfile = profiles.find(
        (profile) => profile.id === DEFAULT_PROFILE,
    );

    const rename = (profile: Profile, name: string) => {
        const next = name.trim();

        if (next !== '' && next !== profile.name) {
            run(ideProfiles.rename(cli, profile.id, next));
        }
    };

    const run = (action: Promise<unknown>) => {
        setBusy(true);
        setError(null);
        action
            .then(() => load())
            .then(onChanged)
            .catch((caught) => setError(errorText(caught)))
            .finally(() => setBusy(false));
    };

    const login = (id: number) =>
        ideAuth.login(cli, id).then((shown) => {
            if (cli === 'antigravity' && shown !== null) {
                setCodeLogin({ id, url: shown });
            } else {
                setCode(shown);
            }
        });

    const submitCode = (code: string) =>
        ideAuth.submitCode(cli, codeLogin?.id, code).then(() => {
            setCodeLogin(null);

            return load().then(onChanged);
        });

    const cancelCode = () => {
        void ideAuth.cancelLogin(cli, codeLogin?.id).catch(() => undefined);
        setCodeLogin(null);
    };

    const addAccount = async () => {
        const pending = profiles.find(
            (profile) =>
                cli === 'antigravity' &&
                profile.id === unfinishedProfile.current &&
                !profile.active &&
                !statuses[profile.id]?.loggedIn,
        );
        if (
            pending &&
            !(await ideAuth.statusProfile(cli, pending.id)).loggedIn
        ) {
            setAddOpen(false);
            return login(pending.id);
        }

        const all = await ideProfiles.add(
            cli,
            `Tài khoản ${profiles.length + 1}`,
        );
        const mine = all.filter((profile) => profile.cli === cli);
        const created = mine.at(-1);
        setAddOpen(false);

        if (created !== undefined) {
            if (cli === 'antigravity') {
                unfinishedProfile.current = created.id;
                setProfiles(mine);
            }
            await login(created.id);
        }
    };

    const duplicateProfiles = new Set<number>();
    if (cli === 'antigravity') {
        const emails = new Set<string>();
        for (const [id, status] of Object.entries(statuses)) {
            const email = status.account?.trim().toLowerCase();
            if (!status.loggedIn || !email) continue;
            if (emails.has(email)) duplicateProfiles.add(Number(id));
            emails.add(email);
        }
    }

    const isGoogleOnly = cli === 'antigravity';
    const cliAccountButton = cli === 'antigravity' &&
        statuses[DEFAULT_PROFILE]?.loggedIn &&
        !defaultProfile?.active && (
            <Button
                type="button"
                variant="outline"
                className="w-full rounded-[8px]"
                disabled={busy}
                onClick={() =>
                    run(
                        ideProfiles
                            .select(cli, DEFAULT_PROFILE)
                            .then(() => setAddOpen(false)),
                    )
                }
            >
                {t('manage_accounts_page.use_cli_account')}
            </Button>
        );
    const signInButton = (
        <Button
            type="button"
            className="w-full rounded-[8px]"
            disabled={busy}
            onClick={() => run(addAccount())}
        >
            {t('manage_accounts_page.sign_in_with_name', {
                name: PROVIDER[cli],
            })}
        </Button>
    );

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('common.back')}
                    title={t('common.back')}
                    onClick={onBack}
                    className="text-muted-foreground"
                >
                    <ArrowLeft aria-hidden="true" />
                </Button>
                <h2 className="min-w-0 flex-1 text-base font-semibold">
                    {t('common.manage_name_accounts', { name: title })}
                </h2>
                <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => setAddOpen(true)}
                >
                    <Plus aria-hidden="true" />
                    {t('manage_accounts_page.add_new')}
                </Button>
            </div>
            <div className="flex flex-col gap-4">
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-muted/50 text-xs text-muted-foreground">
                            <tr>
                                <th className="px-2 py-2 font-medium whitespace-nowrap">
                                    {t('manage_accounts_page.account')}
                                </th>
                                <th className="px-2 py-2 font-medium whitespace-nowrap">
                                    {t('manage_accounts_page.connection_type')}
                                </th>
                                <th className="px-2 py-2 font-medium whitespace-nowrap">
                                    {t('manage_accounts_page.status')}
                                </th>
                                {hasUsage(cli) && (
                                    <th className="px-2 py-2 font-medium whitespace-nowrap">
                                        Usage
                                    </th>
                                )}
                                <th className="w-px px-2 py-2 text-right font-medium whitespace-nowrap">
                                    {t('manage_accounts_page.actions')}
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {profiles.map((profile) => {
                                const status = statuses[profile.id];
                                const isAdded = profile.id !== DEFAULT_PROFILE;
                                const isDuplicate = duplicateProfiles.has(
                                    profile.id,
                                );
                                const canUse =
                                    !profile.active && status?.loggedIn;

                                return (
                                    <tr
                                        key={profile.id}
                                        className="border-t align-middle"
                                    >
                                        <td className="max-w-[240px] min-w-[160px] px-2 py-2">
                                            <div className="flex min-w-0 items-center gap-2">
                                                {status?.account ===
                                                    undefined && isAdded ? (
                                                    <InputField
                                                        name={`account-name-${profile.id}`}
                                                        key={`${profile.id}-${profile.name}`}
                                                        defaultValue={
                                                            profile.name
                                                        }
                                                        maxLength={40}
                                                        aria-label={t(
                                                            'manage_accounts_page.account_name',
                                                        )}
                                                        disabled={busy}
                                                        onBlur={(event) =>
                                                            rename(
                                                                profile,
                                                                event
                                                                    .currentTarget
                                                                    .value,
                                                            )
                                                        }
                                                        onKeyDown={(event) => {
                                                            if (
                                                                event.key ===
                                                                'Enter'
                                                            ) {
                                                                event.currentTarget.blur();
                                                            }
                                                        }}
                                                        className="h-7 w-full min-w-0 px-2 text-sm font-medium"
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        className="truncate rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                                        title={t(
                                                            'common.view_details',
                                                        )}
                                                        onClick={() =>
                                                            setDetailId(
                                                                profile.id,
                                                            )
                                                        }
                                                    >
                                                        {status?.account ??
                                                            profile.name}
                                                    </button>
                                                )}
                                                {profile.active && (
                                                    <Badge
                                                        variant="secondary"
                                                        className="shrink-0"
                                                    >
                                                        {t(
                                                            'manage_accounts_page.in_use',
                                                        )}
                                                    </Badge>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-2 py-2 whitespace-nowrap">
                                            {isAdded ? 'Authentication' : 'CLI'}
                                        </td>
                                        <td className="px-2 py-2 whitespace-nowrap">
                                            {status === undefined ? (
                                                '...'
                                            ) : !status.installed ? (
                                                t(
                                                    'manage_accounts_page.cli_not_installed',
                                                )
                                            ) : isDuplicate ? (
                                                <span className="text-destructive">
                                                    {t(
                                                        'manage_accounts_page.duplicate_google',
                                                    )}
                                                </span>
                                            ) : status.loggedIn ? (
                                                <span className="inline-flex items-center gap-1.5">
                                                    <span
                                                        aria-hidden="true"
                                                        className="size-1.5 rounded-full bg-green-500"
                                                    />
                                                    {t(
                                                        'manage_accounts_page.connected',
                                                    )}
                                                </span>
                                            ) : (
                                                t('common.not_connected')
                                            )}
                                        </td>
                                        {hasUsage(cli) && (
                                            <td className="px-2 py-2 text-xs whitespace-nowrap text-muted-foreground">
                                                {cli === 'claude' &&
                                                limits[profile.id] !==
                                                    undefined ? (
                                                    <ClaudeLimits
                                                        limits={
                                                            limits[profile.id]
                                                        }
                                                    />
                                                ) : usages[profile.id] ===
                                                      undefined ||
                                                  (cli === 'claude' &&
                                                      status?.loggedIn) ? (
                                                    '...'
                                                ) : (
                                                    describeUsage(
                                                        usages[profile.id],
                                                    ).map((line) => (
                                                        <div key={line}>
                                                            {line}
                                                        </div>
                                                    ))
                                                )}
                                            </td>
                                        )}
                                        <td className="px-2 py-2 whitespace-nowrap">
                                            <div className="flex items-center justify-end gap-1">
                                                {status?.installed &&
                                                    (!status.loggedIn ||
                                                        isDuplicate) && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                run(
                                                                    login(
                                                                        profile.id,
                                                                    ),
                                                                )
                                                            }
                                                        >
                                                            {t(
                                                                'manage_accounts_page.reconnect',
                                                            )}
                                                        </Button>
                                                    )}
                                                {(isAdded || canUse) && (
                                                    <RowActionsMenu
                                                        triggerLabel={t(
                                                            'manage_accounts_page.actions',
                                                        )}
                                                        trigger={
                                                            <Button
                                                                type="button"
                                                                size="icon-sm"
                                                                variant="ghost"
                                                                aria-label={t(
                                                                    'manage_accounts_page.actions',
                                                                )}
                                                                title={t(
                                                                    'manage_accounts_page.actions',
                                                                )}
                                                                disabled={busy}
                                                            >
                                                                <MoreHorizontal aria-hidden="true" />
                                                            </Button>
                                                        }
                                                        items={[
                                                            ...(canUse
                                                                ? [
                                                                      {
                                                                          label: t(
                                                                              'manage_accounts_page.use',
                                                                          ),
                                                                          onSelect:
                                                                              () =>
                                                                                  run(
                                                                                      ideProfiles.select(
                                                                                          cli,
                                                                                          profile.id,
                                                                                      ),
                                                                                  ),
                                                                      },
                                                                  ]
                                                                : []),
                                                            ...(isAdded &&
                                                            status?.loggedIn
                                                                ? [
                                                                      {
                                                                          label: t(
                                                                              'common.disconnect',
                                                                          ),
                                                                          onSelect:
                                                                              () =>
                                                                                  run(
                                                                                      ideAuth.logout(
                                                                                          cli,
                                                                                          profile.id,
                                                                                      ),
                                                                                  ),
                                                                      },
                                                                  ]
                                                                : []),
                                                            ...(isAdded
                                                                ? [
                                                                      {
                                                                          label: t(
                                                                              'common.delete',
                                                                          ),
                                                                          destructive: true,
                                                                          onSelect:
                                                                              () =>
                                                                                  run(
                                                                                      ideProfiles.remove(
                                                                                          cli,
                                                                                          profile.id,
                                                                                      ),
                                                                                  ),
                                                                      },
                                                                  ]
                                                                : []),
                                                        ]}
                                                    />
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                {code !== null && (
                    <p className="animate-in text-xs duration-150 fade-in-0 motion-reduce:animate-none">
                        {t('common.enter_the_code')}{' '}
                        <strong className="font-mono">{code}</strong>{' '}
                        {t('common.at_github_com_login')}
                    </p>
                )}
                {error !== null && (
                    <p role="alert" className="text-xs text-destructive">
                        {error}
                    </p>
                )}
            </div>
            {codeLogin !== null && (
                <LoginCodeDialog
                    url={codeLogin.url}
                    hint={t('manage_accounts_page.choose_google')}
                    onSubmit={submitCode}
                    onCancel={cancelCode}
                />
            )}
            <Dialog
                open={detailId !== null}
                onOpenChange={(open) => !open && setDetailId(null)}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {detail?.account ??
                                t('manage_accounts_page.account_details')}
                        </DialogTitle>
                        <DialogDescription>
                            {t(
                                'manage_accounts_page.information_reported_by_the',
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    {detail !== undefined && (
                        <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-left text-sm">
                                <thead className="bg-muted/50 text-xs text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">
                                            {t('manage_accounts_page.item')}
                                        </th>
                                        <th className="px-3 py-2 font-medium">
                                            {t('common.value')}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[
                                        {
                                            label: t(
                                                'manage_accounts_page.status',
                                            ),
                                            value: !detail.installed
                                                ? t('common.not_installed')
                                                : detail.loggedIn
                                                  ? t(
                                                        'manage_accounts_page.connected2',
                                                    )
                                                  : t('common.not_connected'),
                                        },
                                        ...detail.details,
                                    ].map((row) => (
                                        <tr
                                            key={row.label}
                                            className="border-t"
                                        >
                                            <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                                                {row.label}
                                            </td>
                                            <td className="px-3 py-2 break-all">
                                                {row.value}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogContent className="w-[calc(100%_-_2rem)] rounded-[14px] sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle
                            className={isGoogleOnly ? 'pr-6' : undefined}
                        >
                            {t('manage_accounts_page.add_new_name_account', {
                                name: title,
                            })}
                        </DialogTitle>
                        <DialogDescription>
                            {isGoogleOnly
                                ? t('manage_accounts_page.choose_google')
                                : t(
                                      'manage_accounts_page.choose_how_to_connect',
                                  )}
                        </DialogDescription>
                    </DialogHeader>
                    {isGoogleOnly ? (
                        <div className="flex flex-col gap-2">
                            {signInButton}
                            {cliAccountButton}
                        </div>
                    ) : (
                        <Tabs defaultValue="login">
                            <TabsList className="w-full rounded-[10px] [&>button]:rounded-[8px]">
                                <TabsTrigger value="login">
                                    {t('common.sign_in')}
                                </TabsTrigger>
                                <TabsTrigger value="api">
                                    {t('manage_accounts_page.enter_api_key')}
                                </TabsTrigger>
                            </TabsList>
                            <TabsContent
                                value="login"
                                className="flex flex-col gap-3 pt-3"
                            >
                                <p className="text-muted-foreground">
                                    {t(
                                        'manage_accounts_page.open_the_name_sign',
                                        {
                                            name: PROVIDER[cli],
                                        },
                                    )}
                                </p>
                                {signInButton}
                            </TabsContent>
                            <TabsContent value="api" className="space-y-3 pt-3">
                                <form
                                    className="flex flex-col gap-3"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        const form = event.currentTarget;
                                        const token = String(
                                            new FormData(form).get('token') ??
                                                '',
                                        ).trim();
                                        if (busy || !token) return;
                                        form.reset();
                                        run(
                                            ideAuth
                                                .addToken(
                                                    cli,
                                                    `Tài khoản ${profiles.length + 1}`,
                                                    token,
                                                )
                                                .then(() => setAddOpen(false)),
                                        );
                                    }}
                                >
                                    <label className="flex flex-col gap-2 text-sm">
                                        {t(`manage_accounts_page.${cli}_token`)}
                                        <Input
                                            type="password"
                                            name="token"
                                            autoComplete="off"
                                            required
                                            pattern="[!-~]+"
                                            spellCheck={false}
                                            maxLength={API_KEY_MAX_LENGTH}
                                            disabled={busy}
                                            className="rounded-[8px]"
                                        />
                                    </label>
                                    <Button
                                        type="submit"
                                        disabled={busy}
                                        className="rounded-[8px]"
                                    >
                                        {t('common.save')}
                                    </Button>
                                </form>
                                {apiKey !== undefined && (
                                    <details className="text-sm">
                                        <summary className="cursor-pointer text-muted-foreground">
                                            {t(
                                                'manage_accounts_page.legacy_key',
                                            )}
                                        </summary>
                                        {apiKey}
                                    </details>
                                )}
                            </TabsContent>
                        </Tabs>
                    )}
                    {error !== null && (
                        <p role="alert" className="text-xs text-destructive">
                            {error}
                        </p>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
