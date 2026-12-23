import {
    ChevronDown,
    Files,
    GitCompareArrows,
    History,
    LayoutGrid,
    ListChecks,
    MessageSquare,
    MessagesSquare,
    Plus,
    Database,
    GitPullRequest,
    Smartphone,
    SquareTerminal,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
} from 'react';
import { FileIcon } from '@/components/ai-chat/file-icon';
import { CLI_ICONS, MODELS } from '@/components/shell/chat/cli-options';
import { Button } from '@/components/ui/button';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ide, type AgentCli, type GridTile } from '@/lib/ide';
import { ideSettings } from '@/lib/ide-settings';
import { t } from '@/lib/i18n';
import {
    beginSplitDrag,
    getSplitDrag,
    subscribeSplitDrag,
} from '@/lib/split-drag';
import type { SplitDragSource } from '@/lib/split-drag';
import { tileLabelKey } from '@/lib/split-layout';
import type { SplitChat } from '@/lib/split-layout';
import { cn } from '@/lib/utils';
import {
    chatTabKey,
    getChatSelection,
    getProjectTabs,
    listTabs,
    paneIdOfTab,
} from '@/lib/workbench-tabs';
import type { GitMark, WorkbenchTab } from '@/lib/workbench-tabs';

const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
const shortcut = (key: string, shift = false) =>
    IS_MAC
        ? `⌘${shift ? '⇧' : ''}${key}`
        : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

export type PanelChoice =
    | 'changes'
    | 'files'
    | 'plans'
    | 'background'
    | 'history'
    | 'pull_requests'
    | 'data'
    | 'side_chat'
    | 'mobile';

const PANEL_CHOICES: {
    id: PanelChoice;
    icon: LucideIcon;
    label: () => string;
    shortcut?: string;
}[] = [
    {
        id: 'changes',
        icon: GitCompareArrows,
        label: () => t('titlebar_tabs.changes'),
    },
    { id: 'files', icon: Files, label: () => t('common.files') },
    { id: 'plans', icon: LayoutGrid, label: () => t('plans.title') },
    {
        id: 'background',
        icon: ListChecks,
        label: () => t('background_tasks.title'),
    },
    { id: 'history', icon: History, label: () => t('history.title') },
    {
        id: 'pull_requests',
        icon: GitPullRequest,
        label: () => t('github_pr.title'),
    },
    { id: 'data', icon: Database, label: () => t('data_pane.title') },
    {
        id: 'side_chat',
        icon: MessagesSquare,
        label: () => t('side_chat.title'),
        shortcut: shortcut(';'),
    },
    {
        id: 'mobile',
        icon: Smartphone,
        label: () => t('common.connect_phone'),
    },
];

export const panelChoiceOf = (id: PanelChoice) =>
    PANEL_CHOICES.find((choice) => choice.id === id) ?? PANEL_CHOICES[0];

const CLI_NAMES: Record<AgentCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
    ollama: 'Ollama',
    antigravity: 'Antigravity',
    openclaw: 'OpenClaw',
};

export function shortProjectName(name: string) {
    return name.length > 16 ? name.replace(/^[^-_\s]+[-_\s]/, '') : name;
}

const modelLabelOf = (cli: AgentCli, model: string | null) =>
    model === null
        ? CLI_NAMES[cli]
        : (MODELS[cli].find((option) => option.value === model)?.label ??
          model);

const fileName = (path: string) => path.split('/').pop() ?? path;
const parentFolder = (path: string) => path.split('/').slice(-2, -1)[0] ?? '';

function labelTabs(
    tabs: WorkbenchTab[],
    projectNameOf: (root: string) => string,
) {
    const labels = new Map<
        string,
        { name: string; suffix: string; tooltip: string }
    >();

    for (const tab of tabs) {
        if (tab.kind === 'chat') {
            const projectName = projectNameOf(tab.root);
            const project = shortProjectName(projectName);
            const title = tab.title || t('titlebar_tabs.new_chat_title');
            const model =
                tab.cli === null ? title : modelLabelOf(tab.cli, tab.model);

            labels.set(tab.key, {
                name: `${project} – ${model}`,
                suffix: '',
                tooltip: t('titlebar_tabs.chat_tooltip', {
                    project: projectName,
                    title,
                    model:
                        tab.model ??
                        (tab.cli === null
                            ? t('titlebar_tabs.default_model')
                            : `${CLI_NAMES[tab.cli]} (${t('titlebar_tabs.default_model')})`),
                }),
            });
        } else if (tab.kind === 'terminal') {
            labels.set(tab.key, {
                name: t('titlebar_tabs.terminal_title', {
                    number: tab.number,
                }),
                suffix: '',
                tooltip: t('titlebar_tabs.terminal_tooltip', {
                    number: tab.number,
                    path: tab.root,
                }),
            });
        } else {
            labels.set(tab.key, {
                name: fileName(tab.path),
                suffix: '',
                tooltip: tab.path,
            });
        }
    }

    const seen = new Map<string, WorkbenchTab[]>();

    for (const tab of tabs) {
        const name = labels.get(tab.key)?.name ?? '';

        const same = seen.get(name);

        if (same === undefined) {
            seen.set(name, [tab]);
        } else {
            same.push(tab);
        }
    }

    for (const same of seen.values()) {
        if (same.length < 2) {
            continue;
        }

        same.forEach((tab, index) => {
            const label = labels.get(tab.key);

            if (label === undefined) {
                return;
            }

            if (tab.kind === 'file') {
                label.suffix = parentFolder(tab.path);
            } else if (tab.kind === 'chat' && index > 0) {
                label.name = `${label.name} ${index + 1}`;
            }
        });
    }

    return labels;
}

