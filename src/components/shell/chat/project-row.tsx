import {
    Check,
    ChevronDown,
    CircleHelp,
    FilePen,
    GitBranch,
    Laptop,
    ListChecks,
    ShieldOff,
    Zap,
    type LucideIcon,
    Settings2,
    ShieldCheck,
    Users,
} from 'lucide-react';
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
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Field from '@/components/form/field';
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

export function ProjectRow({
    busy,
    projectName,
    otherProjects,
    extraRoots,
    onExtraRootsChange,
    onSelectProject,
    compact = false,
    display = 'both',
    cli,
    mode,
    onModeChange,
    agentTeam,
    onAgentTeamChange,
    worktree,
    onWorktreeChange,
}: {
    busy: boolean;
    projectName: string;
    otherProjects: { root: string; name: string }[];
    extraRoots: string[];
    onExtraRootsChange: (roots: string[]) => void;
    onSelectProject: (root: string) => void;
    compact?: boolean;
    display?: 'both' | 'projects' | 'settings';
    cli: AgentCli;
    mode: string;
    onModeChange: (mode: string) => void;
    agentTeam: boolean;
    onAgentTeamChange: (on: boolean) => void;
    worktree: boolean;
    onWorktreeChange: (on: boolean) => void;
}) {
    const modes = MODES[cli];
    const modeLabel = t(
        modes.find((option) => option.value === mode)?.label ?? mode,
    );
    const settingsLabel = t('project_row.settings');
    const settingsSummary =
        modes.length > 0 ? `${settingsLabel} · ${modeLabel}` : settingsLabel;
    const canUseAgentTeam = cli === 'claude' || cli === 'codex';
    const [projectSearch, setProjectSearch] = useState('');
    const projectNeedle = projectSearch.trim().toLowerCase();
    const extraRootSet = new Set(extraRoots);
    const { confirm, dialog } = useConfirm();
    const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);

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

    const pickModeByNumber = (event: KeyboardEvent<HTMLElement>) => {
        const picked = modes[Number(event.key) - 1];

        if (picked !== undefined) {
            event.preventDefault();
            setSettingsMenuOpen(false);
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
        <div
            className={
                display === 'settings'
                    ? 'flex min-w-0 items-center'
                    : `${compact ? '@container min-w-0 flex-1 flex-nowrap' : 'mt-1 flex-wrap'} flex items-center px-2 text-sm`
            }
        >
            {display !== 'settings' && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={t('project_row.switch_project')}
                            title={t('project_row.switch_project')}
                            className={`min-w-0 max-w-full gap-1.5 text-muted-foreground ${compact ? 'shrink' : ''}`}
                        >
                            <Laptop aria-hidden="true" />
                            <span className="truncate">
                                {projectName}
                                {extraRoots.length > 0
                                    ? ` +${extraRoots.length}`
                                    : ''}
                            </span>
                            <ChevronDown aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="start"
                        className="w-64"
                        onCloseAutoFocus={() => setProjectSearch('')}
                    >
                        <div className="p-1">
                            <Field
                                name="project-row-search"
                                autoComplete="off"
                                value={projectSearch}
                                onChange={(event) =>
                                    setProjectSearch(event.target.value)
                                }
                                onKeyDown={(event) => event.stopPropagation()}
                                aria-label={t('common.search_projects')}
                                placeholder={t('common.search_projects2')}
                            />
                        </div>
                        <DropdownMenuItem disabled>
                            {projectName}
                        </DropdownMenuItem>
                        {otherProjects.length === 0 && (
                            <DropdownMenuItem disabled>
                                {t('project_row.no_other_projects_yet')}
                            </DropdownMenuItem>
                        )}
                        {otherProjects
                            .filter((other) =>
                                other.name
                                    .toLowerCase()
                                    .includes(projectNeedle),
                            )
                            .map((other) => (
                                <DropdownMenuItem
                                    key={other.root}
                                    onSelect={() => onSelectProject(other.root)}
                                >
                                    {other.name}
                                </DropdownMenuItem>
                            ))}
                        {otherProjects.length > 0 && (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                        {t('project_row.ai_access')}
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent className="w-64">
                                        {otherProjects
                                            .filter((other) =>
                                                other.name
                                                    .toLowerCase()
                                                    .includes(projectNeedle),
                                            )
                                            .map((other) => (
                                                <DropdownMenuCheckboxItem
                                                    key={other.root}
                                                    checked={extraRootSet.has(
                                                        other.root,
                                                    )}
                                                    onSelect={(event) =>
                                                        event.preventDefault()
                                                    }
                                                    onCheckedChange={(on) => {
                                                        onExtraRootsChange(
                                                            on
                                                                ? [
                                                                      ...extraRoots,
                                                                      other.root,
                                                                  ]
                                                                : extraRoots.filter(
                                                                      (root) =>
                                                                          root !==
                                                                          other.root,
                                                                  ),
                                                        );

                                                        if (
                                                            on &&
                                                            cli === 'claude'
                                                        ) {
                                                            onModeChange(
                                                                'bypassPermissions',
                                                            );
                                                        }
                                                    }}
                                                >
                                                    {other.name}
                                                </DropdownMenuCheckboxItem>
                                            ))}
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {display !== 'projects' && (
                <DropdownMenu
                    open={settingsMenuOpen}
                    onOpenChange={setSettingsMenuOpen}
                >
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={settingsSummary}
                            title={settingsSummary}
                            className={`ml-1 gap-1.5 text-muted-foreground ${display === 'settings' ? 'max-w-32 min-w-0 gap-1 px-1 text-xs' : 'shrink-0'}`}
                        >
                            <Settings2 aria-hidden="true" />
                            <span
                                className={
                                    display === 'settings'
                                        ? 'max-w-24 truncate'
                                        : compact
                                          ? 'hidden @[22rem]:inline'
                                          : undefined
                                }
                            >
                                {display === 'settings'
                                    ? modeLabel
                                    : settingsSummary}
                            </span>
                            {(worktree || (canUseAgentTeam && agentTeam)) && (
                                <span
                                    aria-hidden="true"
                                    className="size-1.5 rounded-full bg-primary"
                                />
                            )}
                            <ChevronDown aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="start"
                        className="w-72"
                        onKeyDown={pickModeByNumber}
                    >
                        <DropdownMenuCheckboxItem
                            checked={worktree}
                            onSelect={(event) => event.preventDefault()}
                            onCheckedChange={onWorktreeChange}
                            title={t('project_row.worktree_hint')}
                        >
                            <GitBranch aria-hidden="true" />
                            {t('project_row.worktree')}
                        </DropdownMenuCheckboxItem>
                        {canUseAgentTeam && (
                            <DropdownMenuCheckboxItem
                                checked={agentTeam}
                                onSelect={(event) => event.preventDefault()}
                                onCheckedChange={onAgentTeamChange}
                                title={t(
                                    cli === 'codex'
                                        ? 'project_row.enable_codex_subagents'
                                        : 'project_row.enable_claude_agent_team',
                                )}
                            >
                                <Users aria-hidden="true" />
                                {t(
                                    cli === 'codex'
                                        ? 'project_row.codex_subagents'
                                        : 'project_row.claude_agent_team',
                                )}
                            </DropdownMenuCheckboxItem>
                        )}
                        {modes.length > 0 && (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuLabel>
                                    {t('project_row.choose_mode')}
                                </DropdownMenuLabel>
                                {modeItems}
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {dialog}
        </div>
    );
}
