import {
    Check,
    CircleHelp,
    EllipsisVertical,
    FilePen,
    GitBranch,
    ListChecks,
    Settings2,
    ShieldCheck,
    ShieldOff,
    Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { MODES } from '@/components/shell/chat/cli-options';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useConfirm } from '@/hooks/use-confirm';
import type { AgentCli } from '@/lib/ide';
import { t } from '@/lib/i18n';

const MODE_ICONS: Record<string, LucideIcon> = {
    auto: Zap,
    manual: CircleHelp,
    acceptEdits: FilePen,
    'accept-edits': FilePen,
    plan: ListChecks,
    bypassPermissions: ShieldOff,
    default: Settings2,
    'read-only': ShieldCheck,
    'workspace-write': FilePen,
    'approve-for-me': Zap,
};

export function PermissionModeControl({
    busy,
    cli,
    mode,
    onModeChange,
    worktree,
    onWorktreeChange,
    agentTeam = false,
    onAgentTeamChange,
}: {
    busy: boolean;
    cli: AgentCli;
    mode: string;
    onModeChange: (mode: string) => void;
    worktree: boolean;
    onWorktreeChange: (on: boolean) => void;
    agentTeam?: boolean;
    onAgentTeamChange?: (enabled: boolean) => void;
}) {
    const modes = MODES[cli];
    const modeLabel = t(
        modes.find((option) => option.value === mode)?.label ?? mode,
    );
    const { confirm, dialog } = useConfirm();
    const [modeMenuOpen, setModeMenuOpen] = useState(false);

    const chooseMode = async (next: string) => {
        if (next === mode) {
            return;
        }

        if (
            modes.find((option) => option.value === next)?.dangerous === true &&
            !(await confirm({
                title: t('project_row.bypass_title'),
                description: t('project_row.bypass_description'),
                action: t('project_row.bypass_action'),
            }))
        ) {
            return;
        }

        onModeChange(next);
    };

    const pickModeByNumber = (
        event: KeyboardEvent<HTMLElement>,
        closeMenu: () => void,
    ) => {
        const picked = modes[Number(event.key) - 1];

        if (picked !== undefined) {
            event.preventDefault();
            closeMenu();
            void chooseMode(picked.value);
        }
    };

    const modeItems = modes.map((option, index) => {
        const Icon = MODE_ICONS[option.value];

        return (
            <DropdownMenuItem
                key={option.value}
                role="menuitemradio"
                aria-checked={option.value === mode}
                onSelect={() => void chooseMode(option.value)}
            >
                {Icon === undefined ? null : <Icon aria-hidden="true" />}
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                        {t(option.label)}
                        {option.recommended && (
                            <span className="rounded-full border px-1.5 text-xs text-muted-foreground">
                                {t('cli_options.recommended')}
                            </span>
                        )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                        {t(option.hint)}
                    </span>
                </span>
                {option.value === mode && <Check aria-hidden="true" />}
                <DropdownMenuShortcut>{index + 1}</DropdownMenuShortcut>
            </DropdownMenuItem>
        );
    });

    return (
        <>
            <DropdownMenu open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={t('composer_options.menu')}
                        title={modeLabel}
                        className="text-muted-foreground"
                    >
                        <EllipsisVertical aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align="start"
                    side="top"
                    className="w-72"
                    onKeyDown={(event) =>
                        pickModeByNumber(event, () => setModeMenuOpen(false))
                    }
                >
                    <DropdownMenuCheckboxItem
                        checked={worktree}
                        disabled={busy}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(on) => onWorktreeChange(on === true)}
                        title={t('project_row.worktree_hint')}
                    >
                        <GitBranch aria-hidden="true" />
                        {t('project_row.worktree')}
                    </DropdownMenuCheckboxItem>
                    {modes.length > 0 && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel>
                                {t('project_row.choose_mode')}
                            </DropdownMenuLabel>
                            {modeItems}
                        </>
                    )}
                    {cli === 'claude' && onAgentTeamChange !== undefined && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuCheckboxItem
                                checked={agentTeam}
                                disabled={busy}
                                title={t(
                                    'project_row.enable_agent_team_experimental',
                                )}
                                onSelect={(event) => event.preventDefault()}
                                onCheckedChange={(enabled) =>
                                    onAgentTeamChange(enabled === true)
                                }
                            >
                                {t('composer_options.agent_team')}
                            </DropdownMenuCheckboxItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            {dialog}
        </>
    );
}
