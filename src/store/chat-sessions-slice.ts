import { createAction } from '@reduxjs/toolkit';
import type { ContextUsage } from '@/components/shell/chat/turn-events';
import type { Turn } from '@/components/shell/chat/turn';
import type { Subagent } from '@/lib/ide';

export type SessionSnapshot = {
    turns: Turn[];
    subagents: Subagent[];
    context: ContextUsage | null;
};

export type ChatSessionsState = {
    snapshots: Record<string, SessionSnapshot>;
};

export const EMPTY_SNAPSHOT: SessionSnapshot = {
    turns: [],
    subagents: [],
    context: null,
};

export const snapshotPublished = createAction<{
    id: string;
    snapshot: SessionSnapshot;
}>('chatSessions/snapshotPublished');

export function chatSessionsReducer(
    state: ChatSessionsState = { snapshots: {} },
    action: { type: string },
): ChatSessionsState {
    if (snapshotPublished.match(action)) {
        return {
            snapshots: {
                ...state.snapshots,
                [action.payload.id]: action.payload.snapshot,
            },
        };
    }

    return state;
}
