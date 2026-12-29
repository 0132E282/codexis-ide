import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { GridMember, GridTile } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { getSplitDrag, subscribeSplitDrag } from '@/lib/split-drag';
import type { SplitDragSource } from '@/lib/split-drag';
import {
    SPLIT_VISIBLE_COLUMNS,
    planGroupDrop,
    shareToGrid,
    tileLabelKey,
    tilingKey,
    trackStart,
} from '@/lib/split-layout';
import type { DropPlan, SplitChat, SplitTracks } from '@/lib/split-layout';
import { cn } from '@/lib/utils';

const EDGE_SCROLL_ZONE = 48;
const EDGE_SCROLL_STEP = 24;

export type SplitDrop = {
    source: SplitDragSource;
    panes: GridMember[];
    x: number;
    y: number;
    append: boolean;
};

const PROJECT_PLACEHOLDER = -1;

const chatOf = (source: SplitDragSource): SplitChat =>
    source.kind === 'chat'
        ? source.chat
        : source.kind === 'tabs'
          ? source.chats[0]
          : {
                workspace: source.root,
                conversation: PROJECT_PLACEHOLDER,
                title: source.name,
            };

const pointIn = (element: HTMLElement, x: number, y: number) => {
    const bounds = element.getBoundingClientRect();

    if (
        bounds.width === 0 ||
        bounds.height === 0 ||
        x < bounds.left ||
        x > bounds.right ||
        y < bounds.top ||
        y > bounds.bottom
    ) {
        return null;
    }

    return {
        x: (x - bounds.left) / bounds.width,
        y: (y - bounds.top) / bounds.height,
    };
};

const widthFactor = (count: number) =>
    Math.max(1, count / SPLIT_VISIBLE_COLUMNS);

const boxOf = (
    tile: GridTile,
    count: number,
    scrollLeft: number,
    tracks?: SplitTracks,
): CSSProperties => {
    const columnAt = (index: number) =>
        tracks === undefined
            ? index / count
            : trackStart(tracks.columns, index);
    const factor = widthFactor(count);
    const left = columnAt(tile.column) * factor;
    const right = columnAt(tile.column + tile.columnSpan) * factor;

    return {
        left: `calc(${left * 100}% - ${scrollLeft}px + 4px)`,
        top: '4px',
        width: `calc(${(right - left) * 100}% - 8px)`,
        height: 'calc(100% - 8px)',
    };
};

const labelOf = (plan: Exclude<DropPlan, { kind: 'full' | 'none' }>) =>
    plan.kind === 'tile'
        ? t(tileLabelKey(plan.tile, plan.panes.length), {
              number: plan.tile.column + 1,
          })
        : t(`chat_split.zone_${plan.kind}`);

const keyOf = (plan: DropPlan) =>
    plan.kind === 'full' || plan.kind === 'none'
        ? plan.kind
        : `${plan.kind}:${plan.panes
              .map(
                  ({ conversation, tile }) =>
                      `${conversation}@${tile.column},${tile.row},${tile.columnSpan},${tile.rowSpan}`,
              )
              .join('|')}`;

