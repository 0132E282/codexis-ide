import { t } from '@/lib/i18n';

import {
    beginSplitDrag,
    getSplitDrag,
    subscribeSplitDrag,
} from '@/lib/split-drag';

import { tileLabelKey } from '@/lib/split-layout';

import type { WorkbenchTab } from '@/lib/workbench-tabs';

import type {
    KeyboardEvent as ReactKeyboardEvent,
    PointerEvent as ReactPointerEvent,
} from 'react';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
    isInside,
    labelTabs,
    shortProjectName,
    splitChatOfTab,
} from './titlebar-tab-labels';
import { type TitlebarTabs } from './titlebar-tabs';

export function useTitlebarTabsModel({
    root,
    projectNameOf,
    tabs,
    group,
    activeKey,
    onMove,
    onDropOnGroup,
    onDropOnTab,
}: Parameters<typeof TitlebarTabs>[0]) {
    const scroller = useRef<HTMLDivElement>(null);
    const [pickedKeys, setSelection] = useState<Set<string>>(new Set());
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const [edges, setEdges] = useState({ start: false, end: false });
    const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
    const [dropBefore, setDropBefore] = useState<{
        key: string | null;
    } | null>(null);
    const [groupOntoKey, setGroupOntoKey] = useState<string | null>(null);
    const memberTabs = group?.members.map((member) => member.tab) ?? [];
    const allTabs = [...memberTabs, ...tabs];
    const labels = labelTabs(allTabs, projectNameOf);
    const hasProject = root !== null;
    const allTabKeys = allTabs.map((tab) => tab.key);
    const allTabKeySet = new Set(allTabKeys);
    const tabKeys = allTabKeys.join('\n');
    const selection = new Set(
        [...pickedKeys].filter((key) => allTabKeySet.has(key)),
    );
    const groupRef = useRef<HTMLDivElement>(null);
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
    return {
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
    };
}
