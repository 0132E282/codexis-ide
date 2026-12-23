import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';

export type Language = 'vi' | 'en';

export const LANGUAGE_STORAGE_KEY = 'codexis.language';

function readSavedLanguage(): Language {
    try {
        return localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en'
            ? 'en'
            : 'vi';
    } catch {
        return 'vi';
    }
}

const languageSlice = createSlice({
    name: 'language',
    initialState: (): { current: Language } => ({
        current: readSavedLanguage(),
    }),
    reducers: {
        languageChanged: (state, action: PayloadAction<Language>) => {
            state.current = action.payload;
        },
    },
});

export const { languageChanged } = languageSlice.actions;
export const languageReducer = languageSlice.reducer;