const GIT_STYLES: Record<GitMark, { name: string; tooltip: string }> = {
    M: {
        name: 'text-amber-600 dark:text-amber-400',
        tooltip: 'titlebar_tabs.git_modified',
    },
    D: {
        name: 'text-red-600 line-through dark:text-red-400',
        tooltip: 'titlebar_tabs.git_deleted',
    },
    A: {
        name: 'text-green-600 dark:text-green-400',
        tooltip: 'titlebar_tabs.git_added',
    },
    U: {
        name: 'text-green-600 dark:text-green-400',
        tooltip: 'titlebar_tabs.git_untracked',
    },
};

export function splitChatOfTab(
    tab: WorkbenchTab,
    title: string,
): SplitChat | null {
    if (tab.kind === 'chat') {
        return {
            workspace: tab.root,
            conversation: tab.conversation ?? 0,
            title,
        };
    }

    return {
        workspace: tab.root,
        conversation: paneIdOfTab(tab.root, tab.key),
        title,
    };
}

function TabIcon({ tab }: { tab: WorkbenchTab }) {
    if (tab.kind === 'file') {
        return <FileIcon name={fileName(tab.path)} className="size-4" />;
    }

    if (tab.kind === 'terminal') {
        return (
            <SquareTerminal
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
            />
        );
    }

    const Icon = tab.cli === null ? MessageSquare : CLI_ICONS[tab.cli];

    return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
}

export type TabGroup = {
    index: number;
    members: { tab: WorkbenchTab; tile: GridTile }[];
    isShown: boolean;
};

const GROUP_KEY = 'group';
const TAB_TRANSITION =
    'transition-[color,background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none';
const TAB_ICON_BUTTON =
    'flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-[color,background-color,opacity] duration-150 hover:bg-accent hover:text-foreground motion-reduce:transition-none';

const isInside = (element: Element | null, x: number, y: number) => {
    const box = element?.getBoundingClientRect();

    return (
        box !== undefined &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom
    );
};

function GroupTab({
    group,
    labels,
    projectNameOf,
    groupKey,
    isTabStop,
    registerNode,
    onFocusKey,
    onTabKeyDown,
    onOpen,
    onClose,
    onActivate,
    onUngroup,
    onDrop,
    passive = false,
}: {
    group: TabGroup;
    labels: ReturnType<typeof labelTabs>;
    projectNameOf: (root: string) => string;
    groupKey: string;
    isTabStop: boolean;
    registerNode: (node: HTMLDivElement | null) => void;
    onFocusKey: (key: string) => void;
    onTabKeyDown: (
        event: ReactKeyboardEvent<HTMLDivElement>,
        open: () => void,
        close: () => void,
    ) => void;
    onOpen: () => void;
    onClose: () => void;
    onActivate: (tab: WorkbenchTab) => void;
    onUngroup: (tab: WorkbenchTab) => void;
    onDrop: (source: SplitDragSource) => void;
    passive?: boolean;
}) {
    const nodeRef = useRef<HTMLDivElement | null>(null);
    const [isOverGroup, setIsOverGroup] = useState(false);
    const [isMemberListOpen, setMemberListOpen] = useState(false);
    const latestDrop = useRef(onDrop);
    const memberTabs = group.members.map((member) => member.tab);

    useEffect(() => {
        latestDrop.current = onDrop;
    });

    useEffect(() => {
        if (passive) return;
        return subscribeSplitDrag(() => {
            const drag = getSplitDrag();
            const over =
                drag !== null &&
                drag.source.kind !== 'project' &&
                isInside(nodeRef.current, drag.x, drag.y);

            setIsOverGroup(over && !drag.isDropped);

            if (over && drag.isDropped) {
                latestDrop.current(drag.source);
            }
        });
    }, [passive]);

    const groupNames = memberTabs.map((tab) => labels.get(tab.key)?.name ?? '');
    const memberClis = new Set(
        memberTabs.map((tab) =>
            tab.kind === 'chat' ? `${tab.cli}:${tab.model}` : tab.kind,
        ),
    );
    const isOneAi =
        memberClis.size === 1 && memberTabs.every((tab) => tab.kind === 'chat');
    const shortNames = memberTabs.map((tab, index) =>
        isOneAi ? shortProjectName(projectNameOf(tab.root)) : groupNames[index],
    );
    const nameCounts = new Map<string, number>();

    shortNames.forEach((name) =>
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1),
    );

    const groupLabel = [...nameCounts]
        .map(([name, count]) => (count > 1 ? `${name} \u00d7${count}` : name))
        .join(' \u00b7 ');
    const groupTooltip = [
        t('titlebar_tabs.group_title', { count: groupNames.length }),
        ...group.members.map(
            (member, index) =>
                `${groupNames[index]} \u2014 ${t(tileLabelKey(member.tile))}`,
        ),
    ].join('\n');

    return (
        <div
            ref={(node) => {
                nodeRef.current = node;
                registerNode(node);
            }}
            role={passive ? undefined : 'tab'}
            data-tab-key={passive ? undefined : groupKey}
            data-testid={passive ? undefined : 'titlebar-group-tab'}
            data-count={group.members.length}
            aria-selected={group.isShown}
            aria-label={`${t('titlebar_tabs.group_title', { count: memberTabs.length })}: ${groupLabel}`}
            aria-haspopup="menu"
            tabIndex={isTabStop ? 0 : -1}
            title={groupTooltip}
            onClick={onOpen}
            onKeyDown={(event) => {
                if (
                    event.key === 'ArrowDown' ||
                    (event.key === 'Enter' && group.isShown)
                ) {
                    event.preventDefault();
                    setMemberListOpen(true);

                    return;
                }

                onTabKeyDown(event, onOpen, onClose);
            }}
            onFocus={() => onFocusKey(groupKey)}
            className={cn(
                'group/tab relative flex h-full max-w-[220px] min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-sidebar-border pr-1 pl-3 text-xs select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                TAB_TRANSITION,
                group.isShown
                    ? 'bg-background text-foreground before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary'
                    : 'bg-primary/5 text-muted-foreground hover:bg-accent/40 hover:text-foreground',
                isOverGroup && 'ring-2 ring-primary/60 ring-inset',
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
            <span className="min-w-0 truncate">{groupLabel}</span>
            <DropdownMenu
                open={isMemberListOpen}
                onOpenChange={setMemberListOpen}
            >
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        tabIndex={-1}
                        data-testid="titlebar-group-members"
                        aria-label={t('titlebar_tabs.group_members')}
                        title={t('titlebar_tabs.group_members')}
                        onClick={(event) => event.stopPropagation()}
                        className={TAB_ICON_BUTTON}
                    >
                        <ChevronDown aria-hidden="true" className="size-3" />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-64">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                        {t('titlebar_tabs.group_title', {
                            count: memberTabs.length,
                        })}
                    </DropdownMenuLabel>
                    {group.members.map((member, index) => (
                        <DropdownMenuItem
                            key={`${member.tab.root}\n${member.tab.key}`}
                            data-testid="titlebar-group-member"
                            onSelect={() => onActivate(member.tab)}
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
                                aria-label={t('titlebar_tabs.ungroup', {
                                    title: groupNames[index],
                                })}
                                title={t('titlebar_tabs.ungroup', {
                                    title: groupNames[index],
                                })}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setMemberListOpen(false);
                                    onUngroup(member.tab);
                                }}
                                className={TAB_ICON_BUTTON}
                            >
                                <X aria-hidden="true" className="size-3" />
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
                    onClose();
                }}
                className={TAB_ICON_BUTTON}
            >
                <X aria-hidden="true" className="size-3" />
            </button>
        </div>
    );
}

