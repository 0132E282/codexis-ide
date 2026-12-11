export type FileContent = { content: string; hash: string };

/** One problem ESLint found in a file (lines and columns start at 1; severity 1 is a warning, 2 an error). */
export type LintMessage = {
    rule: string | null;
    severity: 1 | 2;
    message: string;
    line: number;
    column: number;
    endLine: number;
    endColumn: number;
};

export type EnvVar = { key: string; value: string };

export type Project = {
    id: string;
    name: string;
    folders: string[];
    env: EnvVar[];
};

export type NewProject = Omit<Project, 'id'>;

/** A workspace: its folder name and the full path that addresses it in the other commands. */
export type ProjectInfo = { name: string; root: string };

export type AgentCli =
    'claude' | 'codex' | 'ollama' | 'antigravity' | 'openclaw';

export type AgentSelection = { cli: AgentCli; model: string | null };

/** One step of a turn that is shown live: the AI's words, or a tool call with its result. */
export type Step =
    | { kind: 'text'; text: string }
    /** In a turn relayed between AIs: the AI whose steps follow. */
    | { kind: 'speaker'; cli: AgentCli }
    | {
          kind: 'tool';
          id: string;
          name: string;
          /** The AI's own short description of the call. */
          description: string;
          /** What the call works on: the command, path or pattern. */
          input: string;
          /** For a file edit: the text it replaces and the text it puts there. */
          change?: { before: string; after: string };
          /** Null until the call returns. */
          output: string | null;
          /** Pictures the call returned (a screenshot), as data URLs. */
          images?: string[];
          status: 'running' | 'ok' | 'error';
      };

/** A file with uncommitted changes in a git workspace. */
export type ChangedFile = {
    path: string;
    status: string;
    added: number | null;
    removed: number | null;
};

/** Kind of a branch or tag label on a commit; `head` is `HEAD` itself. */
export type GitRefKind = 'local' | 'remote' | 'tag' | 'head';

export type GitRefLabel = { name: string; kind: GitRefKind };

/** One commit of a log; `timestamp` is unix seconds. */
export type GitCommit = {
    hash: string;
    shortHash: string;
    subject: string;
    authorName: string;
    authorEmail: string;
    timestamp: number;
    parents: string[];
    refs: GitRefLabel[];
};

/** A file a commit changed; `status` is A, M, D, R, C or T, counts are null for a binary file. */
export type GitCommitFile = {
    path: string;
    status: string;
    oldPath?: string;
    additions: number | null;
    deletions: number | null;
};

/** Unified diff of one file in a commit, cut when `truncated`. */
export type GitFileDiff = { diff: string; truncated: boolean };

/** Blame of one line; `committed` is false (hash all zeros, empty author and subject) while the line is not committed. */
export type GitBlameLine = {
    line: number;
    hash: string;
    shortHash: string;
    authorName: string;
    timestamp: number;
    subject: string;
    committed: boolean;
};

export type GitBranchesInfo = {
    git: boolean;
    current: string | null;
    local: string[];
    remotes: string[];
};

/** Commits `head` has that `base` lacks (`ahead`) and the other way round (`behind`). */
export type GitBranchCompare = { ahead: number; behind: number };

/** A sub-agent the AI started in the current turn. */
export type Subagent = { id: string; label: string; done: boolean };

/** The cells one chat covers on the split screen, a grid of six columns by two rows (halves, thirds and quarters all fall on it). */
export type GridTile = {
    column: number;
    row: number;
    columnSpan: number;
    rowSpan: number;
};

/** One chat of the split screen: a conversation, the project folder (`workspace`) it belongs to and its tile. */
export type GridMember = {
    workspace: string;
    conversation: number;
    /** Title of the conversation, for the pane header. */
    title: string;
    tile: GridTile;
};

/** One saved chat turn. */
export type ChatTurnRecord = {
    id: string;
    cli: AgentCli;
    prompt: string;
    answer: string;
    error: string | null;
    /** What the AI did during the turn, as JSON of `Step[]`. */
    steps?: string | null;
    /** Context usage after the turn, as JSON of `ContextUsage`. */
    context?: string | null;
};

