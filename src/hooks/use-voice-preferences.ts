import { useSyncExternalStore } from 'react';
import { store } from '@/store';
import { VOICE_REPLY_KEY, voiceReplySet } from '@/store/ui-slice';

const put = (key: string, value: string) => {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // * The choice lasts until the page is closed.
    }
};

/** `on`/`off` is saved at once, so the choice holds after the app is reopened. */
export const setVoiceReply = (on: boolean) => {
    put(VOICE_REPLY_KEY, on ? 'on' : 'off');
    store.dispatch(voiceReplySet(on));
};
const isVoiceReplyOn = () => store.getState().ui.isVoiceReplyOn;

/** Voice replies: answers are read aloud as they finish and the voice effect is shown; one choice for every chat, off by default. */
export function useVoiceReply(): boolean {
    return useSyncExternalStore(store.subscribe, isVoiceReplyOn);
}

// * The chat that was last used (focused or clicked): in the chat grid only that one reads its answers aloud.
let activeChat: string | null = null;

export const markChatActive = (id: string) => {
    activeChat = id;
};
/** True when no chat was used yet (a lone chat reads) or this is the last used one. */
export const isChatActive = (id: string) =>
    activeChat === null || activeChat === id;
