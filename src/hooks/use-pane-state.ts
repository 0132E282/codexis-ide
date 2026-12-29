import { useCallback, useState } from 'react';
import { setFilesClosed } from '@/lib/files-closed';
import type { AgentCli, Subagent } from '@/lib/ide';

/** A project whose chat and viewer are open: they stay mounted (hidden) while another project is shown, so tabs, unsaved edits and the chat survive the switch. */
export type Pane = { key: string; root: string; name: string };

/** What one pane remembers for itself. */
export type PaneState = {
    /** No file and no change list open: the chat takes the room the editor would have. */
    editorVisible: boolean;
    activeFile: string | null;
    /** Counter bumped by "Cuộc trò chuyện mới". */
    newChat: number;
    /** Conversation picked in the sidebar (`n` changes on every click, so picking the same chat again opens it again). */
    picked: { id: number; n: number } | null;
    /** Conversation shown. */
    conversation: number | null;
    /** Sub-agents the AI has started in the running turn. */
    subagents: Subagent[];
    /** The chat was closed by dragging the editor columns over it. */
    chatCollapsed: boolean;
    /** The file area (tree and editor) is folded away by its header button; the chat takes the whole width. */
    filesHidden: boolean;
    /** The sub-agent picked in the sidebar (`n` changes on every pick). */
    viewSubagent: string | null;
    /** A file double-clicked in the tree, for the chat to attach (`n` changes on every click). */
    attachFile: { path: string; n: number } | null;
    /** A file the plans list asked the editor to open (`n` changes on every click). */
    openFile: { path: string; n: number } | null;
    /** A message a button of the plans list asked the chat to send (`n` changes on every click). */
    sendPrompt: { text: string; n: number } | null;
    /** Counter bumped by "Thay đổi" of the titlebar "+" menu: the viewer shows its Changes view. */
    changesShown: number;
    /** A file tab closed, kept or a folder shown from the titlebar strip (`id` changes per request). */
    closeFile: { path: string; id: number } | null;
    pinFile: { path: string; id: number } | null;
    revealFolder: { path: string; id: number } | null;
    /** A message to put in the composer without sending it (`n` changes on every click). */
    draftPrompt: { text: string; n: number } | null;
    /** Counter bumped to open the viewer's find-file dialog. */
    quickOpenRequest: number;
    /** CLI picked in the chat shown. */
    cli: AgentCli;
};

export const FRESH: PaneState = {
    chatCollapsed: false,
    filesHidden: true,
    editorVisible: false,
    activeFile: null,
    newChat: 0,
    picked: null,
    conversation: null,
    subagents: [],
    viewSubagent: null,
    attachFile: null,
    openFile: null,
    sendPrompt: null,
    changesShown: 0,
    closeFile: null,
    pinFile: null,
    revealFolder: null,
    draftPrompt: null,
    quickOpenRequest: 0,
    cli: 'claude',
};

/** The per-pane state, keyed by pane; `patchPane` changes some fields of one pane and does nothing when nothing differs. */
export function usePaneState() {
    const [paneStates, setPaneStates] = useState<Record<string, PaneState>>({});

    const patchPane = useCallback((key: string, change: Partial<PaneState>) => {
        if (change.filesHidden === false) {
            setFilesClosed(false);
        }

        setPaneStates((current) => {
            const before = current[key] ?? FRESH;
            const same = (Object.keys(change) as (keyof PaneState)[]).every(
                (field) => before[field] === change[field],
            );

            return same
                ? current
                : { ...current, [key]: { ...before, ...change } };
        });
    }, []);

    return { paneStates, patchPane };
}
