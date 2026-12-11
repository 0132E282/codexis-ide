//! Layout.

use serde::{Deserialize, Serialize};

/// Most chats the split screen shows at once.
pub const SPLIT_MAX_PANES: usize = 4;
/// The split screen is a grid of six columns by two rows: halves, thirds and quarters all fall on it.
pub const SPLIT_COLUMNS: i64 = 6;
pub const SPLIT_ROWS: i64 = 2;
/// Rows of the split screen are saved under this group; groups from 1 up are the chat groups of older versions.
pub(super) const SPLIT_GROUP: i64 = 0;

/// The cells of the split screen one chat covers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GridTile {
    pub column: i64,
    pub row: i64,
    pub column_span: i64,
    pub row_span: i64,
}

impl GridTile {
    /// The tile as the `position` of its row: the first cell in reading order, then the spans, so ordering by position keeps reading order and two tiles of one layout never share it.
    pub(super) fn encode(self) -> i64 {
        (self.row * SPLIT_COLUMNS + self.column) * 100 + self.column_span * 10 + self.row_span
    }

    pub(super) fn decode(position: i64) -> Self {
        let cell = position / 100;

        Self {
            column: cell % SPLIT_COLUMNS,
            row: cell / SPLIT_COLUMNS,
            column_span: position / 10 % 10,
            row_span: position % 10,
        }
    }

    pub(super) fn area(self) -> i64 {
        self.column_span * self.row_span
    }

    pub(super) fn fits(self) -> bool {
        self.column >= 0
            && self.row >= 0
            && self.column_span >= 1
            && self.row_span >= 1
            && self.column + self.column_span <= SPLIT_COLUMNS
            && self.row + self.row_span <= SPLIT_ROWS
    }

    pub(super) fn overlaps(self, other: Self) -> bool {
        self.column < other.column + other.column_span
            && other.column < self.column + self.column_span
            && self.row < other.row + other.row_span
            && other.row < self.row + self.row_span
    }
}

/// Tiles of an even split for `count` chats: 1 fills the screen, 2 and 3 are columns, 4 is 2 × 2.
pub fn even_tiles(count: usize) -> Vec<GridTile> {
    let tile = |column, row, column_span, row_span| GridTile {
        column,
        row,
        column_span,
        row_span,
    };

    match count {
        0 => Vec::new(),
        1 => vec![tile(0, 0, 6, 2)],
        2 => vec![tile(0, 0, 3, 2), tile(3, 0, 3, 2)],
        3 => vec![tile(0, 0, 2, 2), tile(2, 0, 2, 2), tile(4, 0, 2, 2)],
        _ => vec![
            tile(0, 0, 3, 1),
            tile(3, 0, 3, 1),
            tile(0, 1, 3, 1),
            tile(3, 1, 3, 1),
        ],
    }
}

/// True when the tiles cover the whole screen once each (an empty layout too), with at most four chats.
pub fn is_full_layout(tiles: &[GridTile]) -> bool {
    tiles.len() <= SPLIT_MAX_PANES
        && (tiles.is_empty()
            || (tiles.iter().all(|tile| tile.fits())
                && tiles.iter().map(|tile| tile.area()).sum::<i64>() == SPLIT_COLUMNS * SPLIT_ROWS
                && tiles
                    .iter()
                    .enumerate()
                    .all(|(index, tile)| tiles[..index].iter().all(|seen| !seen.overlaps(*tile)))))
}

/// One saved row of `chat_grid_members` with its conversation's title.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GridRow {
    pub group: i64,
    pub position: i64,
    pub workspace: String,
    pub conversation: i64,
    pub title: String,
}

/// The split screen from the saved rows, without writing anything back.
///
/// Rows of the split (group 0) keep their tiles; when a deleted chat left a hole they are laid out evenly again. Rows saved by older versions (chat groups from 1 up) become the split of the group that was the target at start-up, the last one, up to four chats laid out evenly.
pub fn split_from_rows(rows: &[GridRow]) -> Vec<GridMember> {
    let member = |row: &GridRow, tile: GridTile| GridMember {
        workspace: row.workspace.clone(),
        conversation: row.conversation,
        title: row.title.clone(),
        tile,
    };
    let split: Vec<&GridRow> = rows.iter().filter(|row| row.group == SPLIT_GROUP).collect();
    let picked: Vec<&GridRow> = if split.is_empty() {
        let Some(last) = rows.iter().map(|row| row.group).max() else {
            return Vec::new();
        };

        rows.iter().filter(|row| row.group == last).collect()
    } else {
        let tiles: Vec<GridTile> = split
            .iter()
            .map(|row| GridTile::decode(row.position))
            .collect();

        if is_full_layout(&tiles) {
            return split
                .iter()
                .zip(tiles)
                .map(|(row, tile)| member(row, tile))
                .collect();
        }

        split
    };
    let picked = &picked[..picked.len().min(SPLIT_MAX_PANES)];

    picked
        .iter()
        .zip(even_tiles(picked.len()))
        .map(|(row, tile)| member(row, tile))
        .collect()
}

/// One chat of the split screen: a conversation, the workspace (project folder) it belongs to and the tile it covers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GridMember {
    pub workspace: String,
    pub conversation: i64,
    /// Title of the conversation, for the pane header; only read: saving the split ignores it.
    pub title: String,
    pub tile: GridTile,
}
