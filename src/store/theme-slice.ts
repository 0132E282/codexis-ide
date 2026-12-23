import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { CodeScheme } from '@/lib/code-palettes';
import type { CustomTheme } from '@/lib/ide-custom-themes';

export type Appearance = 'system' | 'light' | 'dark';
export type CodeColors = 'auto' | CodeScheme;

export type ThemeState = {
    appearance: Appearance;
    codeColors: CodeColors;
    customTheme: CustomTheme | null;
};

export const APPEARANCE_STORAGE_KEY = 'codexis.appearance';

function readCachedAppearance(): Appearance {
    try {
        const cached = localStorage.getItem(APPEARANCE_STORAGE_KEY);

        return cached === 'light' || cached === 'dark' ? cached : 'system';
    } catch {
        return 'system';
    }
}

const themeSlice = createSlice({
    name: 'theme',
    initialState: (): ThemeState => ({
        appearance: readCachedAppearance(),
        codeColors: 'auto',
        customTheme: null,
    }),
    reducers: {
        themeRestored: (state, action: PayloadAction<Partial<ThemeState>>) => ({
            ...state,
            ...action.payload,
        }),
        appearanceChanged: (state, action: PayloadAction<Appearance>) => {
            state.appearance = action.payload;
        },
        customThemeChanged: (
            state,
            action: PayloadAction<CustomTheme | null>,
        ) => {
            state.customTheme = action.payload;
        },
        codeColorsChanged: (state, action: PayloadAction<CodeColors>) => {
            state.codeColors = action.payload;
        },
    },
});

export const {
    themeRestored,
    appearanceChanged,
    customThemeChanged,
    codeColorsChanged,
} = themeSlice.actions;
export const themeReducer = themeSlice.reducer;
