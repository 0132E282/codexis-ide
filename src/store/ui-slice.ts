import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';

export const VOICE_REPLY_KEY = 'codexis.voiceReply';
export const LEGACY_VOICE_REPLY_KEY = 'codexis.autoRead';

const readStorage = (key: string): string | null => {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
};

function readVoiceReply(): boolean {
    const saved = readStorage(VOICE_REPLY_KEY);

    if (saved !== null) {
        return saved === 'on';
    }

    const legacySaved = readStorage(LEGACY_VOICE_REPLY_KEY);

    return legacySaved === null ? false : legacySaved === 'true';
}

type UiState = {
    isVoiceReplyOn: boolean;
    startedTerminals: string[];
};

const uiSlice = createSlice({
    name: 'ui',
    initialState: (): UiState => ({
        isVoiceReplyOn: readVoiceReply(),
        startedTerminals: [],
    }),
    reducers: {
        voiceReplySet: (state, action: PayloadAction<boolean>) => {
            state.isVoiceReplyOn = action.payload;
        },
        terminalStarted: (state, action: PayloadAction<string>) => {
            if (!state.startedTerminals.includes(action.payload)) {
                state.startedTerminals.push(action.payload);
            }
        },
        terminalForgotten: (state, action: PayloadAction<string>) => {
            state.startedTerminals = state.startedTerminals.filter(
                (id) => id !== action.payload,
            );
        },
    },
});

export const { voiceReplySet, terminalStarted, terminalForgotten } =
    uiSlice.actions;
export const uiReducer = uiSlice.reducer;
