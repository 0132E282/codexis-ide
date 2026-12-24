import { ChevronDown, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { TabIcon } from '@/components/shell/titlebar/tab-icon';
import {
    isInside,
    TAB_ICON_BUTTON,
    TAB_TRANSITION,
} from '@/components/shell/titlebar/tab-constants';
import {
    labelTabs,
    shortProjectName,
} from '@/components/shell/titlebar/tab-labels';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { GridTile } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { getSplitDrag, subscribeSplitDrag } from '@/lib/split-drag';
import type { SplitDragSource } from '@/lib/split-drag';
import { tileLabelKey } from '@/lib/split-layout';
import { cn } from '@/lib/utils';
import type { WorkbenchTab } from '@/lib/workbench-tabs';

export type TabGroup = {
    index: number;
    members: { tab: WorkbenchTab; tile: GridTile }[];
    isShown: boolean;
};

export function GroupTab({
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
