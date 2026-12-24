import type { RailGithubStatus } from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';
import { DATE_FORMATTER } from '@/components/shell/pull-requests/types';
import type { ResourceRequest } from '@/components/shell/pull-requests/types';

export function updatedLabel(updatedAt: string): string | null {
    const date = new Date(updatedAt);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return DATE_FORMATTER.format(date);
}

export function githubStatusError(
    status: RailGithubStatus,
    fallbackKey = 'github_pr.action_failed',
): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    return t(fallbackKey);
}

export function requestErrorMessage(
    request: ResourceRequest<{ status: RailGithubStatus }> | null,
    failedKey: string,
): string | null {
    if (request === null) return null;
    if (request.status === 'failed') return t(failedKey);
    return request.result.status === 'ok'
        ? null
        : githubStatusError(request.result.status, failedKey);
}
