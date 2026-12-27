import { invoke } from '@/lib/invoke';

export type SavedPlan = {
    /** Relative to the project root. */
    path: string;
    format: 'md' | 'json';
    title: string;
    recordId: number | null;
};

export type StorageKind =
    | 'file_events'
    | 'chat_images'
    | 'plan_records'
    | 'run_logs'
    | 'chat_history'
    | 'session_plans';
/** Kinds `storageCleanup` can remove (chat history is deleted from the chat). */
export type StorageCleanupKind = Exclude<StorageKind, 'chat_history'>;

export type StorageItem = { kind: StorageKind; count: number; bytes: number };
export type StorageWarning = {
    kind: StorageKind | 'db';
    level: 'notice' | 'warning' | 'critical';
    count: number;
    bytes: number;
    thresholdBytes: number | null;
    thresholdCount: number | null;
};
export type StorageScope = {
    totalBytes: number;
    items: StorageItem[];
    warnings: StorageWarning[];
};
/** `items` and `warnings` are about the project; `app` is the same for every project together (its warnings include the database file `db`). */
export type StorageUsage = {
    totalBytes: number;
    dbBytes: number;
    items: StorageItem[];
    warnings: StorageWarning[];
    app: StorageScope;
};
export type StorageCleaned = { deleted: number; bytes: number };

/** Tauri events of the activity commands. */
export const ACTIVITY_EVENTS = {
    /** `{path, action, error}`: an edit was done but its event could not be stored. */
    fileEventLogFailed: 'file-event-log-failed',
    /** `{root, path}`: a plan was saved to the project on its own. */
    planSavedToProject: 'plan-saved-to-project',
    /** `{error}`: saving a plan to the project on its own failed. */
    planSaveFailed: 'plan-save-failed',
    /** `{error}`: a pasted picture could not be kept in the database. */
    chatImageStoreFailed: 'chat-image-store-failed',
} as const;

/** `root` is the project folder; absent = the open project. Deleting here only removes database rows, never a file of the project. */
export const ideActivity = {
    /** Saves the plan of a CLI session as a file of the project (folder: setting `plansDir`), even when `savePlansToProject` is off. A file that exists is never overwritten. */
    planSaveToProject: (session: string, root?: string) =>
        invoke<SavedPlan>('plan_save_to_project', { root, session }),
    /** Size of the data of the IDE with warnings. Read only. */
    storageUsage: (root?: string) =>
        invoke<StorageUsage>('storage_usage', { root }),
    /** Removes the app's own data of one kind; refused unless `confirm` is true. */
    storageCleanup: (
        kind: StorageCleanupKind,
        options: { olderThanDays?: number; root?: string; confirm: true },
    ) =>
        invoke<StorageCleaned>('storage_cleanup', {
            kind,
            olderThanDays: options.olderThanDays,
            root: options.root,
            confirm: options.confirm,
        }),
};
