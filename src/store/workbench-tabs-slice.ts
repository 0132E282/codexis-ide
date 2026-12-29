import { createSlice, original } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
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

export function readSaved(): Record<string, ProjectTabs> {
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

type Selection = { cli: AgentCli; model: string | null };

export type WorkbenchTabsState = {
    projects: Record<string, ProjectTabs>;
    selections: Record<string, Selection>;
};

export const EMPTY_PROJECT = emptyProject();

const selectionKey = (root: string, key: string) => `${root}\n${key}`;

function changeProject(
    state: WorkbenchTabsState,
    root: string,
    change: (project: ProjectTabs) => ProjectTabs,
): WorkbenchTabsState | undefined {
    const base = original(state) ?? state;
    const before = base.projects[root] ?? emptyProject();
    const after = change(before);

    return after === before
        ? undefined
        : { ...base, projects: { ...base.projects, [root]: after } };
}

const workbenchTabsSlice = createSlice({
    name: 'workbenchTabs',
    initialState: (): WorkbenchTabsState => ({
        projects: readSaved(),
        selections: {},
    }),
    reducers: {
        chatTabEnsured: (
            state,
            action: PayloadAction<{
                root: string;
                conversation: number | null;
                title: string;
            }>,
        ) => {
            const { root, conversation, title } = action.payload;
            const selections = (original(state) ?? state).selections;

            return changeProject(state, root, (project) => {
                const key = chatTabKey(conversation);
                const existing = project.chats.find((chat) => chat.key === key);
                const fresh = project.chats.find(
                    (chat) => chat.key === NEW_CHAT_KEY,
                );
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
                        order: project.order.filter(
                            (item) => item !== left.key,
                        ),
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
                        order: project.order.filter(
                            (item) => item !== NEW_CHAT_KEY,
                        ),
                        active:
                            project.active === NEW_CHAT_KEY
                                ? key
                                : project.active,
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

                const picked = selections[selectionKey(root, key)];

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
                        active:
                            project.active === NEW_CHAT_KEY
                                ? key
                                : project.active,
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
        },
        chatSelectionSet: (
            state,
            action: PayloadAction<{
                root: string;
                conversation: number | null;
                cli: AgentCli;
                model: string | null;
            }>,
        ) => {
            const { root, conversation, cli, model } = action.payload;
            const key = chatTabKey(conversation);

            state.selections[selectionKey(root, key)] = { cli, model };

            const base = original(state) ?? state;
            const before = base.projects[root] ?? emptyProject();
            const chat = before.chats.find((item) => item.key === key);

            if (
                chat !== undefined &&
                !(chat.cli === cli && chat.model === model)
            ) {
                state.projects[root] = {
                    ...before,
                    chats: before.chats.map((item) =>
                        item === chat ? { ...item, cli, model } : item,
                    ),
                };
            }
        },
        terminalAdded: (state, action: PayloadAction<{ root: string }>) => {
            const { root } = action.payload;

            return changeProject(state, root, (project) => {
                const number = project.nextTerminal;
                const key = terminalTabKey(number);

                return {
                    ...project,
                    terminals: [
                        ...project.terminals,
                        { kind: 'terminal', key, root, number },
                    ],
                    nextTerminal: number + 1,
                    active: key,
                };
            });
        },
        activeTabSet: (
            state,
            action: PayloadAction<{ root: string; key: string | null }>,
        ) => {
            const { root, key } = action.payload;

            return changeProject(state, root, (project) =>
                project.active === key
                    ? project
                    : {
                          ...project,
                          active: key,
                          agentModified:
                              key === null
                                  ? project.agentModified
                                  : project.agentModified.filter(
                                        (path) => fileTabKey(path) !== key,
                                    ),
                      },
            );
        },
        tabRemoved: (
            state,
            action: PayloadAction<{ root: string; key: string }>,
        ) => {
            const { root, key } = action.payload;

            return changeProject(state, root, (project) => ({
                ...project,
                chats: project.chats.filter((chat) => chat.key !== key),
                terminals: project.terminals.filter((item) => item.key !== key),
                autoFiles: project.autoFiles.filter(
                    (file) => fileTabKey(file.path) !== key,
                ),
                order: project.order.filter((item) => item !== key),
                active: project.active === key ? null : project.active,
            }));
        },
        tabMoved: (
            state,
            action: PayloadAction<{
                root: string;
                key: string;
                before: string | null;
            }>,
        ) => {
            const { root, key, before } = action.payload;

            return changeProject(state, root, (project) => {
                const order = withOrderOf(project, root).filter(
                    (item) => item !== key,
                );
                const index = before === null ? -1 : order.indexOf(before);

                order.splice(index === -1 ? order.length : index, 0, key);

                return { ...project, order };
            });
        },
        viewerFilesReported: (
            state,
            action: PayloadAction<{
                root: string;
                tabs: string[];
                preview: string | null;
            }>,
        ) => {
            const { root, tabs, preview } = action.payload;

            return changeProject(state, root, (project) =>
                project.viewer.preview === preview &&
                project.viewer.tabs.length === tabs.length &&
                project.viewer.tabs.every((path, index) => path === tabs[index])
                    ? project
                    : {
                          ...project,
                          viewer: { tabs, preview },
                          autoFiles: project.autoFiles.filter(
                              (file) => !tabs.includes(file.path),
                          ),
                      },
            );
        },
        viewerFileRemoved: (
            state,
            action: PayloadAction<{ root: string; path: string }>,
        ) => {
            const { root, path: closed } = action.payload;
            const key = fileTabKey(closed);

            return changeProject(state, root, (project) =>
                !project.viewer.tabs.includes(closed) &&
                !project.restoreFiles.includes(closed)
                    ? project
                    : {
                          ...project,
                          viewer: {
                              tabs: project.viewer.tabs.filter(
                                  (path) => path !== closed,
                              ),
                              preview:
                                  project.viewer.preview === closed
                                      ? null
                                      : project.viewer.preview,
                          },
                          restoreFiles: project.restoreFiles.filter(
                              (path) => path !== closed,
                          ),
                          order: project.order.filter((item) => item !== key),
                          active:
                              project.active === key ? null : project.active,
                      },
            );
        },
        restoreFilesTaken: (state, action: PayloadAction<{ root: string }>) =>
            changeProject(state, action.payload.root, (project) =>
                project.restoreFiles.length === 0
                    ? project
                    : { ...project, restoreFiles: [] },
            ),
        gitChangesReported: (
            state,
            action: PayloadAction<{
                root: string;
                gitMarks: Record<string, GitMark>;
                addedLines: number;
            }>,
        ) => {
            const { root, gitMarks, addedLines } = action.payload;

            return changeProject(state, root, (project) =>
                project.addedLines === addedLines &&
                JSON.stringify(project.gitMarks) === JSON.stringify(gitMarks)
                    ? project
                    : { ...project, gitMarks, addedLines },
            );
        },
        agentFileEdited: (
            state,
            action: PayloadAction<{
                root: string;
                path: string;
                touchedAt: number;
            }>,
        ) => {
            const { root, path: relative, touchedAt } = action.payload;

            return changeProject(state, root, (project) => {
                const agentModified = project.agentModified.includes(relative)
                    ? project.agentModified
                    : [...project.agentModified, relative];

                if (project.viewer.tabs.includes(relative)) {
                    return { ...project, agentModified };
                }

                const autoFiles = [
                    ...project.autoFiles.filter(
                        (file) => file.path !== relative,
                    ),
                    { path: relative, touchedAt },
                ]
                    .sort((first, second) => second.touchedAt - first.touchedAt)
                    .slice(0, MAX_AUTO_FILE_TABS);

                return { ...project, autoFiles, agentModified };
            });
        },
    },
});

export const {
    chatTabEnsured,
    chatSelectionSet,
    terminalAdded,
    activeTabSet,
    tabRemoved,
    tabMoved,
    viewerFilesReported,
    viewerFileRemoved,
    restoreFilesTaken,
    gitChangesReported,
    agentFileEdited,
} = workbenchTabsSlice.actions;
export const workbenchTabsReducer = workbenchTabsSlice.reducer;
