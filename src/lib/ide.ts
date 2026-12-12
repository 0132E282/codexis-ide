import { t } from '@/lib/i18n';
import { invoke } from '@/lib/invoke';
import { emit, listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
    type AgentCli,
    type AgentEvent,
    type BottomWindowAction,
    type ChangedFile,
    type ChatConversation,
    type ChatHistory,
    type ChatTurnRecord,
    type FileContent,
    type GitBlameLine,
    type GitBranchCompare,
    type GitBranchesInfo,
    type GitCommit,
    type GitCommitFile,
    type GitFileDiff,
    type GridMember,
    type GridTile,
    type LintMessage,
    type NewProject,
    type PlanDocDetail,
    type PlanDocsList,
    type Project,
    type ProjectInfo,
    type RemoteInfo,
} from './ide-types';

export const ide = {
    windowButtonsVisible: (visible: boolean) =>
        invoke<void>('window_buttons_visible', { visible }),
    windowIsFullscreen: () => invoke<boolean>('window_is_fullscreen'),
    info: () => invoke<ProjectInfo>('workspace_info'),
    tree: (root?: string) =>
        invoke<{ paths: string[]; truncated: boolean }>('workspace_tree', {
            root,
        }),
    /** What lies directly in one folder: files as `dir/name`, sub-folders as `dir/name/`. */
    listDirectory: (path: string, root?: string) =>
        invoke<string[]>('workspace_list_directory', { path, root }),
    read: (path: string, root?: string) =>
        invoke<FileContent>('workspace_read', { path, root }),
    /** The ESLint problems of `content` as the project's own ESLint finds them (none when it cannot be checked). */
    lintCode: (path: string, content: string, root?: string) =>
        invoke<LintMessage[]>('lint_code', { path, content, root }),
    write: (
        path: string,
        content: string,
        expectedHash: string | null,
        root?: string,
    ) =>
        invoke<string>('workspace_write', {
            path,
            content,
            expectedHash,
            root,
        }),
    /** Creates an empty file or folder named `name` inside `folder` (empty: the project root); resolves to the new path. */
    workspaceCreate: (
        folder: string,
        name: string,
        isFolder: boolean,
        root?: string,
    ) => invoke<string>('workspace_create', { root, folder, name, isFolder }),
    /** The models the CLI really offers to this account; empty when it keeps no list. */
    agentModels: (cli: AgentCli) =>
        invoke<{ value: string; label: string }[]>('agent_models', { cli }),
    /** Copies files and folders from outside the project (by full path) into `folder` (empty: the project root); resolves to their new paths. */
    workspaceImport: (folder: string, paths: string[], root?: string) =>
        invoke<string[]>('workspace_import', { root, folder, paths }),
    /** Copies a file or folder into `folder` (empty: the project root) under a free name (`a copy.txt`); resolves to the new path. */
    workspaceCopy: (path: string, folder: string, root?: string) =>
        invoke<string>('workspace_copy', { root, path, folder }),
    /** Deletes a file or a folder (with everything in it) for good; a link is only unlinked. */
    workspaceDelete: (path: string, root?: string) =>
        invoke<void>('workspace_delete', { root, path }),
    projects: () =>
        invoke<{ projects: Project[]; selected: string | null }>(
            'projects_list',
        ),
    addProject: (project: NewProject) =>
        invoke<Project>('projects_add', { project }),
    removeProject: (id: string) => invoke<void>('projects_remove', { id }),
    /** Switches the open workspace to the project's first folder. */
    selectProject: (id: string) =>
        invoke<ProjectInfo>('projects_select', { id }),
    openInVscode: (path?: string, line?: number, root?: string) =>
        invoke<void>('open_in_vscode', { path, line, root }),
    /** Starts the server the phone app connects to (or returns the running one); its address and token go into the QR code. */
    remoteStart: () => invoke<RemoteInfo>('remote_start'),
    /** Stops that server: every phone is dropped and the token stops working. */
    remoteStop: () => invoke<void>('remote_stop'),
    /** Opens a shell in the project folder; its output arrives through `onTerminalData`. */
    terminalOpen: (id: string, columns: number, rows: number, root?: string) =>
        invoke<void>('terminal_open', { id, columns, rows, root }),
    terminalWrite: (id: string, data: string) =>
        invoke<void>('terminal_write', { id, data }),
    terminalResize: (id: string, columns: number, rows: number) =>
        invoke<void>('terminal_resize', { id, columns, rows }),
    terminalClose: (id: string) => invoke<void>('terminal_close', { id }),
    /** Opens the code side of the project folder (files, editor, terminal) in a window of its own (an open one is brought to the front); with `roots` (two or more) the projects of a group share the one window. Resolves to the folder(s) as the backend holds them, one per line, which `onCodeWindowClosed` reports back. */
    projectCodeWindowOpen: (root?: string, roots?: string[]) =>
        invoke<string>('project_code_window_open', { root, roots }),
    /** Opens the separate operating-system window that holds the whole bottom panel on `tab` (an open one is brought to the front). */
    terminalWindowOpen: (root?: string, tab?: string, sessions?: string[]) =>
        invoke<void>('terminal_window_open', { root, tab, sessions }),
    /** What a shell printed lately, and how many bytes it has printed in all (the `end` of a `terminal-data` event tells which chunks the snapshot already holds). */
    terminalSnapshot: (id: string) =>
        invoke<{ data: string; end: number }>('terminal_snapshot', { id }),
    /** The project folder the separate terminal window that asks was opened for. */
    terminalWindowRoot: () => invoke<string | null>('terminal_window_root'),
    /** Starts one chat turn; the answer arrives through `onAgentEvent`, tagged with `runId`. */
    agentSend: (
        runId: string,
        cli: AgentCli,
        prompt: string,
        session: string | null,
        /** Model for `--model` / `-m`; null keeps the CLI's own default. */
        model: string | null,
        /** Selected CLI's execution mode; null keeps its own settings. */
        mode: string | null,
        /** Switches on the Claude CLI's experimental agent teams for this turn. */
        agentTeam: boolean,
        /** Folder of the project the turn runs in (its `root`). */
        root?: string,
        /** Folders of more saved projects the AI may also work in during this turn. */
        extraRoots?: string[],
        /** Runs the turn in a git worktree of this name (own branch, project untouched). */
        worktree?: string,
        /** Resumes the session into a new one (Claude's `--fork-session`): for a turn that starts while another still runs on the same session. */
        fork = false,
        profile?: number,
    ) =>
        invoke<void>('agent_send', {
            profile,
            fork,
            runId,
            cli,
            prompt,
            session,
            model,
            mode,
            agentTeam,
            root,
            extraRoots,
            worktree,
        }),
    /** Files with uncommitted changes in the workspace (empty when it is not a git repository). */
    localChanges: async (root?: string) =>
        (
            await invoke<{ git: boolean; files: ChangedFile[] }>(
                'local_changes',
                { root },
            )
        ).files,
    /** Commits of a branch, newest first (the current branch when `branch` is null); `limit` is 1 to 200. Rejects with `git.not_repository` outside a repository. */
    gitLog: (
        branch: string | null,
        limit: number,
        skip: number,
        root?: string,
    ) => invoke<GitCommit[]>('git_log', { root, branch, limit, skip }),
    /** Files one commit changed. */
    gitCommitFiles: (hash: string, root?: string) =>
        invoke<GitCommitFile[]>('git_commit_files', { root, hash }),
    /** Diff of one file in one commit (at most 512 KiB). */
    gitCommitFileDiff: (hash: string, path: string, root?: string) =>
        invoke<GitFileDiff>('git_commit_file_diff', { root, hash, path }),
    /** Commits that touched a file, renames followed. */
    gitFileHistory: (
        path: string,
        limit: number,
        skip: number,
        root?: string,
    ) => invoke<GitCommit[]>('git_file_history', { root, path, limit, skip }),
    /** Per-line blame of a file as it is on disk. */
    gitBlame: (path: string, root?: string) =>
        invoke<GitBlameLine[]>('git_blame', { root, path }),
    /** Current, local and remote branches (`git` false outside a repository). */
    gitBranchesInfo: (root?: string) =>
        invoke<GitBranchesInfo>('git_branches_info', { root }),
    /** How far `head` is ahead of and behind `base`. */
    gitBranchCompare: (base: string, head: string, root?: string) =>
        invoke<GitBranchCompare>('git_branch_compare', { root, base, head }),
    /** Switches to a local branch; resolves to the branch now checked out. */
    gitCheckout: (branch: string, root?: string) =>
        invoke<string>('git_checkout', { root, branch }),
    /** Merges a branch into the current one (a conflict is cancelled); resolves to the current branch. */
    gitMerge: (branch: string, root?: string) =>
        invoke<string>('git_merge', { root, branch }),
    /** Fast-forward pull of the current branch; resolves to the current branch. */
    gitPull: (root?: string) => invoke<string>('git_pull', { root }),
    /** Commits of the current branch that no remote has yet, newest first. */
    gitOutgoing: (root?: string) =>
        invoke<GitCommit[]>('git_outgoing', { root }),
    /** Pushes the current branch (publishing it to `origin` when it has no upstream); resolves to the branch name. */
    gitPush: (root?: string) => invoke<string>('git_push', { root }),
    /** Stops a running turn: the CLI is ended and the turn finishes with what it had. */
    agentStop: (runId: string) => invoke<void>('agent_stop', { runId }),
    /** Answers a permission question of a running turn ("Hỏi từng việc"): `allow` lets the tool run with `input`, otherwise it is denied. */
    agentPermission: (
        runId: string,
        requestId: string,
        allow: boolean,
        input: unknown,
    ) => invoke<void>('agent_permission', { runId, requestId, allow, input }),
    /** Saves a pasted image or file in the app cache; resolves to the path to put in the message as `@path`. */
    saveAttachment: async (
        file: File,
        /** A picture is also kept in the database for this project (the open one when absent) and conversation. */
        keep?: { root?: string; conversation?: number },
    ) =>
        invoke<string>(
            'attachment_save',
            new Uint8Array(await file.arrayBuffer()),
            {
                headers: {
                    'x-name': encodeURIComponent(file.name),
                    ...(keep?.root === undefined
                        ? {}
                        : { 'x-root': encodeURIComponent(keep.root) }),
                    ...(keep?.conversation === undefined
                        ? {}
                        : { 'x-conversation': String(keep.conversation) }),
                },
            },
        ),
    /** Bytes of a saved attachment (only files of the attachments folder), to show it in the chat. */
    readAttachment: (path: string) =>
        invoke<ArrayBuffer>('attachment_read', { path }),
    /** Turns of a conversation (the most recent one when none is named). */
    chatLoad: (conversation?: number, root?: string) =>
        invoke<ChatHistory>('chat_load', {
            conversation: conversation ?? null,
            root,
        }),
    /** The plan the AI wrote in a CLI session of the project: JSON of `{todos, markdown}`, or null when there is none. */
    planLoad: (session: string, root?: string) =>
        invoke<string | null>('plan_load', { session, root }),
    /** The plans written in `docs/plans/` of the project (newest first, JSON preferred over Markdown); empty when the folder is absent. */
    planDocsList: (root?: string) =>
        invoke<PlanDocsList>('plan_docs_list', { root }),
    /** One plan of `docs/plans/` in full; `path` is the `path` of its card. */
    planDocRead: (path: string, root?: string) =>
        invoke<PlanDocDetail>('plan_doc_read', { path, root }),
    /** Sets the status of one plan (`path` is the `path` of its card; `status` is `draft`, `in_progress`, `review` or `done`): the status word of the file is rewritten. */
    planDocSetStatus: (path: string, status: string, root?: string) =>
        invoke<void>('plan_doc_set_status', { path, status, root }),
    /** Deletes a finished plan (`path` is the `path` of its card) with its evidence folder; a plan that is not `done` is refused. */
    planDocDelete: (path: string, root?: string) =>
        invoke<void>('plan_doc_delete', { path, root }),
    chatList: (root?: string) =>
        invoke<ChatConversation[]>('chat_list', { root }),
    /** Starts a new conversation (the previous ones stay in the list) and resolves to its id. */
    chatNew: (workspace: string) => invoke<number>('chat_new', { workspace }),
    chatDelete: (conversation: number, root?: string) =>
        invoke<void>('chat_delete', { conversation, root }),
    /** The chats of the split screen with their tiles, across projects, in reading order (it shows from two chats on). */
    chatGridGet: () => invoke<GridMember[]>('chat_grid_get'),
    /** Saves the split screen: at most four chats, each with its project folder, whose tiles cover the screen; an empty list clears it. */
    chatGridSave: (
        picks: { root: string; conversation: number; tile: GridTile }[],
    ) => invoke<void>('chat_grid_save', { picks }),
    chatSaveTurn: (
        workspace: string,
        conversation: number,
        turn: ChatTurnRecord,
    ) => invoke<void>('chat_save_turn', { workspace, conversation, turn }),
    chatSaveSession: (
        workspace: string,
        conversation: number,
        cli: AgentCli,
        session: string,
    ) =>
        invoke<void>('chat_save_session', {
            workspace,
            conversation,
            cli,
            session,
        }),
};

