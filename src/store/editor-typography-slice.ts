import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { EditorTypography } from '@/lib/editor-typography';

const editorTypographySlice = createSlice({
    name: 'editorTypography',
    initialState: { value: null as EditorTypography | null },
    reducers: {
        editorTypographyChanged: (
            state,
            action: PayloadAction<EditorTypography>,
        ) => {
            state.value = action.payload;
        },
    },
});

export const { editorTypographyChanged } = editorTypographySlice.actions;
export const editorTypographyReducer = editorTypographySlice.reducer;
