import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { SplitChat } from '@/lib/split-layout';

export type SplitDragSource =
    | { kind: 'chat'; chat: SplitChat }
    | { kind: 'tabs'; chats: SplitChat[]; label: string }
    | { kind: 'project'; root: string; name: string };

export type SplitDragState = {
    source: SplitDragSource;
    x: number;
    y: number;
    altKey: boolean;
    isDropped: boolean;
};

const splitDragSlice = createSlice({
    name: 'splitDrag',
    initialState: { current: null as SplitDragState | null },
    reducers: {
        splitDragChanged: (
            state,
            action: PayloadAction<SplitDragState | null>,
        ) => {
            state.current = action.payload;
        },
    },
});

export const { splitDragChanged } = splitDragSlice.actions;
export const splitDragReducer = splitDragSlice.reducer;