/** Listens to messages the phone app sends to the chat; resolves to the function that stops listening. */
export const onRemoteSend = (handler: (prompt: string) => void) =>
    listen<{ prompt: string }>('remote-send', ({ payload }) =>
        handler(payload.prompt),
    );

/** Listens to phones connecting or leaving (the number now connected). */
export const onRemoteConnected = (handler: (count: number) => void) =>
    Promise.all([
        listen<number>('remote-connected', ({ payload }) => handler(payload)),
        listen<number>('remote-disconnected', ({ payload }) =>
            handler(payload),
        ),
    ]).then((stops) => () => stops.forEach((stop) => stop()));

/** Listens to the events of chat turns; resolves to the function that stops listening. */
export const onAgentEvent = (handler: (event: AgentEvent) => void) =>
    listen<AgentEvent>('agent-event', ({ payload }) => handler(payload));

/** Listens to the File menu of the menu bar (`open-folder` or `new-chat`). */
export const onFileMenu = (
    handler: (action: 'open-folder' | 'new-chat') => void,
) =>
    listen<'open-folder' | 'new-chat'>('menu-file', ({ payload }) =>
        handler(payload),
    );

/** Listens to the Terminal menu of the menu bar (`new` or `split`). */
export const onTerminalMenu = (handler: (action: 'new' | 'split') => void) =>
    listen<'new' | 'split'>('menu-terminal', ({ payload }) => handler(payload));

