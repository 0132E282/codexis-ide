import { useSyncExternalStore } from 'react';
import type { AgentCli } from '@/lib/ide';
import { store } from '@/store';
import {
    NEW_CHAT_KEY,
    STORAGE_KEY,
    EMPTY_PROJECT,
    activeTabSet,
    agentFileEdited,
    chatSelectionSet,
    chatTabEnsured,
    chatTabKey,
    fileTabKey,
    gitChangesReported,
    restoreFilesTaken,
    tabMoved,
    tabRemoved,
    terminalAdded,
    terminalTabKey,
    viewerFileRemoved,
    viewerFilesReported,
} from '@/store/workbench-tabs-slice';
import type {
    GitMark,
    ProjectTabs,
    SavedProject,
    TerminalTab,
} from '@/store/workbench-tabs-slice';

export {
    MAX_AUTO_FILE_TABS,
    chatTabKey,
    fileTabKey,
    listTabs,
    terminalTabKey,
} from '@/store/workbench-tabs-slice';
export type {
    ChatTab,
    FileTab,
    GitMark,
    TerminalTab,
    WorkbenchTab,
} from '@/store/workbench-tabs-slice';

const readProjects = () => store.getState().workbenchTabs.projects;

function save() {
    const saved: Record<string, SavedProject> = {};
    const projects = readProjects();

    for (const [root, project] of Object.entries(projects)) {
        const files =
            project.viewer.tabs.length > 0
                ? project.viewer.tabs
                : project.restoreFiles;

        saved[root] = {
            order: project.order.filter(
                (key) =>
                    key !== NEW_CHAT_KEY &&
                    !project.autoFiles.some(
                        (file) =>
                            fileTabKey(file.path) === key &&
                            !files.includes(file.path),
                    ),
            ),
            chats: project.chats.flatMap((chat) =>
                chat.conversation === null
                    ? []
                    : [
                          {
                              conversation: chat.conversation,
                              title: chat.title,
                              cli: chat.cli,
                              model: chat.model,
                          },
                      ],
            ),
            terminals: project.terminals.map((terminal) => terminal.number),
            files,
        };
    }

    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
        // * Storage full or blocked: the tabs still work for this run.
    }
}

let savedProjects = readProjects();

store.subscribe(() => {
    const projects = readProjects();

    if (projects !== savedProjects) {
        savedProjects = projects;
        save();
    }
});

const subscribe = store.subscribe;

/** The registry of one project (an empty one for no project). */
export function useProjectTabs(root: string | null): ProjectTabs {
    return useSyncExternalStore(subscribe, () =>
        root === null ? EMPTY_PROJECT : (readProjects()[root] ?? EMPTY_PROJECT),
    );
}

let terminalSources: TerminalTab[][] = [];
let allTerminals: TerminalTab[] = [];

// * Kept as one array between changes, so the terminal host only draws again when a terminal comes or goes.
function getAllTerminals(): TerminalTab[] {
    const sources = Object.values(readProjects()).map(
        (project) => project.terminals,
    );

    if (
        sources.length !== terminalSources.length ||
        sources.some((terminals, index) => terminals !== terminalSources[index])
    ) {
        terminalSources = sources;
        allTerminals = sources.flat();
    }

    return allTerminals;
}

/** Every terminal tab of every project: their shells live as long as their tabs, whichever project is shown. */
export const useAllTerminalTabs = (): TerminalTab[] =>
    useSyncExternalStore(subscribe, getAllTerminals);

export const getProjectTabs = (root: string): ProjectTabs =>
    readProjects()[root] ?? EMPTY_PROJECT;

/** A chat on screen gets its tab (a new chat's tab takes its conversation once it is saved). */
export function ensureChatTab(
    root: string,
    conversation: number | null,
    title: string,
) {
    store.dispatch(chatTabEnsured({ root, conversation, title }));
}

const selectionStorageKey = (root: string, conversation: number) =>
    `codexis.chat.selection:${JSON.stringify([root, conversation])}`;

export function getChatSelection(root: string, conversation: number | null) {
    const saved =
        store.getState().workbenchTabs.selections[
            `${root}\n${chatTabKey(conversation)}`
        ];
    if (saved) return saved;
    if (conversation !== null) {
        try {
            const stored: unknown = JSON.parse(
                localStorage.getItem(selectionStorageKey(root, conversation)) ??
                    'null',
            );
            if (
                typeof stored === 'object' &&
                stored !== null &&
                'cli' in stored &&
                'model' in stored
            ) {
                const { cli, model } = stored as {
                    cli: unknown;
                    model: unknown;
                };
                if (
                    [
                        'claude',
                        'codex',
                        'ollama',
                        'antigravity',
                        'openclaw',
                    ].includes(String(cli)) &&
                    (typeof model === 'string' || model === null)
                ) {
                    return { cli: cli as AgentCli, model };
                }
            }
        } catch {
            // Storage is optional; the in-memory selection remains available.
        }
    }
    const chat = readProjects()[root]?.chats.find(
        (item) => item.conversation === conversation,
    );
    return chat?.cli ? { cli: chat.cli, model: chat.model } : undefined;
}

