import { useSyncExternalStore } from 'react';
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

type ViewerFiles = {
    tabs: string[];
    preview: string | null;
};

type ProjectTabs = {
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
const STORAGE_KEY = 'codexis.workbench-tabs';
const NEW_CHAT_KEY = 'chat:new';

export const chatTabKey = (conversation: number | null) =>
    conversation === null ? NEW_CHAT_KEY : `chat:${conversation}`;
export const terminalTabKey = (number: number) => `terminal:${number}`;
export const fileTabKey = (path: string) => `file:${path}`;

const emptyProject = (): ProjectTabs => ({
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

type SavedProject = {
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

function readSaved(): Record<string, ProjectTabs> {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(STORAGE_KEY) ?? '{}',
        );

        if (typeof parsed !== 'object' || parsed === null) {
            return {};
        }

        return Object.fromEntries(
            Object.entries(parsed as Record<string, SavedProject>).map(
                ([root, saved]) => {
                    const terminals = (saved.terminals ?? []).filter(
                        (number) => Number.isInteger(number) && number > 0,
                    );

                    return [
                        root,
                        {
                            ...emptyProject(),
                            order: (saved.order ?? []).filter(
                                (key) =>
                                    typeof key === 'string' &&
                                    !key.startsWith('chat:'),
                            ),
                            chats: [],
                            terminals: terminals.map((number) => ({
                                kind: 'terminal' as const,
                                key: terminalTabKey(number),
                                root,
                                number,
                            })),
                            nextTerminal: Math.max(0, ...terminals) + 1,
                            restoreFiles: (saved.files ?? []).filter(
                                (path) => typeof path === 'string',
                            ),
                        },
                    ];
                },
            ),
        );
    } catch {
        return {};
    }
}

let projects: Record<string, ProjectTabs> = readSaved();
const listeners = new Set<() => void>();
const allTerminalsOf = () =>
    Object.values(projects).flatMap((project) => project.terminals);
// * Kept as one array between changes, so the terminal host only draws again when a terminal comes or goes.
let allTerminals: TerminalTab[] = allTerminalsOf();

function save() {
    const saved: Record<string, SavedProject> = {};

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

function update(root: string, change: (project: ProjectTabs) => ProjectTabs) {
    const before = projects[root] ?? emptyProject();
    const after = change(before);

    if (after === before) {
        return;
    }

    projects = { ...projects, [root]: after };

    if (after.terminals !== before.terminals) {
        allTerminals = allTerminalsOf();
    }

    save();
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
};

const EMPTY = emptyProject();

/** The registry of one project (an empty one for no project). */
export function useProjectTabs(root: string | null): ProjectTabs {
    return useSyncExternalStore(subscribe, () =>
        root === null ? EMPTY : (projects[root] ?? EMPTY),
    );
}

/** Every terminal tab of every project: their shells live as long as their tabs, whichever project is shown. */
export const useAllTerminalTabs = (): TerminalTab[] =>
    useSyncExternalStore(subscribe, () => allTerminals);

export const getProjectTabs = (root: string): ProjectTabs =>
    projects[root] ?? EMPTY;

/** The tabs of a project in strip order: saved order first, anything new after it. */
export function listTabs(project: ProjectTabs, root: string): WorkbenchTab[] {
    const files: FileTab[] = [
        ...project.viewer.tabs.map((path) => ({
            path,
            isAuto: false,
            isPreview: project.viewer.preview === path,
        })),
        ...project.autoFiles
            .filter((file) => !project.viewer.tabs.includes(file.path))
            .map((file) => ({
                path: file.path,
                isAuto: true,
                isPreview: true,
            })),
    ].map((file) => ({
        kind: 'file',
        key: fileTabKey(file.path),
        root,
        ...file,
        isAgentModified: project.agentModified.includes(file.path),
    }));
    const all: WorkbenchTab[] = [
        ...project.chats,
        ...project.terminals,
        ...files,
    ];
    const byKey = new Map(all.map((tab) => [tab.key, tab]));
    const ordered = project.order.flatMap((key) => {
        const tab = byKey.get(key);

        return tab === undefined ? [] : [tab];
    });

    return [
        ...ordered,
        ...all.filter((tab) => !project.order.includes(tab.key)),
    ];
}

const withOrderOf = (project: ProjectTabs, root: string) =>
    listTabs(project, root).map((tab) => tab.key);

/** A chat on screen gets its tab (a new chat's tab takes its conversation once it is saved). */
export function ensureChatTab(
    root: string,
    conversation: number | null,
    title: string,
) {
    update(root, (project) => {
        const key = chatTabKey(conversation);
        const existing = project.chats.find((chat) => chat.key === key);
        const fresh = project.chats.find((chat) => chat.key === NEW_CHAT_KEY);
        // * The pane holds one chat: an empty chat it moves away from (new, nothing said yet) has nothing to come back to, so its tab goes.
        const left = project.chats.find(
            (chat) =>
                chat.key === project.active &&
                chat.key !== key &&
                chat.key !== NEW_CHAT_KEY &&
                chat.title === '',
        );

        if (left !== undefined) {
            project = {
                ...project,
                chats: project.chats.filter((chat) => chat !== left),
                order: project.order.filter((item) => item !== left.key),
            };
        }

        if (
            existing !== undefined &&
            fresh !== undefined &&
            key !== NEW_CHAT_KEY
        ) {
            return {
                ...project,
                chats: project.chats
                    .filter((chat) => chat !== fresh)
                    .map((chat) =>
                        chat === existing && title !== ''
                            ? { ...chat, title }
                            : chat,
                    ),
                order: project.order.filter((item) => item !== NEW_CHAT_KEY),
                active: project.active === NEW_CHAT_KEY ? key : project.active,
            };
        }

        if (existing !== undefined) {
            return (existing.title === title || title === '') &&
                left === undefined
                ? project
                : {
                      ...project,
                      chats: project.chats.map((chat) =>
                          chat === existing ? { ...chat, title } : chat,
                      ),
                  };
        }

        const picked = lastSelections.get(`${root}\n${key}`);

        // * The new chat was saved: its tab keeps its place under the real id.
        if (fresh !== undefined && conversation !== null) {
            return {
                ...project,
                chats: project.chats.map((chat) =>
                    chat === fresh
                        ? {
                              ...chat,
                              key,
                              conversation,
                              title,
                              cli: picked?.cli ?? chat.cli,
                              model: picked?.model ?? chat.model,
                          }
                        : chat,
                ),
                order: project.order.map((item) =>
                    item === NEW_CHAT_KEY ? key : item,
                ),
                active: project.active === NEW_CHAT_KEY ? key : project.active,
            };
        }

        return {
            ...project,
            chats: [
                ...project.chats,
                {
                    kind: 'chat',
                    key,
                    root,
                    conversation,
                    title,
                    cli: picked?.cli ?? null,
                    model: picked?.model ?? null,
                },
            ],
        };
    });
}

// * The AI and model each chat's composer reported, kept for a tab made after the report.
const lastSelections = new Map<
    string,
    { cli: AgentCli; model: string | null }
>();

const selectionStorageKey = (root: string, conversation: number) =>
    `codexis.chat.selection:${JSON.stringify([root, conversation])}`;

export function getChatSelection(root: string, conversation: number | null) {
    const saved = lastSelections.get(`${root}\n${chatTabKey(conversation)}`);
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
    const chat = projects[root]?.chats.find(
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
    lastSelections.set(`${root}\n${chatTabKey(conversation)}`, { cli, model });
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
    update(root, (project) => {
        const key = chatTabKey(conversation);
        const chat = project.chats.find((item) => item.key === key);

        return chat === undefined || (chat.cli === cli && chat.model === model)
            ? project
            : {
                  ...project,
                  chats: project.chats.map((item) =>
                      item === chat ? { ...item, cli, model } : item,
                  ),
              };
    });
}

/** A new terminal tab of the project; returns its key. */
export function addTerminalTab(root: string): string {
    const number = (projects[root] ?? EMPTY).nextTerminal;
    const key = terminalTabKey(number);

    update(root, (project) => ({
        ...project,
        terminals: [
            ...project.terminals,
            { kind: 'terminal', key, root, number },
        ],
        nextTerminal: number + 1,
        active: key,
    }));

    return key;
}

export function setActiveTab(root: string, key: string | null) {
    update(root, (project) =>
        project.active === key
            ? project
            : {
                  ...project,
                  active: key,
                  // * A changed file that was looked at loses its dot.
                  agentModified:
                      key === null
                          ? project.agentModified
                          : project.agentModified.filter(
                                (path) => fileTabKey(path) !== key,
                            ),
              },
    );
}

/** Takes a chat or terminal tab out of the strip (the chat itself stays; a terminal's shell ends with its tab). */
export function removeTab(root: string, key: string) {
    update(root, (project) => ({
        ...project,
        chats: project.chats.filter((chat) => chat.key !== key),
        terminals: project.terminals.filter((item) => item.key !== key),
        autoFiles: project.autoFiles.filter(
            (file) => fileTabKey(file.path) !== key,
        ),
        order: project.order.filter((item) => item !== key),
        active: project.active === key ? null : project.active,
    }));
}

/** Moves a tab before another one (null: to the end). */
export function moveTab(root: string, key: string, before: string | null) {
    update(root, (project) => {
        const order = withOrderOf(project, root).filter((item) => item !== key);
        const index = before === null ? -1 : order.indexOf(before);

        order.splice(index === -1 ? order.length : index, 0, key);

        return { ...project, order };
    });
}

/** The code viewer's open files and its preview tab, as the viewer has them now. */
export function reportViewerFiles(
    root: string,
    tabs: string[],
    preview: string | null,
) {
    update(root, (project) =>
        project.viewer.preview === preview &&
        project.viewer.tabs.length === tabs.length &&
        project.viewer.tabs.every((path, index) => path === tabs[index])
            ? project
            : {
                  ...project,
                  viewer: { tabs, preview },
                  // * A file opened by hand is no longer an auto tab.
                  autoFiles: project.autoFiles.filter(
                      (file) => !tabs.includes(file.path),
                  ),
              },
    );
}

/** The file tabs the viewer of a project reported last: a viewer that is mounted again for the same project opens them again. */
export function viewerFilesOf(root: string): string[] {
    return (projects[root] ?? EMPTY).viewer.tabs;
}

/** The saved file tabs were handed to the viewer: they are not reopened again. */
export function takeRestoreFiles(root: string): string[] {
    const files = (projects[root] ?? EMPTY).restoreFiles;

    if (files.length > 0) {
        update(root, (project) => ({ ...project, restoreFiles: [] }));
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

    update(root, (project) =>
        project.addedLines === addedLines &&
        JSON.stringify(project.gitMarks) === JSON.stringify(gitMarks)
            ? project
            : { ...project, gitMarks, addedLines },
    );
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

    update(root, (project) => {
        const agentModified = project.agentModified.includes(relative)
            ? project.agentModified
            : [...project.agentModified, relative];

        if (project.viewer.tabs.includes(relative)) {
            return { ...project, agentModified };
        }

        const autoFiles = [
            ...project.autoFiles.filter((file) => file.path !== relative),
            { path: relative, touchedAt: Date.now() },
        ]
            .sort((first, second) => second.touchedAt - first.touchedAt)
            .slice(0, MAX_AUTO_FILE_TABS);

        return { ...project, autoFiles, agentModified };
    });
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
