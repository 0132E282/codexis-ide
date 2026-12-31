import { MessageSquare, Plus, SquareTerminal } from 'lucide-react';
import {
    PANEL_CHOICES,
    shortcut,
} from '@/components/shell/titlebar/panel-choices';
import type { PanelChoice } from '@/components/shell/titlebar/panel-choices';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';

const NEW_TAB_PANELS = PANEL_CHOICES.filter((choice) => choice.id !== 'files');

export function NewTabMenu({
    hasProject,
    onNewTerminal,
    onNewChat,
    onOpenPanel,
}: {
    hasProject: boolean;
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
                    title={
                        hasProject
                            ? undefined
                            : t('titlebar_tabs.needs_project')
                    }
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
                {NEW_TAB_PANELS.map((choice) => (
                    <DropdownMenuItem
                        key={choice.id}
                        data-testid={`titlebar-panel-${choice.id}`}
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
