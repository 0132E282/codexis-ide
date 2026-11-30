import { invoke } from '@tauri-apps/api/core';
import type { ProfileCli } from '@/lib/ide-profiles';

export type SessionCleanupCli = Extract<ProfileCli, 'claude' | 'codex'>;

export type SessionFile = {
    id: string;
    name: string;
    group: string;
    modifiedAt: number;
    sizeBytes: number;
};

export type SessionInventory = { sessions: SessionFile[] };
export type SessionCleanupResult = { deleted: number; bytes: number };

export const ideSessionCleanup = {
    list: (cli: SessionCleanupCli, profile: number) =>
        invoke<SessionInventory>('session_cleanup_list', { cli, profile }),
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
};