/** Saved chat of the open workspace; `workspace` is the key to hand back when saving. */
export type ChatHistory = {
    workspace: string;
    /** Id of the conversation these turns belong to. */
    conversation: number;
    turns: ChatTurnRecord[];
    /** Session id of each CLI: passing it back continues that CLI's conversation. */
    sessions: Partial<Record<AgentCli, string>>;
};

/** One entry of the conversation list of the open workspace. */
export type ChatConversation = {
    id: number;
    /** First message of the conversation, cut short. */
    title: string;
    /** Unix seconds of the last saved turn. */
    updatedAt: number;
    turns: number;
};

/** How far a plan document stands, one vocabulary for the JSON and Markdown plans. */
export type PlanDocStatus =
    | 'done'
    | 'in_progress'
    | 'partial'
    | 'todo'
    | 'draft'
    | 'review'
    | 'unknown';

/** One plan of the project's `docs/plans/` folder (a card). */
export type PlanDoc = {
    /** Path relative to the project (the key of the card). */
    id: string;
    title: string;
    description: string;
    tags: string[];
    status: PlanDocStatus;
    /** The status word as written in the file. */
    rawStatus: string | null;
    createdAt: string | null;
    format: 'json' | 'md';
    /** A `.md` twin sits beside this JSON plan. */
    hasMarkdown: boolean;
    tasksTotal: number;
    tasksDone: number;
    /** Path relative to the project, to open in the editor. */
    path: string;
    /** Last change, seconds since the Unix epoch. */
    modifiedAt: number;
};

/** A requirement, acceptance criterion or open question of a plan. */
export type PlanItem = {
    id: string | null;
    text: string;
    /** Where it comes from, which requirement it checks, or its default answer. */
    note: string | null;
};

export type PlanTask = {
    id: string | null;
    title: string;
    status: PlanDocStatus;
    rawStatus: string | null;
    priority: string | null;
    /** Files the task says it changes. */
    files: string[];
    /** What was done and how it was checked, when the task has it. */
    result: string | null;
};

/** One block of a Markdown plan. */
export type MarkdownBlock =
    | { kind: 'heading'; level: number; text: string }
    | { kind: 'paragraph'; text: string }
    | { kind: 'bullet'; text: string }
    | { kind: 'checklist'; text: string; checked: boolean }
    | { kind: 'code'; text: string };

/** A plan in full: its card plus the sections of the file. */
export type PlanDocDetail = PlanDoc & {
    requirements: PlanItem[];
    tasks: PlanTask[];
    acceptanceCriteria: PlanItem[];
    openQuestions: PlanItem[];
    /** The body of a Markdown plan (empty for a JSON plan). */
    blocks: MarkdownBlock[];
};

export type PlanDocsList = {
    /** The project folder that was read. */
    root: string;
    plans: PlanDoc[];
    /** Files that could not be read or understood. */
    skipped: number;
    truncated: boolean;
};

export type AgentEvent = {
    runId: string;
    kind:
        | 'session'
        | 'text'
        | 'delta'
        | 'tool'
        | 'toolresult'
        | 'subtext'
        | 'subagent'
        | 'subagentdone'
        | 'permission'
        | 'context'
        | 'plan'
        | 'background'
        | 'quota'
        | 'activity'
        | 'speaker'
        | 'error'
        | 'idle'
        | 'result'
        | 'done';
    text: string;
};

/** What the phone app needs to connect (the QR code holds it). */
export type RemoteInfo = { host: string; port: number; token: string };

/** What the separate bottom-panel window asks of the main window, which alone holds the chats and the editor. */
export type BottomWindowAction =
    | { kind: 'ready' }
    | { kind: 'open-file'; path: string }
    | { kind: 'send-prompt'; text: string }
    | { kind: 'open-subagent'; id: string };
