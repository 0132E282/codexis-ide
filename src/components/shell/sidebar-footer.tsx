import { EllipsisVertical, Github, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AssistantAvatar } from '@/components/ai-chat/assistant-avatar';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorText } from '@/lib/ide';
import { ideAuth, type AuthStatus, type GithubAccount } from '@/lib/ide-auth';
import { t } from '@/lib/i18n';

function GithubAvatar({ account }: { account: string | null }) {
    const [failed, setFailed] = useState(false);

    if (account === null || failed) {
        return (
            <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
            >
                <Github className="size-4" />
            </span>
        );
    }

    return (
        <img
            src={`https://github.com/${encodeURIComponent(account)}.png?size=64`}
            alt=""
            aria-hidden="true"
            onError={() => setFailed(true)}
            className="size-7 shrink-0 rounded-full object-cover"
        />
    );
}

export function AccountMenu({
    github,
    onGithubChanged,
    showAvatar = false,
    side = 'right',
}: {
    github: AuthStatus | undefined;
    onGithubChanged: () => void;
    showAvatar?: boolean;
    side?: 'top' | 'bottom' | 'right';
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    const [accountList, setAccountList] = useState<
        GithubAccount[] | 'loading' | 'failed'
    >('loading');
    const [pendingLogin, setPendingLogin] = useState<{
        code: string;
        previousLogin?: string;
    } | null>(null);
    const accounts = Array.isArray(accountList)
        ? accountList
        : github?.loggedIn && github.account
          ? [{ login: github.account, active: true }]
          : [];
    const activeLogin = accounts.find((account) => account.active)?.login;
    const shouldLoad = isOpen && accountList === 'loading';

    useEffect(() => {
        if (!shouldLoad && !pendingLogin) {
            return;
        }

        let cancelled = false;
        let timer: number;
        const readAccounts = async () => {
            try {
                const next = await ideAuth.githubAccounts();

                if (cancelled) {
                    return;
                }

                const current = next.find((account) => account.active)?.login;
                if (
                    pendingLogin &&
                    (!current || current === pendingLogin.previousLogin)
                ) {
                    timer = window.setTimeout(readAccounts, 3000);
                    return;
                }

                setAccountList(next);
                if (pendingLogin) {
                    setPendingLogin(null);
                    onGithubChanged();
                }
            } catch (caught) {
                if (!cancelled) {
                    setAccountList('failed');
                    if (pendingLogin) {
                        toast.error(errorText(caught));
                    }
                }
            }
        };

        void readAccounts();
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [shouldLoad, pendingLogin, onGithubChanged]);

    const selectAccount = async (login?: string) => {
        if (login && login === activeLogin) {
            return;
        }

        setIsBusy(true);
        try {
            if (login) {
                await ideAuth.switchGithubAccount(login);
                onGithubChanged();
            } else {
                const code = await ideAuth.login('github');
                if (code) {
                    setPendingLogin({ code, previousLogin: activeLogin });
                } else {
                    onGithubChanged();
                }
            }
        } catch (caught) {
            toast.error(errorText(caught));
        } finally {
            setIsBusy(false);
        }
    };

    return (
        <>
            <DropdownMenu
                open={isOpen}
                onOpenChange={(open) => {
                    if (open) {
                        setAccountList('loading');
                    }
                    setIsOpen(open);
                }}
            >
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        disabled={isBusy}
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('app.account_menu')}
                        title={t('app.account_menu')}
                        className="rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                    >
                        {showAvatar ? (
                            github?.loggedIn ? (
                                <GithubAvatar
                                    key={github.account}
                                    account={github.account ?? null}
                                />
                            ) : (
                                <AssistantAvatar />
                            )
                        ) : (
                            <EllipsisVertical aria-hidden="true" />
                        )}
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align="end"
                    side={side}
                    sideOffset={8}
                    collisionPadding={8}
                    className="w-72 max-w-[calc(100vw-4rem)] rounded-xl p-1.5 shadow-lg"
                >
                    {accounts.length > 0 && (
                        <>
                            <DropdownMenuRadioGroup
                                className="space-y-1"
                                value={activeLogin ?? ''}
                                onValueChange={selectAccount}
                            >
                                {accounts.map(({ login }) => (
                                    <DropdownMenuRadioItem
                                        key={login}
                                        value={login}
                                        title={login}
                                        className="gap-3 rounded-lg py-2 pr-9 pl-2 font-medium data-[state=checked]:bg-primary/10 [&>span:first-child]:right-3 [&>span:first-child]:left-auto [&>span:first-child]:text-primary"
                                    >
                                        <GithubAvatar account={login} />
                                        <span className="truncate">
                                            {login}
                                        </span>
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                            <DropdownMenuSeparator />
                        </>
                    )}
                    {accountList === 'loading' ? (
                        <DropdownMenuItem disabled>
                            {t('common.loading')}
                        </DropdownMenuItem>
                    ) : accountList === 'failed' ? (
                        <>
                            <p
                                role="alert"
                                className="px-3 py-2 text-xs text-muted-foreground"
                            >
                                {t('errors.auth.status_failed')}
                            </p>
                            <DropdownMenuItem
                                onSelect={(event) => {
                                    event.preventDefault();
                                    setAccountList('loading');
                                }}
                            >
                                <RefreshCw aria-hidden="true" />
                                {t('inline_ask.retry')}
                            </DropdownMenuItem>
                        </>
                    ) : (
                        <DropdownMenuItem
                            className="gap-3 rounded-lg px-3 py-2 font-medium"
                            onSelect={() => void selectAccount()}
                        >
                            <Plus aria-hidden="true" />
                            <span className="truncate">
                                {accounts.length > 0
                                    ? t('usage_limits.add_account')
                                    : t('sidebar.sign_in_with_github')}
                            </span>
                            <Github
                                aria-hidden="true"
                                className="ml-auto size-5"
                            />
                        </DropdownMenuItem>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {pendingLogin && (
                <Dialog
                    open
                    onOpenChange={() => {
                        setPendingLogin(null);
                        onGithubChanged();
                    }}
                >
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>
                                {t('sidebar.sign_in_with_github')}
                            </DialogTitle>
                            <DialogDescription>
                                {t('common.enter_the_code')}{' '}
                                <code className="select-all font-mono font-semibold">
                                    {pendingLogin.code}
                                </code>{' '}
                                {t('common.at_github_com_login')}
                            </DialogDescription>
                        </DialogHeader>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}