/** Listens to what the shells of the terminal panel print. */
export const onTerminalData = (
    handler: (event: { id: string; data: string; end?: number }) => void,
) =>
    listen<{ id: string; data: string; end?: number }>(
        'terminal-data',
        ({ payload }) => handler(payload),
    );

/** The separate window asks the main window to do something (or says it is ready for the state). */
export const emitBottomAction = (action: BottomWindowAction) =>
    emit('bottom-window-action', action);

export const onBottomAction = (handler: (action: BottomWindowAction) => void) =>
    listen<BottomWindowAction>('bottom-window-action', ({ payload }) =>
        handler(payload),
    );

/** The main window tells the separate one the prompts of the turns running in its chat. */
export const emitBottomState = (runningPrompts: string[]) =>
    emit('bottom-window-state', { runningPrompts });

export const onBottomState = (
    handler: (state: { runningPrompts: string[] }) => void,
) =>
    listen<{ runningPrompts: string[] }>('bottom-window-state', ({ payload }) =>
        handler(payload),
    );

/** Listens to the separate bottom-panel window being closed. */
export const onTerminalWindowClosed = (handler: () => void) =>
    listen<null>('terminal-window-closed', () => handler());

/** Listens to a separate code window being closed (the handler gets its project folder). */
export const onCodeWindowClosed = (handler: (root: string) => void) =>
    listen<string>('code-window-closed', ({ payload }) => handler(payload));

