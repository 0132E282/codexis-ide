import { t } from '@/lib/i18n';
import type { GitCommitFile, GitFileDiff } from '@/lib/ide';

const MAX_CACHED_DIFFS = 60;

export const filesCache = new Map<string, GitCommitFile[]>();
export const diffCache = new Map<string, GitFileDiff>();

export function rememberDiff(key: string, value: GitFileDiff) {
    diffCache.delete(key);
    diffCache.set(key, value);

    if (diffCache.size > MAX_CACHED_DIFFS) {
        diffCache.delete(diffCache.keys().next().value as string);
    }
}

export function describeError(error: unknown): string {
    return typeof error === 'string' ? error : t('common.something_went_wrong');
}

export type Request<Value> =
    | { state: 'loading' }
    | { state: 'done'; value: Value }
    | { state: 'failed'; message: string };
