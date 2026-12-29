import type { GridMember, GridTile } from '@/lib/ide';

/** The split screen is a row of full-height columns: this many fit on screen at once, the rest scroll sideways. */
export const SPLIT_VISIBLE_COLUMNS = 3;
/** Most chats the split screen holds. */
export const SPLIT_MAX_PANES = 12;
export const SPLIT_ROWS = 1;
/** Share of a pane's width, from its edge, that counts as that edge while dragging. */
const EDGE_SHARE = 0.3;

/** A chat the split can take: everything of a pane but its tile. */
export type SplitChat = Omit<GridMember, 'tile'>;

/** Where on a pane the pointer is: its leading edge, its trailing edge or the center. */
export type DropZone = 'before' | 'after' | 'center';

/** What a drop would do: `open` shows the item alone on an area with nothing on it, `tile` puts the chat into a new column, `replace` puts it in place of another chat, `swap` trades places with a chat already in the split, `append` adds it as the last column. `full` has no room; `none` changes nothing. */
export type DropPlan =
    | {
          kind: 'open' | 'tile' | 'replace' | 'swap' | 'append';
          panes: GridMember[];
          /** The tile the dragged chat ends up in, in the new layout. */
          tile: GridTile;
      }
    | { kind: 'full' }
    | { kind: 'none' };

const columnTile = (column: number): GridTile => ({
    column,
    row: 0,
    columnSpan: 1,
    rowSpan: 1,
});

const FULL_TILE = columnTile(0);

/** Tiles of an even split for `count` chats: one column each. */
export function evenTiles(count: number): GridTile[] {
    return Array.from(
        { length: Math.min(count, SPLIT_MAX_PANES) },
        (_, index) => columnTile(index),
    );
}

/** The panes left to right. */
export const readingOrder = (panes: GridMember[]) =>
    [...panes].sort(
        (first, second) =>
            first.tile.row - second.tile.row ||
            first.tile.column - second.tile.column,
    );

/** The chats given as one column each, in the order given. */
export function layOutEvenly(chats: SplitChat[]): GridMember[] {
    const picked = chats.slice(0, SPLIT_MAX_PANES);

    return picked.map((chat, index) => ({ ...chat, tile: columnTile(index) }));
}

/** One chat filling the whole screen: the single chat a drop starts from. */
export const fullPane = (chat: SplitChat): GridMember => ({
    ...chat,
    tile: FULL_TILE,
});

/** The split without one chat: the others close ranks. */
export function removePane(
    panes: GridMember[],
    conversation: number,
): GridMember[] {
    if (!panes.some((pane) => pane.conversation === conversation)) {
        return panes;
    }

    return layOutEvenly(
        readingOrder(panes).filter(
            (pane) => pane.conversation !== conversation,
        ),
    );
}

/** The zone of a pane under the pointer, from the pointer's place inside it (0 to 1). */
export function zoneAt(x: number): DropZone {
    return x < EDGE_SHARE ? 'before' : x > 1 - EDGE_SHARE ? 'after' : 'center';
}

/** The pane under a point of the split area (0 to 1), with the point's place inside that pane. */
export function paneAt(
    panes: GridMember[],
    x: number,
): { pane: GridMember; x: number } | null {
    const column = Math.min(Math.max(x, 0), 0.9999) * panes.length;
    const pane = panes.find(
        (candidate) => candidate.tile.column === Math.floor(column),
    );

    return pane === undefined ? null : { pane, x: column - pane.tile.column };
}

const tileOf = (panes: GridMember[], conversation: number) =>
    panes.find((pane) => pane.conversation === conversation)?.tile ?? FULL_TILE;

/**
 * What dropping `chat` at a point of the split area (0 to 1) does: the edge of a column puts the chat beside it as a new column, its center replaces its chat (or swaps places with a chat already in the split). A thirteenth chat replaces instead. `append` (Option/Alt held) adds the chat as the last column.
 */
export function planDrop(
    panes: GridMember[],
    chat: SplitChat,
    x: number,
    _y: number,
    append = false,
): DropPlan {
    if (panes.length === 0) {
        return { kind: 'open', panes: [fullPane(chat)], tile: FULL_TILE };
    }

    const ordered = readingOrder(panes);
    const existing = ordered.find(
        (pane) => pane.conversation === chat.conversation,
    );

    if (append) {
        if (existing !== undefined) {
            return { kind: 'none' };
        }

        if (ordered.length >= SPLIT_MAX_PANES) {
            return { kind: 'full' };
        }

        const next = layOutEvenly([...ordered, chat]);

        return {
            kind: 'append',
            panes: next,
            tile: tileOf(next, chat.conversation),
        };
    }

    const hit = paneAt(ordered, x);

    if (hit === null || hit.pane.conversation === chat.conversation) {
        return { kind: 'none' };
    }

    const target = hit.pane;
    const zone = zoneAt(hit.x);

    if (
        zone !== 'center' &&
        (existing !== undefined || ordered.length < SPLIT_MAX_PANES)
    ) {
        const others = ordered.filter((pane) => pane !== existing);
        const index = others.indexOf(target) + (zone === 'after' ? 1 : 0);
        const arranged = [
            ...others.slice(0, index),
            chat,
            ...others.slice(index),
        ];
        const next = layOutEvenly(arranged);

        if (
            existing !== undefined &&
            next.every(
                (pane, position) =>
                    pane.conversation === ordered[position].conversation,
            )
        ) {
            return { kind: 'none' };
        }

        return {
            kind: 'tile',
            panes: next,
            tile: tileOf(next, chat.conversation),
        };
    }

    if (existing !== undefined) {
        return {
            kind: 'swap',
            panes: readingOrder(
                ordered.map((pane) =>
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
        panes: ordered.map((pane) =>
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

/** The i18n key naming a tile: the whole screen or one column. */
export const tileLabelKey = (target: GridTile, count = 1): string =>
    count <= 1 ? 'chat_split.zone_full' : 'chat_split.zone_column';

/** Sizes of the split's tracks as weights (`fr`): one column per chat and one row, all 1 when even. A dragged divider changes them. */
export type SplitTracks = { columns: number[]; rows: number[] };

export const evenTracks = (count = 1): SplitTracks => ({
    columns: Array.from({ length: Math.max(1, count) }, () => 1),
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

/** The dividers between the columns of a layout. */
export function splitGutters(panes: GridMember[]): SplitGutter[] {
    return Array.from(
        { length: Math.max(0, panes.length - 1) },
        (_, index): SplitGutter => ({
            axis: 'x',
            boundary: index + 1,
            from: 0,
            to: SPLIT_ROWS,
        }),
    );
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
