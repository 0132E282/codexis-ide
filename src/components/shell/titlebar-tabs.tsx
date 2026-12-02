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
import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
} from 'react';
import { FileIcon } from '@/components/ai-chat/file-icon';
import { CLI_ICONS, MODELS } from '@/components/shell/chat/cli-options';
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
import type { AgentCli, GridTile } from '@/lib/ide';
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
import { paneIdOfTab } from '@/lib/workbench-tabs';
import type { GitMark, WorkbenchTab } from '@/lib/workbench-tabs';

// * Keys as the platform writes them (the bindings take Cmd on macOS and Ctrl elsewhere).
const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);
const shortcut = (key: string, shift = false) =>
    IS_MAC
        ? `⌘${shift ? '⇧' : ''}${key}`
        : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

/** The panels the "+" menu opens at the right, each one the app already has. */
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

/** The folder name, without a leading word ("jam-") when it is long; the full name stays in the tooltip. */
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

/** What each tab shows: its name, a muted suffix, and its tooltip; same names get told apart. */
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

    // * Two chats of one model: a counter tells them apart. Two files of one name: their folders do.
    const seen = new Map<string, WorkbenchTab[]>();

    for (const tab of tabs) {
        const name = labels.get(tab.key)?.name ?? '';

        seen.set(name, [...(seen.get(name) ?? []), tab]);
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

/** The pane a tab becomes in the split screen; a new chat has none yet. */
export function splitChatOfTab(
    tab: WorkbenchTab,
    title: string,
): SplitChat | null {
    if (tab.kind === 'chat') {
        return tab.conversation === null
            ? null
            : { workspace: tab.root, conversation: tab.conversation, title };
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

/** The split screen shown as one group of the strip: its members with their tiles, and whether it is on screen now. */
export type TabGroup = {
    members: { tab: WorkbenchTab; tile: GridTile }[];
    isShown: boolean;
};

const GROUP_KEY = 'group';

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

/** The titlebar strip of the open project: one flat tab per open chat, terminal and file, then "+" (new tab and the panels) and a list of the tabs scrolled out of sight. */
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
    /** Folder of the open project; null: no project, only "+" is shown. */
    root: string | null;
    /** The name of the project of a folder (a group may hold chats of several projects). */
    projectNameOf: (root: string) => string;
    /** The project's tabs that are not in the group. */
    tabs: WorkbenchTab[];
    /** The split screen as a group (null: no split saved). */
    group: TabGroup | null;
    activeKey: string | null;
    gitMarks: Record<string, GitMark>;
    onActivate: (tab: WorkbenchTab) => void;
    onClose: (tab: WorkbenchTab) => void;
    /** A preview file tab is kept (double-click). */
    onPin: (tab: WorkbenchTab) => void;
    onMove: (key: string, before: string | null) => void;
    onNewTerminal: () => void;
    onNewChat: () => void;
    onOpenPanel: (panel: PanelChoice) => void;
    /** Shows the split screen again, as it was. */
    onOpenGroup: () => void;
    /** Ends the split screen (its chats stay in the sidebar). */
    onCloseGroup: () => void;
    /** A tab dragged onto the group joins the split. */
    onDropOnGroup: (source: SplitDragSource) => void;
    /** A tab let go on the middle of another tab of the strip: the two form a split (a group). */
    onDropOnTab: (source: SplitDragSource, target: SplitChat) => void;
    /** A member dragged out of the group leaves the split and is a tab of its own again. */
    onUngroup: (tab: WorkbenchTab) => void;
}) {
    const scroller = useRef<HTMLDivElement>(null);
    const [pickedKeys, setSelection] = useState<Set<string>>(new Set());
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const [edges, setEdges] = useState({ start: false, end: false });
    const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
    // * Where a tab dragged along the strip would land (the key it goes before; null: the end).
    const [dropBefore, setDropBefore] = useState<{
        key: string | null;
    } | null>(null);
    // * The tab a tab dragged along the strip is over the middle of: let go there, the two form a group.
    const [groupOntoKey, setGroupOntoKey] = useState<string | null>(null);
    const memberTabs = group?.members.map((member) => member.tab) ?? [];
    const allTabs = [...memberTabs, ...tabs];
    const labels = labelTabs(allTabs, projectNameOf);
    const hasProject = root !== null;
    const tabKeys = allTabs.map((tab) => tab.key).join('\n');
    // * Picks of tabs that closed no longer count.
    const selection = new Set(
        [...pickedKeys].filter((key) => allTabs.some((tab) => tab.key === key)),
    );
    const groupRef = useRef<HTMLDivElement>(null);
    // * A tab dragged over the group: it joins the split when let go there.
    const [isOverGroup, setIsOverGroup] = useState(false);
    const latestDrop = useRef(onDropOnGroup);

    useEffect(() => {
        latestDrop.current = onDropOnGroup;
    });

    useEffect(
        () =>
            subscribeSplitDrag(() => {
                const drag = getSplitDrag();
                const over =
                    drag !== null &&
                    drag.source.kind !== 'project' &&
                    isInside(groupRef.current, drag.x, drag.y);

                setIsOverGroup(over && !drag.isDropped);

                if (over && drag.isDropped) {
                    latestDrop.current(drag.source);
                }
            }),
        [],
    );

    // * Fades show at an edge with more tabs behind it, and the chevron lists the tabs not fully in view.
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

    // * The active tab is scrolled into view.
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

    /** The tab a point of the strip falls before (null: after the last). */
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

    /** The strip tab whose middle half a point falls in, as the pane it becomes; none for the tabs being dragged or a new chat (not saved yet). */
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

        // * Cmd/Ctrl-click picks tabs to drag together; it does not open them.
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

        // * The same press drags towards the split screen (the split areas follow it) and, while it stays over the strip, reorders the tab.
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

            // * Tabs picked together are let go once they were dragged.
            if (isMoving) {
                setSelection(new Set());
            }

            if (
                !isMoving ||
                !isOverStrip(up) ||
                isInside(groupRef.current, up.clientX, up.clientY)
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

    /** Arrow keys walk the tabs as they sit in the strip (the group, its members, then the others); Enter opens, Delete closes. */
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

    const groupNames = memberTabs.map((tab) => labels.get(tab.key)?.name ?? '');
    // * One short label for the group: the projects alone when every member is a chat of one AI (the icons show which), each name once with a count.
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
        ...(group?.members.map(
            (member, index) =>
                `${groupNames[index]} \u2014 ${t(tileLabelKey(member.tile))}`,
        ) ?? []),
    ].join('\n');
    const [isMemberListOpen, setMemberListOpen] = useState(false);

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
                        'flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground',
                        !isActive && 'opacity-60 group-hover/tab:opacity-100',
                    )}
                >
                    <X aria-hidden="true" className="size-3" />
                </button>
            </div>
        );
    };

    // * One tab takes the keyboard focus: the active one, or the first.
    const tabStop =
        (focusKey === GROUP_KEY && group !== null ? GROUP_KEY : undefined) ??
        allTabs.find((tab) => tab.key === focusKey)?.key ??
        (group?.isShown ? GROUP_KEY : undefined) ??
        allTabs.find((tab) => tab.key === activeKey)?.key ??
        (group !== null ? GROUP_KEY : tabs[0]?.key);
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
                    // * Fade edges where more tabs are scrolled away.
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
                        // * The split is one compact tab: the members' icons, a short label, a list of the members and one × (the layout is named in the tooltip and the list).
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
                                // * Enter brings the split back; on the split already shown (or with Arrow Down) it lists the members.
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
                                        className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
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
                                                className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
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
                                className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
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
                                .filter((tab) => hiddenKeys.includes(tab.key))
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