export function SplitDropTarget({
    panes,
    onDrop,
    className,
    style,
    children,
    testId,
    tracks,
    isScrollable = false,
}: {
    panes: GridMember[];
    onDrop: (drop: SplitDrop) => void;
    className?: string;
    style?: CSSProperties;
    children: ReactNode;
    testId?: string;
    tracks?: SplitTracks;
    isScrollable?: boolean;
}) {
    const area = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const [preview, setPreview] = useState<{
        plan: DropPlan;
        key: string;
        scrollLeft: number;
    } | null>(null);
    const latest = useRef({ panes, onDrop, tracks });

    useEffect(() => {
        latest.current = { panes, onDrop, tracks };
    });

    useEffect(
        () =>
            subscribeSplitDrag(() => {
                const drag = getSplitDrag();
                const element = area.current;
                const shownPoint =
                    drag === null || element === null
                        ? null
                        : pointIn(element, drag.x, drag.y);
                const sizes = latest.current.tracks;
                const track = scroller.current;
                const contentShare =
                    shownPoint === null || element === null || track === null
                        ? shownPoint
                        : {
                              x: Math.min(
                                  1,
                                  (shownPoint.x *
                                      element.getBoundingClientRect().width +
                                      track.scrollLeft) /
                                      Math.max(track.scrollWidth, 1),
                              ),
                              y: shownPoint.y,
                          };
                const point =
                    contentShare === null || sizes === undefined
                        ? contentShare
                        : {
                              x: shareToGrid(contentShare.x, sizes.columns),
                              y: shareToGrid(contentShare.y, sizes.rows),
                          };

                if (
                    drag !== null &&
                    !drag.isDropped &&
                    element !== null &&
                    track !== null &&
                    shownPoint !== null
                ) {
                    const bounds = element.getBoundingClientRect();

                    if (drag.x - bounds.left < EDGE_SCROLL_ZONE) {
                        track.scrollLeft -= EDGE_SCROLL_STEP;
                    } else if (bounds.right - drag.x < EDGE_SCROLL_ZONE) {
                        track.scrollLeft += EDGE_SCROLL_STEP;
                    }
                }

                if (drag === null || point === null) {
                    setPreview(null);

                    return;
                }

                if (drag.isDropped) {
                    setPreview(null);
                    latest.current.onDrop({
                        source: drag.source,
                        panes: latest.current.panes,
                        ...point,
                        append: drag.altKey,
                    });

                    return;
                }

                const plan = planGroupDrop(
                    latest.current.panes,
                    chatOf(drag.source),
                    point.x,
                    point.y,
                    drag.altKey,
                );
                const key = keyOf(plan);

                const scrolled = track?.scrollLeft ?? 0;

                setPreview((current) =>
                    current?.key === key && current.scrollLeft === scrolled
                        ? current
                        : { plan, key, scrollLeft: scrolled },
                );
            }),
        [],
    );

    const plan = preview?.plan;
    const scrollLeft = preview?.scrollLeft ?? 0;
    const previewTracks =
        plan !== undefined &&
        plan.kind !== 'full' &&
        plan.kind !== 'none' &&
        tilingKey(plan.panes) === tilingKey(panes)
            ? tracks
            : undefined;

    return (
        <div
            ref={area}
            data-testid={testId}
            style={style}
            className={cn('relative', className)}
        >
            {isScrollable ? (
                <div
                    ref={scroller}
                    className="absolute inset-0 overflow-x-auto overflow-y-hidden overscroll-x-contain"
                >
                    {children}
                </div>
            ) : (
                children
            )}
            {plan !== undefined && plan.kind !== 'none' && (
                <div
                    data-testid="split-drop-overlay"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-40 animate-in bg-background/40 duration-150 ease-out fade-in-0 motion-reduce:animate-none"
                >
                    {plan.kind !== 'full' &&
                        plan.panes.map((pane) => (
                            <div
                                key={pane.conversation}
                                style={boxOf(
                                    pane.tile,
                                    plan.panes.length,
                                    scrollLeft,
                                    previewTracks,
                                )}
                                className="absolute rounded-lg border border-dashed border-primary/25 transition-all duration-150 ease-out motion-reduce:transition-none"
                            />
                        ))}
                    {plan.kind === 'full' ? (
                        <div className="absolute inset-0 flex items-center justify-center p-4">
                            <span
                                data-testid="split-drop-label"
                                className="rounded-md bg-background/95 px-3 py-1.5 text-sm font-medium text-destructive shadow-md"
                            >
                                {t('chat_split.full')}
                            </span>
                        </div>
                    ) : (
                        <div
                            data-testid="split-drop-preview"
                            data-kind={plan.kind}
                            data-tile={`${plan.tile.column},${plan.tile.row},${plan.tile.columnSpan},${plan.tile.rowSpan}`}
                            style={boxOf(
                                plan.tile,
                                plan.panes.length,
                                scrollLeft,
                                previewTracks,
                            )}
                            className="absolute flex items-center justify-center rounded-lg border-2 border-primary/40 bg-primary/10 p-2 transition-all duration-150 ease-out motion-reduce:transition-none"
                        >
                            <span
                                data-testid="split-drop-label"
                                className="rounded-md bg-background/90 px-2 py-1 text-xs font-medium text-foreground shadow-sm"
                            >
                                {labelOf(plan)}
                            </span>
                        </div>
                    )}
                    {plan.kind !== 'open' && (
                        <div className="absolute inset-x-0 top-3 flex justify-center px-3">
                            <span className="max-w-full truncate rounded-full bg-background/95 px-3 py-1 text-xs text-muted-foreground shadow-sm">
                                <span className="font-medium text-foreground">
                                    {t('chat_split.drop_hint')}
                                </span>
                                {' · '}
                                {t('chat_split.append_hint')}
                            </span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