/** Listens to shells that ended (the id of each). */
export const onTerminalExit = (handler: (id: string) => void) =>
    listen<string>('terminal-exit', ({ payload }) => handler(payload));

/** Listens to changes of the plan files of a project (`docs/plans/`); the handler gets the project folder. Resolves to the function that stops listening. */
export const onPlansChanged = (handler: (root: string) => void) =>
    listen<{ root: string }>('plans-changed', ({ payload }) =>
        handler(payload.root),
    );

/** Native folder picker; resolves to the chosen folders (empty when cancelled). */
export async function pickFolders(): Promise<string[]> {
    const chosen = await open({ directory: true, multiple: true });

    return chosen ?? [];
}

/** Native file picker; resolves to the chosen files (empty when cancelled). */
export async function pickFiles(): Promise<string[]> {
    const chosen = await open({ directory: false, multiple: true });

    return chosen ?? [];
}

/** Tauri rejects with the Rust error string. */
export function errorText(error: unknown): string {
    return typeof error === 'string' ? error : t('common.something_went_wrong');
}

export type {
    AgentCli,
    AgentEvent,
    AgentSelection,
    BottomWindowAction,
    ChangedFile,
    ChatConversation,
    ChatHistory,
    ChatTurnRecord,
    EnvVar,
    FileContent,
    GitBlameLine,
    GitBranchCompare,
    GitBranchesInfo,
    GitCommit,
    GitCommitFile,
    GitFileDiff,
    GitRefKind,
    GitRefLabel,
    GridMember,
    GridTile,
    LintMessage,
    MarkdownBlock,
    NewProject,
    PlanDoc,
    PlanDocDetail,
    PlanDocsList,
    PlanDocStatus,
    PlanItem,
    PlanTask,
    Project,
    ProjectInfo,
    RemoteInfo,
    Step,
    Subagent,
} from './ide-types';
