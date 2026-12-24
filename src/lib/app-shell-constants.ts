import type { GridMember } from '@/lib/ide';

export const ONBOARDING_COMPLETED_STORAGE_KEY = 'codexis.onboarding.completed';

export function shouldShowOnboarding() {
    try {
        return (
            localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY) !== 'true'
        );
    } catch {
        return true;
    }
}

// * The sidebar is either this wide or folded away; only the edge button changes it.
export const SIDEBAR_OPEN_WIDTH = 224;
export const SIDEBAR_MIN_WIDTH = 120;

// * The start screen shows no chat: a drop there fills the screen.
export const NO_PANES: GridMember[] = [];

// * Requests to the editor (close, keep, reveal) carry a new id each, so the same file asked twice is acted on twice.
let requestCounter = 0;
export const nextRequestId = () => ++requestCounter;
// * The pane id of a new chat not saved yet (conversation ids start at 1, tab panes are negative).
export const NEW_CHAT_PANE = 0;
