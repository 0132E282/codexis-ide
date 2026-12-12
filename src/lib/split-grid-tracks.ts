import type { GridMember } from '@/lib/ide';
import { SPLIT_COLUMNS, SPLIT_ROWS } from './split-layout';

/** Sizes of the split's tracks as weights (`fr`): six columns and two rows, all 1 when even. A dragged divider changes them. */
export type SplitTracks = { columns: number[]; rows: number[] };

export const evenTracks = (): SplitTracks => ({
    columns: Array.from({ length: SPLIT_COLUMNS }, () => 1),
    rows: Array.from({ length: SPLIT_ROWS }, () => 1),
});

export const sumOf = (weights: number[], from = 0, to = weights.length) =>
    weights.slice(from, to).reduce((total, weight) => total + weight, 0);

/** Where track `index` starts, as a share of the whole (0 to 1). */
export const trackStart = (weights: number[], index: number) =>
    sumOf(weights, 0, index) / sumOf(weights);

/** The CSS grid template of the tracks. */
export const tracksTemplate = (weights: number[]) =>
    weights.map((weight) => `minmax(0, ${weight}fr)`).join(' ');

/** A point of the resized area (share 0 to 1) as the same place on the even grid the layout math uses: inside the same track, at the same share of it. */
export function shareToGrid(share: number, weights: number[]): number {
    const total = sumOf(weights);
    const target = Math.min(Math.max(share, 0), 1) * total;
    let start = 0;

    for (const [index, weight] of weights.entries()) {
        if (target < start + weight || index === weights.length - 1) {
            const within = weight === 0 ? 0 : (target - start) / weight;

            return (index + Math.min(Math.max(within, 0), 1)) / weights.length;
        }

        start += weight;
    }

    return share;
}

/** A divider of the split: a boundary between tracks on one axis (`x`: between columns, `y`: between rows) that some tile edge falls on, drawn over the span `from`–`to` of the other axis (in tracks). */
export type SplitGutter = {
    axis: 'x' | 'y';
    boundary: number;
    from: number;
    to: number;
};

/** The dividers between the tiles of a layout: one per boundary and run of tiles that start on it. */
export function splitGutters(panes: GridMember[]): SplitGutter[] {
    const gutters: SplitGutter[] = [];
    const runs = (ranges: [number, number][]) =>
        [...ranges]
            .sort((first, second) => first[0] - second[0])
            .reduce<[number, number][]>((merged, range) => {
                const last = merged.at(-1);

                if (last !== undefined && range[0] <= last[1]) {
                    last[1] = Math.max(last[1], range[1]);
                } else {
                    merged.push([...range]);
                }

                return merged;
            }, []);

    for (let boundary = 1; boundary < SPLIT_COLUMNS; boundary += 1) {
        const ranges = panes
            .filter((pane) => pane.tile.column === boundary)
            .map(({ tile: { row, rowSpan } }): [number, number] => [
                row,
                row + rowSpan,
            ]);

        for (const [from, to] of runs(ranges)) {
            gutters.push({ axis: 'x', boundary, from, to });
        }
    }

    for (let boundary = 1; boundary < SPLIT_ROWS; boundary += 1) {
        const ranges = panes
            .filter((pane) => pane.tile.row === boundary)
            .map(({ tile: { column, columnSpan } }): [number, number] => [
                column,
                column + columnSpan,
            ]);

        for (const [from, to] of runs(ranges)) {
            gutters.push({ axis: 'y', boundary, from, to });
        }
    }

    return gutters;
}

/**
 * Tracks with the divider at `boundary` moved by `delta` (a share of the whole, 0 to 1). Only the tracks up to the neighbouring dividers (`stops`, or the edges) change, each side scaled as a whole; neither side gets smaller than `minimum` (a share), unless there is no room for both.
 */
export function moveBoundary(
    weights: number[],
    boundary: number,
    stops: number[],
    delta: number,
    minimum: number,
): number[] {
    const previous = Math.max(0, ...stops.filter((stop) => stop < boundary));
    const next = Math.min(
        weights.length,
        ...stops.filter((stop) => stop > boundary),
    );
    const total = sumOf(weights);
    const before = sumOf(weights, previous, boundary);
    const after = sumOf(weights, boundary, next);
    const room = before + after;
    const least = Math.min(minimum * total, room / 2);
    const moved = Math.min(
        Math.max(before + delta * total, least),
        room - least,
    );

    return weights.map((weight, index) => {
        if (index >= previous && index < boundary) {
            return before === 0
                ? moved / (boundary - previous)
                : (weight * moved) / before;
        }

        if (index >= boundary && index < next) {
            return after === 0
                ? (room - moved) / (next - boundary)
                : (weight * (room - moved)) / after;
        }

        return weight;
    });
}

/** The tiles of a layout, whichever chats are in them: the dragged sizes are kept while it stays the same. */
export const tilingKey = (panes: GridMember[]) =>
    panes
        .map(
            ({ tile: { column, row, columnSpan, rowSpan } }) =>
                `${column},${row},${columnSpan},${rowSpan}`,
        )
        .sort()
        .join('|');