/** The composer of a chat picked another AI or model: its tab's label follows. */
export function setChatSelection(
    root: string,
    conversation: number | null,
    cli: AgentCli,
    model: string | null,
) {
    if (conversation !== null) {
        try {
            localStorage.setItem(
                selectionStorageKey(root, conversation),
                JSON.stringify({ cli, model }),
            );
        } catch {
            // The current session still keeps its selection in memory.
        }
    }

    store.dispatch(chatSelectionSet({ root, conversation, cli, model }));
}

/** A new terminal tab of the project; returns its key. */
export function addTerminalTab(root: string): string {
    const key = terminalTabKey(getProjectTabs(root).nextTerminal);

    store.dispatch(terminalAdded({ root }));

    return key;
}

export function setActiveTab(root: string, key: string | null) {
    store.dispatch(activeTabSet({ root, key }));
}

/** Takes a chat or terminal tab out of the strip (the chat itself stays; a terminal's shell ends with its tab). */
export function removeTab(root: string, key: string) {
    store.dispatch(tabRemoved({ root, key }));
}

/** Moves a tab before another one (null: to the end). */
export function moveTab(root: string, key: string, before: string | null) {
    store.dispatch(tabMoved({ root, key, before }));
}

/** The code viewer's open files and its preview tab, as the viewer has them now. */
export function reportViewerFiles(
    root: string,
    tabs: string[],
    preview: string | null,
) {
    store.dispatch(viewerFilesReported({ root, tabs, preview }));
}

export function removeViewerFile(root: string, path: string) {
    store.dispatch(viewerFileRemoved({ root, path }));
}

/** The file tabs the viewer of a project reported last: a viewer that is mounted again for the same project opens them again. */
export function viewerFilesOf(root: string): string[] {
    return getProjectTabs(root).viewer.tabs;
}

/** The saved file tabs were handed to the viewer: they are not reopened again. */
export function takeRestoreFiles(root: string): string[] {
    const files = getProjectTabs(root).restoreFiles;

    if (files.length > 0) {
        store.dispatch(restoreFilesTaken({ root }));
    }

    return files;
}

/** Git status of the project's changed files and the lines they add, from the viewer's own list of changes. */
export function reportGitChanges(
    root: string,
    files: { path: string; status: string; added: number | null }[],
) {
    const gitMarks: Record<string, GitMark> = {};
    let addedLines = 0;

    for (const file of files) {
        const status = file.status.trim().charAt(0);

        gitMarks[file.path] =
            status === 'D'
                ? 'D'
                : status === 'A'
                  ? 'A'
                  : status === '?' || status === 'U'
                    ? 'U'
                    : 'M';
        addedLines += file.added ?? 0;
    }

    store.dispatch(gitChangesReported({ root, gitMarks, addedLines }));
}

/** The path inside the project: the agent may report it absolute. */
export function relativePath(root: string, path: string): string {
    const prefix = root.endsWith('/') ? root : `${root}/`;

    return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** The agent is changing a file: an open tab gets the dot, otherwise an auto tab is added (the oldest auto tab gives way past the limit). */
export function noteAgentFileEdit(root: string, path: string) {
    const relative = relativePath(root, path.trim());

    if (relative === '' || relative.startsWith('/')) {
        return;
    }

    store.dispatch(
        agentFileEdited({ root, path: relative, touchedAt: Date.now() }),
    );
}

/**
 * Split panes are keyed by a number: a chat's conversation id, or (for a terminal or file tab) a negative id given out here for the run.
 */
const paneIds = new Map<string, number>();
const paneTabs = new Map<number, { root: string; key: string }>();
let nextPaneId = -2;

export function paneIdOfTab(root: string, key: string): number {
    const id = `${root}\n${key}`;
    let pane = paneIds.get(id);

    if (pane === undefined) {
        pane = nextPaneId--;
        paneIds.set(id, pane);
        paneTabs.set(pane, { root, key });
    }

    return pane;
}

/** The terminal or file tab a negative pane id stands for. */
export const tabOfPane = (pane: number) => paneTabs.get(pane) ?? null;

export const isTabPane = (pane: number) => pane < -1;
