import type { GridMember, GridTile } from '@/lib/ide';

/** The split screen is a grid of six columns by two rows: halves, thirds and quarters all fall on it. */
export const SPLIT_COLUMNS = 6;
export const SPLIT_ROWS = 2;
/** Most chats the split screen shows at once. */
export const SPLIT_MAX_PANES = 4;
/** Share of a pane's width or height, from its edge, that counts as that edge while dragging. */
const EDGE_SHARE = 0.3;

const FULL_TILE: GridTile = {
    column: 0,
    row: 0,
    columnSpan: SPLIT_COLUMNS,
    rowSpan: SPLIT_ROWS,
};

/** A chat the split can take: everything of a pane but its tile. */
export type SplitChat = Omit<GridMember, 'tile'>;

/** Where on a pane the pointer is, as on macOS window tiling: an edge, a corner or the center. */
export type DropZone =
    | 'left'
    | 'right'
    | 'top'
    | 'bottom'
    | 'top-left'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-right'
    | 'center';

/** What a drop would do: `open` shows the item alone on an area with nothing on it, `tile` puts the chat into a new tile, `replace` puts it in place of another chat, `swap` trades places with a chat already in the split, `append` adds it to an even split. `full` is a fifth chat that has no room; `none` changes nothing. */
export type DropPlan =
    | {
          kind: 'open' | 'tile' | 'replace' | 'swap' | 'append';
          panes: GridMember[];
          /** The tile the dragged chat ends up in, in the new layout. */
          tile: GridTile;
      }
    | { kind: 'full' }
    | { kind: 'none' };

const tile = (
    column: number,
    row: number,
    columnSpan: number,
    rowSpan: number,
): GridTile => ({ column, row, columnSpan, rowSpan });

/** Tiles of an even split for `count` chats: 1 fills the screen, 2 and 3 are columns, 4 is 2 × 2. */
export function evenTiles(count: number): GridTile[] {
    switch (Math.min(count, SPLIT_MAX_PANES)) {
        case 0:
            return [];
        case 1:
            return [FULL_TILE];
        case 2:
            return [tile(0, 0, 3, 2), tile(3, 0, 3, 2)];
        case 3:
            return [tile(0, 0, 2, 2), tile(2, 0, 2, 2), tile(4, 0, 2, 2)];
        default:
            return [
                tile(0, 0, 3, 1),
                tile(3, 0, 3, 1),
                tile(0, 1, 3, 1),
                tile(3, 1, 3, 1),
            ];
    }
}

/** The panes top to bottom, then left to right. */
export const readingOrder = (panes: GridMember[]) =>
    [...panes].sort(
        (first, second) =>
            first.tile.row - second.tile.row ||
            first.tile.column - second.tile.column,
    );

/** Up to four chats laid out evenly, in the order given. */
export function layOutEvenly(chats: SplitChat[]): GridMember[] {
    const picked = chats.slice(0, SPLIT_MAX_PANES);
    const tiles = evenTiles(picked.length);

    return picked.map((chat, index) => ({ ...chat, tile: tiles[index] }));
}

/** One chat filling the whole screen: the single chat a drop starts from. */
export const fullPane = (chat: SplitChat): GridMember => ({
    ...chat,
    tile: FULL_TILE,
});

const sameTile = (first: GridTile, second: GridTile) =>
    first.column === second.column &&
    first.row === second.row &&
    first.columnSpan === second.columnSpan &&
    first.rowSpan === second.rowSpan;

/** The zone of a pane under the pointer, from the pointer's place inside it (0 to 1 each way). */
export function zoneAt(x: number, y: number): DropZone {
    const horizontal =
        x < EDGE_SHARE ? 'left' : x > 1 - EDGE_SHARE ? 'right' : null;
    const vertical =
        y < EDGE_SHARE ? 'top' : y > 1 - EDGE_SHARE ? 'bottom' : null;

    if (horizontal !== null && vertical !== null) {
        return `${vertical}-${horizontal}`;
    }

    return horizontal ?? vertical ?? 'center';
}

