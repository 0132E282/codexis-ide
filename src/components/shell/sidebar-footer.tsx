import { EllipsisVertical, Github, Settings } from 'lucide-react';
import { useState } from 'react';
import { AssistantAvatar } from '@/components/ai-chat/assistant-avatar';
import type { SettingsTab } from '@/components/shell/settings-dialog';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AuthStatus } from '@/lib/ide-auth';
import { t } from '@/lib/i18n';

/** The GitHub avatar of the signed-in account; the GitHub mark while the account is unknown or the picture cannot be loaded. */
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

/** Account actions, app settings and usage, available from the account footer and file tree header. */
export function AccountMenu({
    github,
    onOpenSettings,
    showAvatar = false,
    side = 'top',
}: {
    github: AuthStatus | undefined;
    onOpenSettings: (tab: SettingsTab) => void;
    showAvatar?: boolean;
    /** Where the menu opens; the file tree header opens it downwards. */
    side?: 'top' | 'bottom';
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('app.account_menu')}
                    title={t('app.account_menu')}
                    className="rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                >
                    {showAvatar ? (
                        github?.loggedIn ? (
                            <GithubAvatar account={github.account ?? null} />
                        ) : (
                            <AssistantAvatar />
                        )
                    ) : (
                        <EllipsisVertical aria-hidden="true" />
                    )}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side={side}>
                {github?.loggedIn && (
                    <DropdownMenuItem disabled>
                        <Github aria-hidden="true" />
                        {t('sidebar.github_signed_in', {
                            account: github.account ?? t('accounts.signed_in'),
                        })}
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => onOpenSettings('advanced')}>
                    <Settings aria-hidden="true" />
                    {t('sidebar.app_settings')}
                </DropdownMenuItem>
                {/* The sign-in itself is the "Kết nối" tab: GitHub's own `gh` login, which shows the one-time code there. Always available, so a signed-in user can switch account. */}
                <DropdownMenuItem onSelect={() => onOpenSettings('connect')}>
                    <Github aria-hidden="true" />
                    {t(
                        github?.loggedIn
                            ? 'sidebar.switch_account'
                            : 'sidebar.sign_in_with_github',
                    )}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onOpenSettings('character')}>
                    <Settings aria-hidden="true" />
                    {t('common.chat_settings')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
