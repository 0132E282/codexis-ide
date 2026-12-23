import { createSlice } from '@reduxjs/toolkit';

const appSlice = createSlice({
    name: 'app',
    initialState: { isReady: false },
    reducers: {
        markReady(state) {
            state.isReady = true;
        },
    },
});

export const { markReady } = appSlice.actions;
export const appReducer = appSlice.reducer;