/** The pane under a point of the split area (0 to 1 each way), with the point's place inside that pane. */
export function paneAt(
    panes: GridMember[],
    x: number,
    y: number,
): { pane: GridMember; x: number; y: number } | null {
    const column = Math.min(Math.max(x, 0), 0.9999) * SPLIT_COLUMNS;
    const row = Math.min(Math.max(y, 0), 0.9999) * SPLIT_ROWS;
    const pane = panes.find(
        (candidate) =>
            column >= candidate.tile.column &&
            column < candidate.tile.column + candidate.tile.columnSpan &&
            row >= candidate.tile.row &&
            row < candidate.tile.row + candidate.tile.rowSpan,
    );

    return pane === undefined
        ? null
        : {
              pane,
              x: (column - pane.tile.column) / pane.tile.columnSpan,
              y: (row - pane.tile.row) / pane.tile.rowSpan,
          };
}

/** Columns spread evenly when every pane is full height; rows when every pane is full width. */
function evenOut(panes: GridMember[]): GridMember[] {
    if (panes.every((pane) => pane.tile.rowSpan === SPLIT_ROWS)) {
        const width = SPLIT_COLUMNS / panes.length;

        return [...panes]
            .sort((first, second) => first.tile.column - second.tile.column)
            .map((pane, index) => ({
                ...pane,
                tile: tile(index * width, 0, width, SPLIT_ROWS),
            }));
    }

    if (panes.every((pane) => pane.tile.columnSpan === SPLIT_COLUMNS)) {
        const height = SPLIT_ROWS / panes.length;

        return [...panes]
            .sort((first, second) => first.tile.row - second.tile.row)
            .map((pane, index) => ({
                ...pane,
                tile: tile(0, index * height, SPLIT_COLUMNS, height),
            }));
    }

    return panes;
}

/** The split without one chat: a neighbour that forms a rectangle with its tile takes it over; when none does, the rest stretch or are laid out evenly. */
export function removePane(
    panes: GridMember[],
    conversation: number,
): GridMember[] {
    const removed = panes.find((pane) => pane.conversation === conversation);

    if (removed === undefined) {
        return panes;
    }

    const rest = panes.filter((pane) => pane !== removed);
    const gap = removed.tile;
    const neighbour = rest.find(
        ({ tile: near }) =>
            (near.row === gap.row &&
                near.rowSpan === gap.rowSpan &&
                (near.column + near.columnSpan === gap.column ||
                    gap.column + gap.columnSpan === near.column)) ||
            (near.column === gap.column &&
                near.columnSpan === gap.columnSpan &&
                (near.row + near.rowSpan === gap.row ||
                    gap.row + gap.rowSpan === near.row)),
    );

    if (neighbour !== undefined) {
        const near = neighbour.tile;
        const merged = tile(
            Math.min(near.column, gap.column),
            Math.min(near.row, gap.row),
            near.row === gap.row && near.rowSpan === gap.rowSpan
                ? near.columnSpan + gap.columnSpan
                : near.columnSpan,
            near.row === gap.row && near.rowSpan === gap.rowSpan
                ? near.rowSpan
                : near.rowSpan + gap.rowSpan,
        );

        return evenOut(
            rest.map((pane) =>
                pane === neighbour ? { ...pane, tile: merged } : pane,
            ),
        );
    }

    // * The half of "one half and two quarters" closed: the two quarters share a column (or a row) and stretch over the screen.
    const [first] = rest;

    if (
        rest.every(
            (pane) =>
                pane.tile.column === first.tile.column &&
                pane.tile.columnSpan === first.tile.columnSpan,
        )
    ) {
        return evenOut(
            rest.map((pane) => ({
                ...pane,
                tile: { ...pane.tile, column: 0, columnSpan: SPLIT_COLUMNS },
            })),
        );
    }

    if (
        rest.every(
            (pane) =>
                pane.tile.row === first.tile.row &&
                pane.tile.rowSpan === first.tile.rowSpan,
        )
    ) {
        return evenOut(
            rest.map((pane) => ({
                ...pane,
                tile: { ...pane.tile, row: 0, rowSpan: SPLIT_ROWS },
            })),
        );
    }

    return layOutEvenly(readingOrder(rest));
}

