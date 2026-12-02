import { invoke } from '@tauri-apps/api/core';
import type { ProfileCli } from '@/lib/ide-profiles';

export type SessionCleanupCli = Extract<ProfileCli, 'claude' | 'codex'>;

export type SessionFile = {
    id: string;
    name: string;
    group: string;
    modifiedAt: number;
    sizeBytes: number;
    /** Group key: the Claude project folder name, or Codex `<year>/<month>`; empty for a file at the top. */
    project: string;
    /** Short readable name of `project`. */
    projectLabel: string;
    /** The Claude project is a system temp folder; all of these form one group. */
    isTempProject: boolean;
};

export type SessionInventory = { sessions: SessionFile[] };

/** Why the local rules suggest deleting a session (metadata only; see `session_cleanup.rs`). */
export type SessionSuggestionReason =
    'temp_project' | 'missing_project' | 'tiny' | 'old' | 'temp_file';

export type SessionSuggestion = {
    id: string;
    reasons: SessionSuggestionReason[];
};

export type SessionSuggestions = {
    suggestions: SessionSuggestion[];
    /** Suggested pasted attachments; `id` is the file name. */
    tempFiles: SessionSuggestion[];
};

/** A pasted attachment in the app cache, untouched for an hour. */
export type TempFile = {
    name: string;
    modifiedAt: number;
    sizeBytes: number;
    /** A saved chat message shows it; deleting it leaves a placeholder there. */
    inChat: boolean;
};

export type TempFileInventory = { files: TempFile[] };
export type SessionCleanupResult = { deleted: number; bytes: number };

export const ideSessionCleanup = {
    list: (cli: SessionCleanupCli, profile: number) =>
        invoke<SessionInventory>('session_cleanup_list', { cli, profile }),
    suggest: (cli: SessionCleanupCli, profile: number) =>
        invoke<SessionSuggestions>('session_cleanup_suggest', {
            cli,
            profile,
        }),
    delete: (
        cli: SessionCleanupCli,
        profile: number,
        ids: string[],
        confirm: true,
    ) =>
        invoke<SessionCleanupResult>('session_cleanup_delete', {
            cli,
            profile,
            ids,
            confirm,
        }),
    tempList: () => invoke<TempFileInventory>('session_cleanup_temp_list'),
    /** Only file names are sent; the backend resolves each again inside the attachments folder. */
    tempDelete: (names: string[], confirm: true) =>
        invoke<SessionCleanupResult>('session_cleanup_temp_delete', {
            names,
            confirm,
        }),
};