export function TitlebarTabs({
    root,
    projectNameOf,
    tabs,
    groups,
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
    onDropOnStrip,
    onDropOnTab,
    onUngroup,
}: {
    root: string | null;
    projectNameOf: (root: string) => string;
    tabs: WorkbenchTab[];
    groups: TabGroup[];
    activeKey: string | null;
    gitMarks: Record<string, GitMark>;
    onActivate: (tab: WorkbenchTab) => void;
    onClose: (tab: WorkbenchTab) => void | Promise<void>;
    onPin: (tab: WorkbenchTab) => void;
    onMove: (key: string, before: string | null) => void;
    onNewTerminal: () => void;
    onNewChat: () => void;
    onOpenPanel: (panel: PanelChoice) => void;
    onOpenGroup: (index: number) => void;
    onCloseGroup: (index: number) => void;
    onDropOnGroup: (index: number, source: SplitDragSource) => void;
    onDropOnStrip: (
        source: SplitDragSource,
        projectChat?: Promise<SplitChat | null>,
    ) => void;
    onDropOnTab: (source: SplitDragSource, target: SplitChat) => void;
    onUngroup: (tab: WorkbenchTab) => void;
}) {
    const scroller = useRef<HTMLDivElement>(null);
    const [pickedKeys, setSelection] = useState<Set<string>>(new Set());
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const [edges, setEdges] = useState({ start: false, end: false });
    const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
    const [dropBefore, setDropBefore] = useState<{
        key: string | null;
    } | null>(null);
    const [groupOntoKey, setGroupOntoKey] = useState<string | null>(null);
    const [panePreviewSource, setPanePreviewSource] =
        useState<SplitChat | null>(null);
    const [previewIsProject, setPreviewIsProject] = useState(false);
    const [projectPreviewLoading, setProjectPreviewLoading] = useState<{
        left: number;
        top: number;
        width: number;
        height: number;
    } | null>(null);
    const [projectPreviewSelection, setProjectPreviewSelection] = useState<{
        cli: AgentCli;
        model: string | null;
    } | null>(null);
    const [panePreviewBounds, setPanePreviewBounds] = useState<{
        left: number;
        top: number;
        width: number;
        height: number;
    } | null>(null);
    const measurementRef = useRef<HTMLDivElement>(null);
    const memberTabs = groups.flatMap((group) =>
        group.members.map((member) => member.tab),
    );
    const allTabs = [...memberTabs, ...tabs];
    const labels = labelTabs(allTabs, projectNameOf);
    const hasProject = root !== null;
    const allTabKeys = allTabs.map((tab) => tab.key);
    const allTabKeySet = new Set(allTabKeys);
    const tabKeys = allTabKeys.join('\n');
    const selection = new Set(
        [...pickedKeys].filter((key) => allTabKeySet.has(key)),
    );
    const groupNodes = useRef(new Map<number, HTMLDivElement>());
    const groupsRef = useRef(groups);
    const isOverGroupNode = (x: number, y: number) =>
        [...groupNodes.current.values()].some((node) => isInside(node, x, y));
    const latestDropOnStrip = useRef(onDropOnStrip);
    const projectLookups = useRef(
        new WeakMap<
            Extract<SplitDragSource, { kind: 'project' }>,
            {
                ready: boolean;
                chat: SplitChat | null;
                promise: Promise<SplitChat | null>;
                preview: Promise<void>;
                failed: boolean;
                notified: boolean;
                selection: { cli: AgentCli; model: string | null } | null;
            }
        >(),
    );
    const getProjectLookup = (
        source: Extract<SplitDragSource, { kind: 'project' }>,
    ) => {
        const cached = projectLookups.current.get(source);
        if (cached !== undefined) return cached;
        const entry: {
            ready: boolean;
            chat: SplitChat | null;
            promise: Promise<SplitChat | null>;
            preview: Promise<void>;
            failed: boolean;
            notified: boolean;
            selection: { cli: AgentCli; model: string | null } | null;
        } = {
            ready: false,
            chat: null,
            promise: Promise.resolve(null),
            preview: Promise.resolve(),
            failed: false,
            notified: false,
            selection: null,
        };
        entry.promise = ide.chatList(source.root).then((conversations) => {
            const latest = conversations[0];
            entry.chat =
                latest === undefined
                    ? null
                    : {
                          workspace: source.root,
                          conversation: latest.id,
                          title: latest.title,
                      };
            return entry.chat;
        });
        entry.preview = entry.promise
            .then(async (chat) => {
                const saved = getChatSelection(
                    source.root,
                    chat?.conversation ?? null,
                );
                const registered = listTabs(
                    getProjectTabs(source.root),
                    source.root,
                ).find(
                    (tab) =>
                        tab.kind === 'chat' &&
                        tab.conversation === (chat?.conversation ?? null),
                );
                if (saved !== undefined) {
                    entry.selection = saved;
                    entry.ready = true;
                    return;
                }
                if (registered?.kind === 'chat' && registered.cli !== null) {
                    entry.selection = {
                        cli: registered.cli,
                        model: registered.model,
                    };
                    entry.ready = true;
                    return;
                }
                const [settings, history] = await Promise.allSettled([
                    ideSettings.get(),
                    chat === null
                        ? Promise.resolve(null)
                        : ide.chatLoad(chat.conversation, source.root),
                ]);
                const lastCli =
                    history.status === 'fulfilled'
                        ? history.value?.turns.at(-1)?.cli
                        : undefined;
                const defaultCli =
                    settings.status === 'fulfilled'
                        ? settings.value.defaultCli || 'claude'
                        : 'claude';
                entry.selection = {
                    cli: lastCli ?? defaultCli,
                    model: null,
                };
                entry.ready = true;
            })
            .catch((error: unknown) => {
                entry.failed = true;
                throw error;
            });
        projectLookups.current.set(source, entry);
        return entry;
    };

    useEffect(() => {
        latestDropOnStrip.current = onDropOnStrip;
        groupsRef.current = groups;
    });

    useEffect(
        () =>
            subscribeSplitDrag(() => {
                const drag = getSplitDrag();

                if (drag === null || !drag.isDropped) {
                    return;
                }

                const strip = scroller.current?.getBoundingClientRect();
                const emptyTitlebar = document
                    .querySelector<HTMLElement>(
                        '[data-testid="titlebar-drop-space"]',
                    )
                    ?.getBoundingClientRect();

                if (
                    ((strip !== undefined &&
                        drag.x >= strip.left &&
                        drag.x <= strip.right &&
                        drag.y >= strip.top &&
                        drag.y <= strip.bottom) ||
                        (emptyTitlebar !== undefined &&
                            drag.x >= emptyTitlebar.left &&
                            drag.x <= emptyTitlebar.right &&
                            drag.y >= emptyTitlebar.top &&
                            drag.y <= emptyTitlebar.bottom)) &&
                    (drag.source.kind === 'project' ||
                        !isOverGroupNode(drag.x, drag.y))
                ) {
                    latestDropOnStrip.current(
                        drag.source,
                        drag.source.kind === 'project'
                            ? getProjectLookup(drag.source).promise
                            : undefined,
                    );
                }
            }),
        [],
    );

    useEffect(() => {
        let frame: number | undefined;
        const updatePreview = () => {
            frame = undefined;
            const drag = getSplitDrag();
            if (
                drag === null ||
                drag.isDropped ||
                drag.source.kind === 'tabs'
            ) {
                setPanePreviewSource(null);
                setProjectPreviewLoading(null);
                return;
            }
            const strip = scroller.current?.getBoundingClientRect();
            const space = document
                .querySelector<HTMLElement>(
                    '[data-testid="titlebar-drop-space"]',
                )
                ?.getBoundingClientRect();
            const contains = (bounds: DOMRect | undefined) =>
                bounds !== undefined &&
                drag.x >= bounds.left &&
                drag.x <= bounds.right &&
                drag.y >= bounds.top &&
                drag.y <= bounds.bottom;
            const target = contains(strip)
                ? strip
                : contains(space)
                  ? space
                  : undefined;
            const isProject = drag.source.kind === 'project';
            if (
                target === undefined ||
                (!isProject && isOverGroupNode(drag.x, drag.y))
            ) {
                setPanePreviewSource(null);
                setProjectPreviewLoading(null);
                return;
            }
            let source: SplitChat;
            if (drag.source.kind === 'project') {
                const lookup = getProjectLookup(drag.source);
                if (!lookup.ready) {
                    setPanePreviewSource(null);
                    if (lookup.failed) setProjectPreviewLoading(null);
                    else {
                        const width = Math.min(144, target.width);
                        setProjectPreviewLoading({
                            left: Math.max(
                                target.left,
                                Math.min(
                                    drag.x - width / 2,
                                    target.right - width,
                                ),
                            ),
                            top: target.top,
                            width,
                            height: target.height,
                        });
                    }
                    return;
                }
                setProjectPreviewSelection(lookup.selection);
                source = lookup.chat ?? {
                    workspace: drag.source.root,
                    conversation: 0,
                    title: '',
                };
            } else {
                source = drag.source.chat;
                const isGrouped = groupsRef.current.some((group) =>
                    group.members.some(
                        ({ tab }) =>
                            tab.root === source.workspace &&
                            (tab.kind === 'chat'
                                ? tab.conversation === source.conversation
                                : paneIdOfTab(tab.root, tab.key) ===
                                  source.conversation),
                    ),
                );
                if (!isGrouped) {
                    setPanePreviewSource(null);
                    setProjectPreviewLoading(null);
                    return;
                }
            }
            setProjectPreviewLoading(null);
            setPreviewIsProject(isProject);
            setPanePreviewSource((current) =>
                current?.workspace === source.workspace &&
                current.conversation === source.conversation &&
                current.title === source.title
                    ? current
                    : source,
            );
        };
        const unsubscribe = subscribeSplitDrag(() => {
            const drag = getSplitDrag();
            if (
                drag !== null &&
                !drag.isDropped &&
                drag.source.kind === 'project' &&
                (isInside(scroller.current, drag.x, drag.y) ||
                    isInside(
                        document.querySelector(
                            '[data-testid="titlebar-drop-space"]',
                        ),
                        drag.x,
                        drag.y,
                    ))
            ) {
                const source = drag.source;
                const lookup = getProjectLookup(source);
                if (!lookup.notified) {
                    lookup.notified = true;
                    const refresh = () => {
                        if (
                            getSplitDrag()?.source === source &&
                            frame === undefined
                        )
                            frame = requestAnimationFrame(updatePreview);
                    };
                    void lookup.preview.then(refresh, refresh);
                }
            }
            if (drag === null || drag.isDropped) {
                if (frame !== undefined) cancelAnimationFrame(frame);
                frame = undefined;
                setPanePreviewSource(null);
                setProjectPreviewLoading(null);
            } else if (frame === undefined)
                frame = requestAnimationFrame(updatePreview);
        });
        return () => {
            if (frame !== undefined) cancelAnimationFrame(frame);
            unsubscribe();
        };
    }, []);

    useLayoutEffect(() => {
        const element = scroller.current;

        if (element === null) {
            return;
        }

        const measure = () => {
            const bounds = element.getBoundingClientRect();
            const start = element.scrollLeft > 1;
            const end =
                element.scrollLeft + element.clientWidth <
                element.scrollWidth - 1;

            setEdges((current) =>
                current.start === start && current.end === end
                    ? current
                    : { start, end },
            );

            const hidden = [
                ...element.querySelectorAll<HTMLElement>('[data-tab-key]'),
            ]
                .filter((node) => {
                    const box = node.getBoundingClientRect();

                    return (
                        box.left < bounds.left - 1 ||
                        box.right > bounds.right + 1
                    );
                })
                .map((node) => node.dataset.tabKey ?? '');

            setHiddenKeys((current) =>
                current.join('\n') === hidden.join('\n') ? current : hidden,
            );
        };

        measure();
        element.addEventListener('scroll', measure, { passive: true });

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => {
            element.removeEventListener('scroll', measure);
            observer.disconnect();
        };
    }, [tabKeys]);

    useEffect(() => {
        if (activeKey === null) {
            return;
        }

        scroller.current
            ?.querySelector(`[data-tab-key="${CSS.escape(activeKey)}"]`)
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [activeKey, tabKeys]);

    const dragSourceOf = (tab: WorkbenchTab) => {
        const picked =
            selection.has(tab.key) && selection.size > 1
                ? allTabs.filter((item) => selection.has(item.key))
                : [tab];
        const chats = picked.flatMap((item) => {
            const chat = splitChatOfTab(item, labels.get(item.key)?.name ?? '');

            return chat === null ? [] : [chat];
        });

        if (chats.length === 0) {
            return null;
        }

        return chats.length === 1
            ? { kind: 'chat' as const, chat: chats[0] }
            : {
                  kind: 'tabs' as const,
                  chats,
                  label: t('titlebar_tabs.dragging_tabs', {
                      count: chats.length,
                  }),
              };
    };

    const keyBefore = (x: number) => {
        const nodes = [
            ...(scroller.current?.querySelectorAll<HTMLElement>(
                '[data-tab-key]',
            ) ?? []),
        ];
        const next = nodes.find((node) => {
            const box = node.getBoundingClientRect();

            return x < box.left + box.width / 2;
        });

        return next?.dataset.tabKey ?? null;
    };

    const groupTargetAt = (x: number, dragged: WorkbenchTab) => {
        const node = [
            ...(scroller.current?.querySelectorAll<HTMLElement>(
                '[data-tab-key]',
            ) ?? []),
        ].find((candidate) => {
            const box = candidate.getBoundingClientRect();

            return (
                x >= box.left + box.width / 4 && x <= box.right - box.width / 4
            );
        });
        const target = tabs.find((tab) => tab.key === node?.dataset.tabKey);
        const isDragged =
            target !== undefined &&
            (target.key === dragged.key ||
                (selection.has(dragged.key) && selection.has(target.key)));

        if (target === undefined || isDragged) {
            return null;
        }

        const chat = splitChatOfTab(target, labels.get(target.key)?.name ?? '');

        return chat === null ? null : { key: target.key, chat };
    };

    const onTabPointerDown = (
        event: ReactPointerEvent<HTMLDivElement>,
        tab: WorkbenchTab,
    ) => {
        if (event.button !== 0) {
            return;
        }

        if (event.metaKey || event.ctrlKey) {
            event.preventDefault();
            setSelection((current) => {
                const next = new Set(current);

                if (next.has(tab.key)) {
                    next.delete(tab.key);
                } else {
                    next.add(tab.key);
                }

                return next;
            });

            return;
        }

        if (!selection.has(tab.key)) {
            setSelection(new Set());
        }

        const source = dragSourceOf(tab);

        if (source !== null) {
            beginSplitDrag(event, source);
        }

        const strip = scroller.current;
        const start = { x: event.clientX, y: event.clientY };
        let isMoving = false;
        const isOverStrip = (move: PointerEvent) => {
            const box = strip?.getBoundingClientRect();

            return (
                box !== undefined &&
                move.clientY >= box.top - 8 &&
                move.clientY <= box.bottom + 8
            );
        };
        const onPointerMove = (move: PointerEvent) => {
            if (!isMoving && Math.abs(move.clientX - start.x) < 6) {
                return;
            }

            isMoving = true;

            const onto =
                source !== null && isOverStrip(move)
                    ? groupTargetAt(move.clientX, tab)
                    : null;

            setGroupOntoKey(onto?.key ?? null);
            setDropBefore(
                isOverStrip(move) && onto === null
                    ? { key: keyBefore(move.clientX) }
                    : null,
            );
        };
        const stop = () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', stop);
            setDropBefore(null);
            setGroupOntoKey(null);
        };
        const onUp = (up: PointerEvent) => {
            stop();

            if (isMoving) {
                setSelection(new Set());
            }

            if (
                !isMoving ||
                !isOverStrip(up) ||
                isOverGroupNode(up.clientX, up.clientY)
            ) {
                return;
            }

            const onto =
                source === null ? null : groupTargetAt(up.clientX, tab);

            if (source !== null && onto !== null) {
                onDropOnTab(source, onto.chat);

                return;
            }

            const before = keyBefore(up.clientX);

            if (before !== tab.key) {
                onMove(tab.key, before);
            }
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', stop);
    };

    const onTabKeyDown = (
        event: ReactKeyboardEvent<HTMLDivElement>,
        open: () => void,
        close: () => void,
    ) => {
        const nodes = [
            ...(scroller.current?.querySelectorAll<HTMLElement>(
                '[role="tab"]',
            ) ?? []),
        ];
        const index = nodes.indexOf(event.currentTarget);
        const target =
            event.key === 'ArrowRight'
                ? nodes[(index + 1) % nodes.length]
                : event.key === 'ArrowLeft'
                  ? nodes[(index - 1 + nodes.length) % nodes.length]
                  : event.key === 'Home'
                    ? nodes[0]
                    : event.key === 'End'
                      ? nodes[nodes.length - 1]
                      : undefined;

        if (target !== undefined) {
            event.preventDefault();
            setFocusKey(target.dataset.tabKey ?? null);
            target.focus();

            return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open();
        } else if (event.key === 'Delete') {
            event.preventDefault();
            close();
        }
    };

    const closeMany = async (list: WorkbenchTab[]) => {
        for (const item of list) {
            await onClose(item);
            await new Promise((resolve) => requestAnimationFrame(resolve));
        }
    };

    const renderTab = (
        tab: WorkbenchTab,
        previewLabels = labels,
        measuring = false,
    ) => {
        const label = previewLabels.get(tab.key);
        const isActive =
            tab.key === activeKey &&
            tab.root === root &&
            !groups.some((group) => group.isShown);
        const isSelected = selection.has(tab.key);
        const mark = tab.kind === 'file' ? gitMarks[tab.path] : undefined;
        const name = label?.name ?? '';

        const tabNode = (
            <div
                key={measuring ? `${tab.root}\n${tab.key}` : undefined}
                role={measuring ? undefined : 'tab'}
                data-tab-key={measuring ? undefined : tab.key}
                data-preview-tab-key={measuring ? tab.key : undefined}
                data-kind={tab.kind}
                data-testid={measuring ? undefined : 'titlebar-tab'}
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

        if (measuring) {
            return tabNode;
        }

        const tabIndex = tabs.findIndex((item) => item.key === tab.key);

        return (
            <ContextMenu key={`${tab.root}\n${tab.key}`}>
                <ContextMenuTrigger asChild>{tabNode}</ContextMenuTrigger>
                <ContextMenuContent className="w-56">
                    <ContextMenuItem onSelect={() => void onClose(tab)}>
                        {t('common.close')}
                    </ContextMenuItem>
                    <ContextMenuItem
                        disabled={tabs.length < 2}
                        onSelect={() =>
                            void closeMany(
                                tabs.filter((item) => item.key !== tab.key),
                            )
                        }
                    >
                        {t('file_tabs.close_other_tabs')}
                    </ContextMenuItem>
                    <ContextMenuItem
                        disabled={tabIndex === tabs.length - 1}
                        onSelect={() =>
                            void closeMany(tabs.slice(tabIndex + 1))
                        }
                    >
                        {t('file_tabs.close_tabs_to_the')}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void closeMany(tabs)}>
                        {t('file_tabs.close_all')}
                    </ContextMenuItem>
                    {tab.kind === 'file' && (
                        <>
                            <ContextMenuSeparator />
                            <ContextMenuItem
                                onSelect={() =>
                                    void navigator.clipboard.writeText(tab.path)
                                }
                            >
                                {t('common.copy_path')}
                            </ContextMenuItem>
                            <ContextMenuItem
                                onSelect={() =>
                                    void navigator.clipboard.writeText(
                                        fileName(tab.path),
                                    )
                                }
                            >
                                {t('common.copy_file_name')}
                            </ContextMenuItem>
                        </>
                    )}
                </ContextMenuContent>
            </ContextMenu>
        );
    };

    const groupKeyOf = (group: TabGroup) => `${GROUP_KEY}:${group.index}`;
    const groupKeys = groups.map(groupKeyOf);
    const tabStop =
        (focusKey !== null && groupKeys.includes(focusKey)
            ? focusKey
            : undefined) ??
        (focusKey !== null && allTabKeySet.has(focusKey)
            ? focusKey
            : undefined) ??
        (groups.some((group) => group.isShown)
            ? groupKeyOf(groups.find((group) => group.isShown) as TabGroup)
            : undefined) ??
        (activeKey !== null && allTabKeySet.has(activeKey)
            ? activeKey
            : undefined) ??
        groupKeys[0] ??
        tabs[0]?.key;
    const isPreviewMember = (tab: WorkbenchTab) =>
        panePreviewSource !== null &&
        tab.root === panePreviewSource.workspace &&
        (tab.kind === 'chat'
            ? tab.conversation === panePreviewSource.conversation ||
              (previewIsProject &&
                  panePreviewSource.conversation === 0 &&
                  tab.conversation === null)
            : paneIdOfTab(tab.root, tab.key) ===
              panePreviewSource.conversation);
    const projectedGroups =
        panePreviewSource === null
            ? []
            : groups
                  .map((group) => ({
                      ...group,
                      members: group.members.filter(
                          (member) => !isPreviewMember(member.tab),
                      ),
                      isShown: false,
                  }))
                  .filter((group) => group.members.length >= 2);
    const sourceTab = memberTabs.find(isPreviewMember);
    const previewRoot =
        panePreviewSource === null
            ? null
            : panePreviewSource.conversation >= 0 ||
                sourceTab?.kind === 'terminal'
              ? panePreviewSource.workspace
              : root;
    const projectedGroupedKeys = new Set(
        projectedGroups.flatMap((group) =>
            group.members.map(
                (member) => `${member.tab.root}\n${member.tab.key}`,
            ),
        ),
    );
    const projectedTabs =
        previewRoot === null
            ? []
            : listTabs(getProjectTabs(previewRoot), previewRoot).filter(
                  (tab) => !projectedGroupedKeys.has(`${tab.root}\n${tab.key}`),
              );
    if (
        previewIsProject &&
        panePreviewSource !== null &&
        previewRoot !== null &&
        !projectedTabs.some(isPreviewMember)
    ) {
        const fresh = projectedTabs.findIndex(
            (tab) => tab.kind === 'chat' && tab.conversation === null,
        );
        const existing = fresh >= 0 ? projectedTabs[fresh] : undefined;
        const conversation =
            panePreviewSource.conversation === 0
                ? null
                : panePreviewSource.conversation;
        const provisional: WorkbenchTab = {
            kind: 'chat',
            key: chatTabKey(conversation),
            root: previewRoot,
            conversation,
            title: panePreviewSource.title,
            cli:
                existing?.kind === 'chat'
                    ? (existing.cli ?? projectPreviewSelection?.cli ?? null)
                    : (projectPreviewSelection?.cli ?? null),
            model:
                existing?.kind === 'chat'
                    ? existing.model
                    : (projectPreviewSelection?.model ?? null),
        };
        if (fresh >= 0) projectedTabs[fresh] = provisional;
        else projectedTabs.push(provisional);
    }
    const projectedTarget = projectedTabs.find(isPreviewMember);
    const projectedLabels = labelTabs(
        [
            ...projectedGroups.flatMap((group) =>
                group.members.map((member) => member.tab),
            ),
            ...projectedTabs,
        ],
        projectNameOf,
    );
    useLayoutEffect(() => {
        const measure = measurementRef.current;
        const strip = scroller.current;
        if (
            panePreviewSource === null ||
            projectedTarget === undefined ||
            measure === null ||
            strip === null
        ) {
            setPanePreviewBounds(null);
            return;
        }
        const target = measure.querySelector<HTMLElement>(
            `[data-preview-tab-key="${CSS.escape(projectedTarget.key)}"]`,
        );
        const space = document.querySelector<HTMLElement>(
            '[data-testid="titlebar-drop-space"]',
        );
        if (target === null || space === null) {
            setPanePreviewBounds(null);
            return;
        }
        const updateBounds = () => {
            const measureBounds = measure.getBoundingClientRect();
            const targetBounds = target.getBoundingClientRect();
            const stripBounds = strip.getBoundingClientRect();
            const total = measure.scrollWidth;
            const viewport = Math.min(
                total,
                stripBounds.width +
                    Math.max(0, space.getBoundingClientRect().width - 16),
            );
            const targetStart = targetBounds.left - measureBounds.left;
            let scroll = Math.min(
                strip.scrollLeft,
                Math.max(0, total - viewport),
            );
            if (targetStart < scroll) scroll = targetStart;
            if (targetStart + targetBounds.width > scroll + viewport)
                scroll = targetStart + targetBounds.width - viewport;
            const next = {
                left: stripBounds.left + targetStart - scroll,
                top: stripBounds.top,
                width: targetBounds.width,
                height: stripBounds.height,
            };
            setPanePreviewBounds((current) =>
                current &&
                Object.keys(next).every(
                    (key) =>
                        current[key as keyof typeof next] ===
                        next[key as keyof typeof next],
                )
                    ? current
                    : next,
            );
        };
        updateBounds();
        strip.addEventListener('scroll', updateBounds, { passive: true });
        window.addEventListener('resize', updateBounds);
        const observer = new ResizeObserver(updateBounds);
        observer.observe(strip);
        observer.observe(space);
        return () => {
            strip.removeEventListener('scroll', updateBounds);
            window.removeEventListener('resize', updateBounds);
            observer.disconnect();
        };
    }, [panePreviewSource, projectedTarget, groups, tabs]);
    const hiddenKeySet = new Set(hiddenKeys);
    const needsProject = hasProject
        ? undefined
        : t('titlebar_tabs.needs_project');

    return (
        <div
            data-testid="titlebar-tabs"
            className="flex h-full min-w-0 shrink items-stretch"
        >
            {projectPreviewLoading !== null &&
                createPortal(
                    <div
                        data-testid="titlebar-project-preview-loading"
                        aria-hidden="true"
                        className="pointer-events-none fixed z-[999] flex items-center justify-center rounded-md border border-dashed border-primary bg-sidebar px-2 text-xs text-muted-foreground opacity-90"
                        style={projectPreviewLoading}
                    >
                        {t('common.loading')}
                    </div>,
                    document.body,
                )}
            {panePreviewSource !== null && projectedTarget !== undefined && (
                <div
                    ref={measurementRef}
                    aria-hidden="true"
                    inert
                    className="pointer-events-none invisible fixed top-0 left-0 flex h-12 w-max items-stretch"
                >
                    {projectedGroups.map((group) => (
                        <GroupTab
                            key={group.index}
                            passive
                            group={group}
                            labels={projectedLabels}
                            projectNameOf={projectNameOf}
                            groupKey={`preview-${group.index}`}
                            isTabStop={false}
                            registerNode={() => undefined}
                            onFocusKey={() => undefined}
                            onTabKeyDown={() => undefined}
                            onOpen={() => undefined}
                            onClose={() => undefined}
                            onActivate={() => undefined}
                            onUngroup={() => undefined}
                            onDrop={() => undefined}
                        />
                    ))}
                    {projectedTabs.map((tab) =>
                        renderTab(tab, projectedLabels, true),
                    )}
                </div>
            )}
            {panePreviewSource !== null &&
                panePreviewBounds !== null &&
                projectedTarget !== undefined &&
                createPortal(
                    <div
                        data-testid="titlebar-pane-drop-preview"
                        aria-hidden="true"
                        className="pointer-events-none fixed z-[999] flex min-w-0 items-center gap-1.5 overflow-hidden rounded-md border-2 border-dashed border-primary bg-sidebar px-3 text-xs font-medium text-foreground opacity-90 shadow-lg"
                        style={panePreviewBounds}
                    >
                        <TabIcon tab={projectedTarget} />
                        <span className="min-w-0 truncate">
                            {projectedLabels.get(projectedTarget.key)?.name ??
                                panePreviewSource.title}
                        </span>
                    </div>,
                    document.body,
                )}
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
                    {groups.map((group) => (
                        <GroupTab
                            key={group.index}
                            group={group}
                            labels={labels}
                            projectNameOf={projectNameOf}
                            groupKey={groupKeyOf(group)}
                            isTabStop={tabStop === groupKeyOf(group)}
                            registerNode={(node) => {
                                if (node === null) {
                                    groupNodes.current.delete(group.index);
                                } else {
                                    groupNodes.current.set(group.index, node);
                                }
                            }}
                            onFocusKey={setFocusKey}
                            onTabKeyDown={onTabKeyDown}
                            onOpen={() => onOpenGroup(group.index)}
                            onClose={() => onCloseGroup(group.index)}
                            onActivate={onActivate}
                            onUngroup={onUngroup}
                            onDrop={(source) =>
                                onDropOnGroup(group.index, source)
                            }
                        />
                    ))}
                    {tabs.map((tab) => renderTab(tab))}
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
