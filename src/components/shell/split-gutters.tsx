import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import type { GridMember } from '@/lib/ide';
import { t } from '@/lib/i18n';
import {
    SPLIT_COLUMNS,
    SPLIT_ROWS,
    evenTracks,
    moveBoundary,
    splitGutters,
    trackStart,
    tracksTemplate,
} from '@/lib/split-layout';
import type { SplitGutter, SplitTracks } from '@/lib/split-layout';

/** Smallest width and height a pane keeps while a divider is dragged, in px. */
const MIN_PANE_WIDTH = 160;
const MIN_PANE_HEIGHT = 120;
/** One arrow key press moves a divider by this share of the area. */
const KEYBOARD_STEP = 0.02;

/** Where a divider is drawn: on the 1px gap between its tracks, over the tracks it runs along. */
function gutterStyle(gutter: SplitGutter, tracks: SplitTracks): CSSProperties {
    // * The grid has a 1px gap between tracks: a share of the tracks is a share of the area without the gaps, plus the gaps before it.
    const at = (weights: number[], count: number, index: number) =>
        `${trackStart(weights, index)} * (100% - ${count - 1}px)`;
    const across = (weights: number[], count: number) => ({
        start: `calc(${at(weights, count, gutter.from)} + ${gutter.from}px)`,
        length: `calc((${trackStart(weights, gutter.to)} - ${trackStart(weights, gutter.from)}) * (100% - ${count - 1}px) + ${gutter.to - gutter.from - 1}px)`,
    });

    if (gutter.axis === 'x') {
        const { start, length } = across(tracks.rows, SPLIT_ROWS);

        return {
            left: `calc(${at(tracks.columns, SPLIT_COLUMNS, gutter.boundary)} + ${gutter.boundary - 0.5}px)`,
            top: start,
            height: length,
        };
    }

    const { start, length } = across(tracks.columns, SPLIT_COLUMNS);

    return {
        top: `calc(${at(tracks.rows, SPLIT_ROWS, gutter.boundary)} + ${gutter.boundary - 0.5}px)`,
        left: start,
        width: length,
    };
}

const positionOf = (gutter: SplitGutter, tracks: SplitTracks) =>
    Math.round(
        trackStart(
            gutter.axis === 'x' ? tracks.columns : tracks.rows,
            gutter.boundary,
        ) * 100,
    );

/** The tracks with `gutter` moved by `delta` (a share of the area), each pane kept at its least size for an area `size` px long. */
function movedTracks(
    tracks: SplitTracks,
    gutter: SplitGutter,
    gutters: SplitGutter[],
    delta: number,
    size: number,
): SplitTracks {
    const stops = gutters
        .filter((other) => other.axis === gutter.axis)
        .map((other) => other.boundary);
    const isColumns = gutter.axis === 'x';
    const minimum =
        (isColumns ? MIN_PANE_WIDTH : MIN_PANE_HEIGHT) / Math.max(size, 1);
    const weights = isColumns ? tracks.columns : tracks.rows;
    const moved = moveBoundary(weights, gutter.boundary, stops, delta, minimum);

    return isColumns
        ? { columns: moved, rows: tracks.rows }
        : { columns: tracks.columns, rows: moved };
}

/** Writes the tracks straight onto the grid and its dividers, without a render. */
function showTracks(
    grid: HTMLElement,
    gutters: SplitGutter[],
    tracks: SplitTracks,
) {
    grid.style.gridTemplateColumns = tracksTemplate(tracks.columns);
    grid.style.gridTemplateRows = tracksTemplate(tracks.rows);

    for (const element of grid.querySelectorAll<HTMLElement>(
        ':scope > [data-split-gutter]',
    )) {
        const gutter = gutters[Number(element.dataset.splitGutter)];

        if (gutter !== undefined) {
            Object.assign(element.style, gutterStyle(gutter, tracks));
            element.setAttribute(
                'aria-valuenow',
                String(positionOf(gutter, tracks)),
            );
        }
    }
}

// * While a divider is dragged: no text can be selected and the cursor stays the resize one, even over the panes.
function lockPage(cursor: string) {
    window.getSelection()?.removeAllRanges();
    document.body.style.userSelect = 'none';
    document.body.style.setProperty('-webkit-user-select', 'none');
    document.body.style.cursor = cursor;
}

function unlockPage() {
    document.body.style.userSelect = '';
    document.body.style.removeProperty('-webkit-user-select');
    document.body.style.cursor = '';
}

/**
 * The dividers between the panes of the split, as children of its grid: dragging one resizes the tracks on both sides (written onto the grid each frame, kept on release), the arrow keys move it, a double click lays the tracks out evenly again.
 */
