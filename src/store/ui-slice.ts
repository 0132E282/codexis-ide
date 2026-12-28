import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { readAgentModes } from '@/lib/agent-modes';
import type { AgentCli } from '@/lib/ide';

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
    agentModes: Record<AgentCli, string>;
    startedTerminals: string[];
};

const uiSlice = createSlice({
    name: 'ui',
    initialState: (): UiState => ({
        isVoiceReplyOn: readVoiceReply(),
        agentModes: readAgentModes(),
        startedTerminals: [],
    }),
    reducers: {
        voiceReplySet: (state, action: PayloadAction<boolean>) => {
            state.isVoiceReplyOn = action.payload;
        },
        agentModesSet: (
            state,
            action: PayloadAction<Record<AgentCli, string>>,
        ) => {
            state.agentModes = action.payload;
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

export const {
    voiceReplySet,
    agentModesSet,
    terminalStarted,
    terminalForgotten,
} = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
