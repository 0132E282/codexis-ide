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
import type { SplitDragSource } from '@/lib/split-drag';
import type { SplitChat } from '@/lib/split-layout';
import { tileLabelKey } from '@/lib/split-layout';
import { cn } from '@/lib/utils';
import type { GitMark, WorkbenchTab } from '@/lib/workbench-tabs';
import {
    ChevronDown,
    MessageSquare,
    Plus,
    SquareTerminal,
    X,
} from 'lucide-react';
import {
    GIT_STYLES,
    GROUP_KEY,
    PANEL_CHOICES,
    shortcut,
    TAB_ICON_BUTTON,
    TAB_TRANSITION,
    TabIcon,
    type PanelChoice,
    type TabGroup,
} from './titlebar-tab-labels';
import { useTitlebarTabsModel } from './use-titlebar-tabs-model';

export function TitlebarTabs({
    root,
    projectNameOf,
    tabs,
    group,
    activeKey,
    gitMarks,
    onActivate,
    onClose,
    onPin,
    onMove,
    onNewTerminal,
    onNewChat,
    onOpenPanel,
    onOpenGroup,
    onCloseGroup,
    onDropOnGroup,
    onDropOnTab,
    onUngroup,
}: {
    root: string | null;
    projectNameOf: (root: string) => string;
    tabs: WorkbenchTab[];
    group: TabGroup | null;
    activeKey: string | null;
    gitMarks: Record<string, GitMark>;
    onActivate: (tab: WorkbenchTab) => void;
    onClose: (tab: WorkbenchTab) => void;
    onPin: (tab: WorkbenchTab) => void;
    onMove: (key: string, before: string | null) => void;
    onNewTerminal: () => void;
    onNewChat: () => void;
    onOpenPanel: (panel: PanelChoice) => void;
    onOpenGroup: () => void;
    onCloseGroup: () => void;
    onDropOnGroup: (source: SplitDragSource) => void;
    onDropOnTab: (source: SplitDragSource, target: SplitChat) => void;
    onUngroup: (tab: WorkbenchTab) => void;
}) {
    const {
        scroller,
        focusKey,
        setFocusKey,
        edges,
        hiddenKeys,
        dropBefore,
        groupOntoKey,
        memberTabs,
        allTabs,
        labels,
        hasProject,
        allTabKeySet,
        selection,
        groupRef,
        isOverGroup,
        onTabPointerDown,
        onTabKeyDown,
        groupNames,
        groupLabel,
        groupTooltip,
        isMemberListOpen,
        setMemberListOpen,
    } = useTitlebarTabsModel({
        root,
        projectNameOf,
        tabs,
        group,
        activeKey,
        gitMarks,
        onActivate,
        onClose,
        onPin,
        onMove,
        onNewTerminal,
        onNewChat,
        onOpenPanel,
        onOpenGroup,
        onCloseGroup,
        onDropOnGroup,
        onDropOnTab,
        onUngroup,
    });

    const renderTab = (tab: WorkbenchTab) => {
        const label = labels.get(tab.key);
        const isActive =
            tab.key === activeKey && tab.root === root && !group?.isShown;
        const isSelected = selection.has(tab.key);
        const mark = tab.kind === 'file' ? gitMarks[tab.path] : undefined;
        const name = label?.name ?? '';

        return (
            <div
                key={`${tab.root}\n${tab.key}`}
                role="tab"
                data-tab-key={tab.key}
                data-kind={tab.kind}
                data-testid="titlebar-tab"
                aria-selected={isActive}
                aria-label={name}
                tabIndex={tab.key === tabStop ? 0 : -1}
                title={label?.tooltip}
                onPointerDown={(event) => onTabPointerDown(event, tab)}
                onClick={(event) => {
                    if (!(event.metaKey || event.ctrlKey)) {
                        onActivate(tab);
                    }
                }}
                onDoubleClick={() => onPin(tab)}
                onKeyDown={(event) =>
                    onTabKeyDown(
                        event,
                        () => onActivate(tab),
                        () => onClose(tab),
                    )
                }
                onFocus={() => setFocusKey(tab.key)}
                className={cn(
                    'group/tab relative flex h-full max-w-56 min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-sidebar-border pr-1 pl-3 text-xs select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    TAB_TRANSITION,
                    isActive
                        ? 'bg-background text-foreground before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary'
                        : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
                    isSelected &&
                        'bg-accent/70 text-foreground ring-1 ring-primary/40 ring-inset',
                    dropBefore?.key === tab.key &&
                        'after:absolute after:inset-y-1 after:left-0 after:w-0.5 after:bg-primary',
                    groupOntoKey === tab.key &&
                        'ring-2 ring-primary/60 ring-inset',
                )}
            >
                <TabIcon tab={tab} />
                <span
                    className={cn(
                        'min-w-0 truncate',
                        tab.kind === 'file' && tab.isPreview && 'italic',
                        mark !== undefined && GIT_STYLES[mark].name,
                    )}
                >
                    {name}
                </span>
                {label !== undefined && label.suffix !== '' && (
                    <span className="shrink-0 truncate text-muted-foreground/80">
                        {label.suffix}
                    </span>
                )}
                {mark !== undefined && (
                    <span
                        data-testid="titlebar-tab-git"
                        title={t(GIT_STYLES[mark].tooltip)}
                        className={cn(
                            'shrink-0 text-[11px] font-medium',
                            GIT_STYLES[mark].name,
                            'no-underline',
                        )}
                    >
                        {mark}
                    </span>
                )}
                {tab.kind === 'file' && tab.isAgentModified && (
                    <span
                        data-testid="titlebar-tab-modified"
                        role="img"
                        aria-label={t('titlebar_tabs.agent_modified')}
                        title={t('titlebar_tabs.agent_modified')}
                        className="size-1.5 shrink-0 rounded-full bg-primary"
                    />
                )}
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t('titlebar_tabs.close', {
                        title: name,
                    })}
                    title={t('titlebar_tabs.close', {
                        title: name,
                    })}
                    onClick={(event) => {
                        event.stopPropagation();
                        onClose(tab);
                    }}
                    className={cn(
                        TAB_ICON_BUTTON,
                        !isActive && 'opacity-60 group-hover/tab:opacity-100',
                    )}
                >
                    <X aria-hidden="true" className="size-3" />
                </button>
            </div>
        );
    };

    const tabStop =
        (focusKey === GROUP_KEY && group !== null ? GROUP_KEY : undefined) ??
        (focusKey !== null && allTabKeySet.has(focusKey)
            ? focusKey
            : undefined) ??
        (group?.isShown ? GROUP_KEY : undefined) ??
        (activeKey !== null && allTabKeySet.has(activeKey)
            ? activeKey
            : undefined) ??
        (group !== null ? GROUP_KEY : tabs[0]?.key);
    const hiddenKeySet = new Set(hiddenKeys);
    const needsProject = hasProject
        ? undefined
        : t('titlebar_tabs.needs_project');

    return (
        <div
            data-testid="titlebar-tabs"
            className="flex h-full min-w-0 shrink items-stretch"
        >
            <div
                className={cn(
                    'relative flex min-w-0 shrink',
                    edges.start &&
                        edges.end &&
                        '[mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-24px),transparent)]',
                    edges.start &&
                        !edges.end &&
                        '[mask-image:linear-gradient(to_right,transparent,black_24px)]',
                    !edges.start &&
                        edges.end &&
                        '[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)]',
                )}
            >
                <div
                    ref={scroller}
                    role="tablist"
                    aria-label={t('titlebar_tabs.label')}
                    aria-orientation="horizontal"
                    aria-multiselectable={selection.size > 1 || undefined}
                    data-testid="titlebar-tablist"
                    className="flex h-full min-w-0 items-stretch overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                    {group !== null && (
                        <div
                            ref={groupRef}
                            role="tab"
                            data-tab-key={GROUP_KEY}
                            data-testid="titlebar-group-tab"
                            data-count={group.members.length}
                            aria-selected={group.isShown}
                            aria-label={`${t('titlebar_tabs.group_title', { count: memberTabs.length })}: ${groupLabel}`}
                            aria-haspopup="menu"
                            tabIndex={tabStop === GROUP_KEY ? 0 : -1}
                            title={groupTooltip}
                            onClick={onOpenGroup}
                            onKeyDown={(event) => {
                                if (
                                    event.key === 'ArrowDown' ||
                                    (event.key === 'Enter' && group.isShown)
                                ) {
                                    event.preventDefault();
                                    setMemberListOpen(true);

                                    return;
                                }

                                onTabKeyDown(event, onOpenGroup, onCloseGroup);
                            }}
                            onFocus={() => setFocusKey(GROUP_KEY)}
                            className={cn(
                                'group/tab relative flex h-full max-w-[220px] min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-sidebar-border pr-1 pl-3 text-xs select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                                TAB_TRANSITION,
                                group.isShown
                                    ? 'bg-background text-foreground before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary'
                                    : 'bg-primary/5 text-muted-foreground hover:bg-accent/40 hover:text-foreground',
                                isOverGroup &&
                                    'ring-2 ring-primary/60 ring-inset',
                            )}
                        >
                            <span className="flex shrink-0 -space-x-1">
                                {memberTabs.slice(0, 4).map((tab) => (
                                    <span
                                        key={`${tab.root}\n${tab.key}`}
                                        className="flex size-4 items-center justify-center rounded-full bg-sidebar ring-1 ring-sidebar-border"
                                    >
                                        <TabIcon tab={tab} />
                                    </span>
                                ))}
                            </span>
                            <span className="min-w-0 truncate">
                                {groupLabel}
                            </span>
                            <DropdownMenu
                                open={isMemberListOpen}
                                onOpenChange={setMemberListOpen}
                            >
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        data-testid="titlebar-group-members"
                                        aria-label={t(
                                            'titlebar_tabs.group_members',
                                        )}
                                        title={t('titlebar_tabs.group_members')}
                                        onClick={(event) =>
                                            event.stopPropagation()
                                        }
                                        className={TAB_ICON_BUTTON}
                                    >
                                        <ChevronDown
                                            aria-hidden="true"
                                            className="size-3"
                                        />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="start"
                                    className="min-w-64"
                                >
                                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                                        {t('titlebar_tabs.group_title', {
                                            count: memberTabs.length,
                                        })}
                                    </DropdownMenuLabel>
                                    {group.members.map((member, index) => (
                                        <DropdownMenuItem
                                            key={`${member.tab.root}\n${member.tab.key}`}
                                            data-testid="titlebar-group-member"
                                            onSelect={() =>
                                                onActivate(member.tab)
                                            }
                                        >
                                            <TabIcon tab={member.tab} />
                                            <span className="min-w-0 flex-1 truncate">
                                                {groupNames[index]}
                                            </span>
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {t(tileLabelKey(member.tile))}
                                            </span>
                                            <button
                                                type="button"
                                                aria-label={t(
                                                    'titlebar_tabs.ungroup',
                                                    {
                                                        title: groupNames[
                                                            index
                                                        ],
                                                    },
                                                )}
                                                title={t(
                                                    'titlebar_tabs.ungroup',
                                                    {
                                                        title: groupNames[
                                                            index
                                                        ],
                                                    },
                                                )}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setMemberListOpen(false);
                                                    onUngroup(member.tab);
                                                }}
                                                className={TAB_ICON_BUTTON}
                                            >
                                                <X
                                                    aria-hidden="true"
                                                    className="size-3"
                                                />
                                            </button>
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <button
                                type="button"
                                tabIndex={-1}
                                aria-label={t('titlebar_tabs.close_group')}
                                title={t('titlebar_tabs.close_group')}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onCloseGroup();
                                }}
                                className={TAB_ICON_BUTTON}
                            >
                                <X aria-hidden="true" className="size-3" />
                            </button>
                        </div>
                    )}
                    {tabs.map(renderTab)}
                    {dropBefore !== null && dropBefore.key === null && (
                        <span
                            aria-hidden="true"
                            className="my-1 w-0.5 shrink-0 bg-primary"
                        />
                    )}
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5 px-1">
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
                            <DropdownMenuShortcut>
                                {shortcut('T')}
                            </DropdownMenuShortcut>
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
                        {PANEL_CHOICES.map((choice) => (
                            <DropdownMenuItem
                                key={choice.id}
                                data-testid={`titlebar-panel-${choice.id}`}
                                disabled={!hasProject && choice.id !== 'mobile'}
                                title={
                                    choice.id === 'mobile'
                                        ? undefined
                                        : needsProject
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
                {hiddenKeys.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-testid="titlebar-hidden-tabs"
                                aria-label={t('titlebar_tabs.hidden_tabs')}
                                title={t('titlebar_tabs.hidden_tabs')}
                                className="text-muted-foreground"
                            >
                                <ChevronDown
                                    aria-hidden="true"
                                    className="size-4"
                                />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="max-h-80 min-w-56 overflow-y-auto"
                        >
                            {allTabs
                                .filter((tab) => hiddenKeySet.has(tab.key))
                                .map((tab) => (
                                    <DropdownMenuItem
                                        key={tab.key}
                                        onSelect={() => onActivate(tab)}
                                    >
                                        <TabIcon tab={tab} />
                                        <span className="truncate">
                                            {labels.get(tab.key)?.name}
                                        </span>
                                    </DropdownMenuItem>
                                ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
        </div>
    );
}

export {
    panelChoiceOf,
    shortProjectName,
    splitChatOfTab,
} from './titlebar-tab-labels';
export type { PanelChoice, TabGroup } from './titlebar-tab-labels';
