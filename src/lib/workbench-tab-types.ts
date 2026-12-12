import type { AgentCli } from '@/lib/ide';

/**
 * The tabs of the titlebar strip, one registry per project folder.
 * - Chat and terminal tabs are kept here (and saved, so they come back after a restart).
 * - Manual file tabs are the code viewer's own open files, reported by the viewer: this registry never keeps a second list of them, only their order in the strip and the paths to reopen after a restart.
 * - Auto file tabs are files the agent is changing now; they are never saved.
 */
export type ChatTab = {
    kind: 'chat';
    key: string;
    root: string;
    /** Null for a new chat that has no saved conversation yet. */
    conversation: number | null;
    title: string;
    /** The AI and model the chat's composer has picked; null until the chat was on screen once. */
    cli: AgentCli | null;
    model: string | null;
};

export type TerminalTab = {
    kind: 'terminal';
    key: string;
    root: string;
    /** "Terminal 1", "Terminal 2", … per project. */
    number: number;
};

export type FileTab = {
    kind: 'file';
    key: string;
    root: string;
    path: string;
    /** Added because the agent changed the file; closed or replaced without asking. */
    isAuto: boolean;
    /** Italic: the next preview takes its place (the viewer's preview tab, or an auto tab). */
    isPreview: boolean;
    /** The agent changed it in the current session and it was not looked at since. */
    isAgentModified: boolean;
};

export type WorkbenchTab = ChatTab | TerminalTab | FileTab;

/** Git status letter of a changed file. */
export type GitMark = 'M' | 'D' | 'A' | 'U';

export type ViewerFiles = {
    tabs: string[];
    preview: string | null;
};

export type ProjectTabs = {
    order: string[];
    chats: ChatTab[];
    terminals: TerminalTab[];
    nextTerminal: number;
    viewer: ViewerFiles;
    /** Saved paths of manual file tabs, reopened in the viewer once after a restart. */
    restoreFiles: string[];
    autoFiles: { path: string; touchedAt: number }[];
    agentModified: string[];
    active: string | null;
    gitMarks: Record<string, GitMark>;
    addedLines: number;
};

/** Most auto file tabs kept per project: a newer one replaces the oldest. */
export const MAX_AUTO_FILE_TABS = 8;

export const STORAGE_KEY = 'codexis.workbench-tabs';

export const NEW_CHAT_KEY = 'chat:new';

export const chatTabKey = (conversation: number | null) =>
    conversation === null ? NEW_CHAT_KEY : `chat:${conversation}`;

export const terminalTabKey = (number: number) => `terminal:${number}`;

export const fileTabKey = (path: string) => `file:${path}`;

export const emptyProject = (): ProjectTabs => ({
    order: [],
    chats: [],
    terminals: [],
    nextTerminal: 1,
    viewer: { tabs: [], preview: null },
    restoreFiles: [],
    autoFiles: [],
    agentModified: [],
    active: null,
    gitMarks: {},
    addedLines: 0,
});

export type SavedProject = {
    order: string[];
    chats: {
        conversation: number;
        title: string;
        cli: AgentCli | null;
        model: string | null;
    }[];
    terminals: number[];
    files: string[];
};
