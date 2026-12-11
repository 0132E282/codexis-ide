import InputField from '@/components/form/field/input-field';
import { LoginCodeDialog } from '@/components/shell/login-code-dialog';
import { RowActionsMenu } from '@/components/tables/row-actions-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { t } from '@/lib/i18n';
import { ideAuth } from '@/lib/ide-auth';
import { ideProfiles, type ProfileCli } from '@/lib/ide-profiles';
import { ArrowLeft, MoreHorizontal, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import {
    ClaudeLimits,
    DEFAULT_PROFILE,
    PROVIDER,
    describeUsage,
    hasUsage,
} from './account-usage';
import { useManageAccounts } from './use-manage-accounts';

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
    const {
        profiles,
        statuses,
        usages,
        limits,
        detailId,
        setDetailId,
        addOpen,
        setAddOpen,
        code,
        codeLogin,
        busy,
        error,
        detail,
        rename,
        run,
        login,
        submitCode,
        cancelCode,
        add,
    } = useManageAccounts({ cli, title, onBack, onChanged, apiKey });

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
                                                    !status.loggedIn && (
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {t('manage_accounts_page.add_new_name_account', {
                                name: title,
                            })}
                        </DialogTitle>
                        <DialogDescription>
                            {t('manage_accounts_page.choose_how_to_connect')}
                        </DialogDescription>
                    </DialogHeader>
                    <Tabs defaultValue="login">
                        <TabsList>
                            <TabsTrigger value="login">
                                {t('common.sign_in')}
                            </TabsTrigger>
                            {apiKey !== undefined && (
                                <TabsTrigger value="api">
                                    {t('manage_accounts_page.enter_api_key')}
                                </TabsTrigger>
                            )}
                        </TabsList>
                        <TabsContent
                            value="login"
                            className="flex flex-col gap-3 pt-3"
                        >
                            <p className="text-muted-foreground">
                                {t('manage_accounts_page.open_the_name_sign', {
                                    name: PROVIDER[cli],
                                })}
                            </p>
                            <Button
                                type="button"
                                className="self-start"
                                disabled={busy}
                                onClick={add}
                            >
                                {t('manage_accounts_page.sign_in_with_name', {
                                    name: PROVIDER[cli],
                                })}
                            </Button>
                        </TabsContent>
                        {apiKey !== undefined && (
                            <TabsContent value="api" className="pt-3">
                                {apiKey}
                            </TabsContent>
                        )}
                    </Tabs>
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
