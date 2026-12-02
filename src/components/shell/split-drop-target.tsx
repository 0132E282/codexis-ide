import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { GridMember, GridTile } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { getSplitDrag, subscribeSplitDrag } from '@/lib/split-drag';
import type { SplitDragSource } from '@/lib/split-drag';
import {
    SPLIT_COLUMNS,
    SPLIT_ROWS,
    planDrop,
    shareToGrid,
    tileLabelKey,
    tilingKey,
    trackStart,
} from '@/lib/split-layout';
import type { DropPlan, SplitChat, SplitTracks } from '@/lib/split-layout';
import { cn } from '@/lib/utils';

/** Where a drop landed: the point inside the area (0 to 1 each way), whether Option/Alt was held, and the panes that area showed (the drop is planned against them, as its preview was). */
export type SplitDrop = {
    source: SplitDragSource;
    panes: GridMember[];
    x: number;
    y: number;
    append: boolean;
};

// * A project is planned as a chat not yet in the split: which of its chats it brings is only known after the drop.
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

/** The point as shares of the area (0 to 1 each way); null when it is outside or the area is not on screen. */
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

/** A tile as a box of the area (its tracks sized as `tracks`, even without them), a few pixels in from the edges. */
const boxOf = (tile: GridTile, tracks?: SplitTracks): CSSProperties => {
    const columnAt = (index: number) =>
        tracks === undefined
            ? index / SPLIT_COLUMNS
            : trackStart(tracks.columns, index);
    const rowAt = (index: number) =>
        tracks === undefined
            ? index / SPLIT_ROWS
            : trackStart(tracks.rows, index);
    const left = columnAt(tile.column);
    const top = rowAt(tile.row);

    return {
        left: `calc(${left * 100}% + 4px)`,
        top: `calc(${top * 100}% + 4px)`,
        width: `calc(${(columnAt(tile.column + tile.columnSpan) - left) * 100}% - 8px)`,
        height: `calc(${(rowAt(tile.row + tile.rowSpan) - top) * 100}% - 8px)`,
    };
};

const labelOf = (plan: Exclude<DropPlan, { kind: 'full' | 'none' }>) =>
    plan.kind === 'tile'
        ? tileLabelKey(plan.tile)
        : `chat_split.zone_${plan.kind}`;

const keyOf = (plan: DropPlan) =>
    plan.kind === 'full' || plan.kind === 'none'
        ? plan.kind
        : `${plan.kind}:${plan.panes
              .map(
                  ({ conversation, tile }) =>
                      `${conversation}@${tile.column},${tile.row},${tile.columnSpan},${tile.rowSpan}`,
              )
              .join('|')}`;

/** The area the split screen takes: while a chat or project is dragged over it, a layer over everything in it (chat, editor, terminal) shows the tile the drop would fill, as macOS window tiling does, and the release hands the drop on. */
export function SplitDropTarget({
    panes,
    onDrop,
    className,
    style,
    children,
    testId,
    tracks,
}: {
    /** The chats on screen now with their tiles; empty when the area shows no chat. */
    panes: GridMember[];
    onDrop: (drop: SplitDrop) => void;
    className?: string;
    style?: CSSProperties;
    children: ReactNode;
    testId?: string;
    /** Track sizes when the dividers were dragged: the point is read on the resized panes, then planned on the even grid. */
    tracks?: SplitTracks;
}) {
    const area = useRef<HTMLDivElement>(null);
    const [preview, setPreview] = useState<{
        plan: DropPlan;
        key: string;
    } | null>(null);
    // * The latest panes and handler, read by the drag listener without subscribing again on each render.
    const latest = useRef({ panes, onDrop, tracks });

    useEffect(() => {
        latest.current = { panes, onDrop, tracks };
    });

    // * The pointer drag is followed here: the preview shows while it is over this area, and a release over it is the drop.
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
                const point =
                    shownPoint === null || sizes === undefined
                        ? shownPoint
                        : {
                              x: shareToGrid(shownPoint.x, sizes.columns),
                              y: shareToGrid(shownPoint.y, sizes.rows),
                          };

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

                const plan = planDrop(
                    latest.current.panes,
                    chatOf(drag.source),
                    point.x,
                    point.y,
                    drag.altKey,
                );
                const key = keyOf(plan);

                // * The pointer moves many times a second: the preview is only set again when the planned layout changes.
                setPreview((current) =>
                    current?.key === key ? current : { plan, key },
                );
            }),
        [],
    );

    const plan = preview?.plan;
    // * A drop that keeps the tiling keeps the dragged sizes; any other lays the tracks out evenly again, as its preview shows.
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
            {children}
            {plan !== undefined && plan.kind !== 'none' && (
                <div
                    data-testid="split-drop-overlay"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-40 bg-background/40"
                >
                    {plan.kind !== 'full' &&
                        plan.panes.map((pane) => (
                            <div
                                key={pane.conversation}
                                style={boxOf(pane.tile, previewTracks)}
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
                            style={boxOf(plan.tile, previewTracks)}
                            className="absolute flex items-center justify-center rounded-lg border-2 border-primary/40 bg-primary/10 p-2 transition-all duration-150 ease-out motion-reduce:transition-none"
                        >
                            <span
                                data-testid="split-drop-label"
                                className="rounded-md bg-background/90 px-2 py-1 text-xs font-medium text-foreground shadow-sm"
                            >
                                {t(labelOf(plan))}
                            </span>
                        </div>
                    )}
                    {/* * Opening an item alone splits nothing: the split hints are left out. */}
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
