import { MessageSquare, Plus, SquareTerminal } from 'lucide-react';
import {
    RIGHT_PANE_MENU_CHOICES,
    shortcut,
} from '@/components/shell/titlebar/panel-choices';
import type { PanelChoice } from '@/components/shell/titlebar/panel-choices';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';

export function NewTabMenu({
    hasProject,
    needsProject,
    onNewTerminal,
    onNewChat,
    onOpenPanel,
}: {
    hasProject: boolean;
    needsProject: string | undefined;
    onNewTerminal: () => void;
    onNewChat: () => void;
    onOpenPanel: (panel: PanelChoice) => void;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    data-testid="titlebar-new-tab"
                    aria-label={t('titlebar_tabs.new_tab')}
                    title={t('titlebar_tabs.new_tab')}
                    className="text-muted-foreground"
                >
                    <Plus aria-hidden="true" className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-56">
                <DropdownMenuItem
                    disabled={!hasProject}
                    title={needsProject}
                    onSelect={onNewTerminal}
                >
                    <SquareTerminal aria-hidden="true" />
                    {t('titlebar_tabs.terminal')}
                    <DropdownMenuShortcut>{shortcut('T')}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onNewChat}>
                    <MessageSquare aria-hidden="true" />
                    {t('titlebar_tabs.chat')}
                    <DropdownMenuShortcut>
                        {shortcut('J', true)}
                    </DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    {t('titlebar_tabs.open_in_right_pane')}
                </DropdownMenuLabel>
                {RIGHT_PANE_MENU_CHOICES.map((choice) => (
                    <DropdownMenuItem
                        key={choice.id}
                        data-testid={`titlebar-panel-${choice.id}`}
                        disabled={!hasProject && choice.id !== 'mobile'}
                        title={
                            choice.id === 'mobile' ? undefined : needsProject
                        }
                        onSelect={() => onOpenPanel(choice.id)}
                    >
                        <choice.icon aria-hidden="true" />
                        {choice.label()}
                        {choice.shortcut !== undefined && (
                            <DropdownMenuShortcut>
                                {choice.shortcut}
                            </DropdownMenuShortcut>
                        )}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