/** Splits one pane for a new chat along the zone's side; null when the result would not be one of the even layouts (or a fifth chat). */
function splitPane(
    panes: GridMember[],
    target: GridMember,
    zone: Exclude<DropZone, 'center'>,
    chat: SplitChat,
): GridMember[] | null {
    if (panes.length >= SPLIT_MAX_PANES) {
        return null;
    }

    const current = target.tile;
    const [vertical, horizontal] = zone.includes('-')
        ? zone.split('-')
        : [zone, zone];
    // * A corner splits the side the pane still can: a full screen or a wide half into columns, a tall half into rows.
    const splitsColumns =
        zone === 'left' ||
        zone === 'right' ||
        (zone.includes('-') &&
            (current.columnSpan === SPLIT_COLUMNS || current.rowSpan === 1));
    const isFirst = splitsColumns ? horizontal === 'left' : vertical === 'top';

    if (splitsColumns) {
        if (current.columnSpan === SPLIT_COLUMNS) {
            const half = SPLIT_COLUMNS / 2;
            const leading = { ...current, columnSpan: half };
            const trailing = { ...current, column: half, columnSpan: half };

            return [
                ...panes.map((pane) =>
                    pane === target
                        ? { ...pane, tile: isFirst ? trailing : leading }
                        : pane,
                ),
                { ...chat, tile: isFirst ? leading : trailing },
            ];
        }

        // * Two columns become three, as macOS does at the far edge of a two-column screen.
        const isColumns = panes.every(
            (pane) => pane.tile.rowSpan === SPLIT_ROWS,
        );

        if (!isColumns || current.columnSpan !== SPLIT_COLUMNS / 2) {
            return null;
        }

        const ordered = [...panes].sort(
            (first, second) => first.tile.column - second.tile.column,
        );
        const index = ordered.indexOf(target) + (isFirst ? 0 : 1);
        const placeholder = { ...chat, tile: current };

        return evenOut([
            ...ordered.slice(0, index),
            placeholder,
            ...ordered.slice(index),
        ]);
    }

    if (
        current.rowSpan !== SPLIT_ROWS ||
        (current.columnSpan !== SPLIT_COLUMNS &&
            current.columnSpan !== SPLIT_COLUMNS / 2)
    ) {
        return null;
    }

    const upper = { ...current, rowSpan: 1 };
    const lower = { ...current, row: 1, rowSpan: 1 };

    return [
        ...panes.map((pane) =>
            pane === target ? { ...pane, tile: isFirst ? lower : upper } : pane,
        ),
        { ...chat, tile: isFirst ? upper : lower },
    ];
}

const tileOf = (panes: GridMember[], conversation: number) =>
    panes.find((pane) => pane.conversation === conversation)?.tile ?? FULL_TILE;

/**
 * What dropping `chat` at a point of the split area (0 to 1 each way) does, as macOS tiles windows: an edge or corner of a pane splits it, its center replaces its chat (or swaps places with a chat already in the split). A split that would not be an even layout, or a fifth chat, replaces instead. `append` (Option/Alt held) skips tiling and adds the chat to an even split.
 */