export function SplitGutters({
    panes,
    tracks,
    onChange,
}: {
    panes: GridMember[];
    tracks: SplitTracks;
    onChange: (tracks: SplitTracks) => void;
}) {
    const gutters = useMemo(() => splitGutters(panes), [panes]);
    const drag = useRef<{
        gutter: SplitGutter;
        pointerId: number;
        start: number;
        size: number;
        from: SplitTracks;
        latest: SplitTracks;
        grid: HTMLElement;
        handle: HTMLElement;
    } | null>(null);
    const frame = useRef<number | undefined>(undefined);

    useEffect(
        () => () => {
            cancelAnimationFrame(frame.current ?? 0);

            if (drag.current !== null) {
                unlockPage();
            }
        },
        [],
    );

    const begin = (event: PointerEvent<HTMLElement>, gutter: SplitGutter) => {
        const grid = event.currentTarget.parentElement;

        // * Only the primary button drags; the press must not reach the pane (it would start moving the pane) or select text.
        if (event.button !== 0 || grid === null) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);

        const bounds = grid.getBoundingClientRect();
        const isColumns = gutter.axis === 'x';

        drag.current = {
            gutter,
            pointerId: event.pointerId,
            start: isColumns ? event.clientX : event.clientY,
            size: isColumns ? bounds.width : bounds.height,
            from: tracks,
            latest: tracks,
            grid,
            handle: event.currentTarget,
        };
        event.currentTarget.dataset.dragging = 'true';
        lockPage(isColumns ? 'col-resize' : 'row-resize');
    };

    const move = (event: PointerEvent<HTMLElement>) => {
        const current = drag.current;

        if (current === null || current.pointerId !== event.pointerId) {
            return;
        }

        const position =
            current.gutter.axis === 'x' ? event.clientX : event.clientY;
        const next = movedTracks(
            current.from,
            current.gutter,
            gutters,
            (position - current.start) / Math.max(current.size, 1),
            current.size,
        );

        current.latest = next;
        cancelAnimationFrame(frame.current ?? 0);
        frame.current = requestAnimationFrame(() =>
            showTracks(current.grid, gutters, next),
        );
    };

    // * Pointer up, cancel or lost capture: the last sizes are shown and kept.
    const end = (event: PointerEvent<HTMLElement>) => {
        const current = drag.current;

        if (current === null || current.pointerId !== event.pointerId) {
            return;
        }

        drag.current = null;
        cancelAnimationFrame(frame.current ?? 0);
        frame.current = undefined;
        showTracks(current.grid, gutters, current.latest);
        delete current.handle.dataset.dragging;
        unlockPage();

        if (current.handle.hasPointerCapture(event.pointerId)) {
            current.handle.releasePointerCapture(event.pointerId);
        }

        // * Mouse use must not leave the divider focused (and highlighted); keyboard focus is untouched.
        current.handle.blur();

        if (current.latest !== current.from) {
            onChange(current.latest);
        }
    };

    const step = (event: KeyboardEvent<HTMLElement>, gutter: SplitGutter) => {
        const isColumns = gutter.axis === 'x';
        const delta =
            event.key === (isColumns ? 'ArrowLeft' : 'ArrowUp')
                ? -KEYBOARD_STEP
                : event.key === (isColumns ? 'ArrowRight' : 'ArrowDown')
                  ? KEYBOARD_STEP
                  : 0;
        const grid = event.currentTarget.parentElement;

        if (delta === 0 || grid === null) {
            return;
        }

        event.preventDefault();

        const bounds = grid.getBoundingClientRect();

        onChange(
            movedTracks(
                tracks,
                gutter,
                gutters,
                delta,
                isColumns ? bounds.width : bounds.height,
            ),
        );
    };

    return gutters.map((gutter, index) => (
        <ResizeHandle
            key={`${gutter.axis}:${gutter.boundary}:${gutter.from}`}
            data-split-gutter={index}
            data-axis={gutter.axis}
            data-boundary={gutter.boundary}
            label={t(
                gutter.axis === 'x'
                    ? 'chat_split.resize_columns'
                    : 'chat_split.resize_rows',
            )}
            horizontal={gutter.axis === 'y'}
            role="separator"
            aria-orientation={gutter.axis === 'x' ? 'vertical' : 'horizontal'}
            aria-valuenow={positionOf(gutter, tracks)}
            aria-valuemin={0}
            aria-valuemax={100}
            tabIndex={0}
            style={gutterStyle(gutter, tracks)}
            onPointerDown={(event) => begin(event, gutter)}
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
            onDoubleClick={() => onChange(evenTracks())}
            onKeyDown={(event) => step(event, gutter)}
        />
    ));
}