export function planDrop(
    panes: GridMember[],
    chat: SplitChat,
    x: number,
    y: number,
    append = false,
): DropPlan {
    // * Nothing on the area: whatever the zone (edge, corner, Option/Alt), the item is simply opened on its own.
    if (panes.length === 0) {
        return { kind: 'open', panes: [fullPane(chat)], tile: FULL_TILE };
    }

    const existing = panes.find(
        (pane) => pane.conversation === chat.conversation,
    );

    if (append) {
        if (existing !== undefined) {
            return { kind: 'none' };
        }

        if (panes.length >= SPLIT_MAX_PANES) {
            return { kind: 'full' };
        }

        const next = layOutEvenly([...readingOrder(panes), chat]);

        return {
            kind: 'append',
            panes: next,
            tile: tileOf(next, chat.conversation),
        };
    }

    const hit = paneAt(panes, x, y);

    if (hit === null || hit.pane.conversation === chat.conversation) {
        return { kind: 'none' };
    }

    const target = hit.pane;
    const zone = zoneAt(hit.x, hit.y);

    if (zone !== 'center') {
        const rest =
            existing === undefined
                ? panes
                : removePane(panes, existing.conversation);
        const restTarget = rest.find(
            (pane) => pane.conversation === target.conversation,
        );
        const split =
            restTarget === undefined
                ? null
                : splitPane(rest, restTarget, zone, chat);

        if (split !== null) {
            const next = readingOrder(split);

            // * Dropped back where it was: nothing to do.
            return existing !== undefined &&
                sameTile(tileOf(next, chat.conversation), existing.tile) &&
                sameTile(tileOf(next, target.conversation), target.tile)
                ? { kind: 'none' }
                : {
                      kind: 'tile',
                      panes: next,
                      tile: tileOf(next, chat.conversation),
                  };
        }
    }

    if (existing !== undefined) {
        return {
            kind: 'swap',
            panes: readingOrder(
                panes.map((pane) =>
                    pane === existing
                        ? { ...pane, tile: target.tile }
                        : pane === target
                          ? { ...pane, tile: existing.tile }
                          : pane,
                ),
            ),
            tile: target.tile,
        };
    }

    return {
        kind: 'replace',
        panes: panes.map((pane) =>
            pane === target ? { ...chat, tile: target.tile } : pane,
        ),
        tile: target.tile,
    };
}

/** An item dropped into an existing group must not evict one of its panes. */
export function planGroupDrop(
    panes: GridMember[],
    chat: SplitChat,
    x: number,
    y: number,
    append = false,
): DropPlan {
    const plan = planDrop(panes, chat, x, y, append);
    if (
        panes.length >= 1 &&
        plan.kind === 'replace' &&
        !panes.some((pane) => pane.conversation === chat.conversation)
    ) {
        return planDrop(panes, chat, x, y, true);
    }
    return plan;
}

/** The i18n key naming a tile: a half, a third, a quarter or the whole screen. */
export function tileLabelKey(target: GridTile): string {
    if (target.columnSpan === SPLIT_COLUMNS && target.rowSpan === SPLIT_ROWS) {
        return 'chat_split.zone_full';
    }

    if (target.rowSpan === SPLIT_ROWS) {
        if (target.columnSpan === SPLIT_COLUMNS / 2) {
            return target.column === 0
                ? 'chat_split.zone_left_half'
                : 'chat_split.zone_right_half';
        }

        return target.column === 0
            ? 'chat_split.zone_left_third'
            : target.column + target.columnSpan === SPLIT_COLUMNS
              ? 'chat_split.zone_right_third'
              : 'chat_split.zone_middle_third';
    }

    if (target.columnSpan === SPLIT_COLUMNS) {
        return target.row === 0
            ? 'chat_split.zone_top_half'
            : 'chat_split.zone_bottom_half';
    }

    return `chat_split.zone_${target.row === 0 ? 'top' : 'bottom'}_${target.column === 0 ? 'left' : 'right'}`;
}

/** Sizes of the split's tracks as weights (`fr`): six columns and two rows, all 1 when even. A dragged divider changes them. */
export type SplitTracks = { columns: number[]; rows: number[] };

export const evenTracks = (): SplitTracks => ({
    columns: Array.from({ length: SPLIT_COLUMNS }, () => 1),
    rows: Array.from({ length: SPLIT_ROWS }, () => 1),
});

const sumOf = (weights: number[], from = 0, to = weights.length) =>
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
