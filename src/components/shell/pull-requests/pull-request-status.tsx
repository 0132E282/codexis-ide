import type { RailGithubPullRequest } from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';

export function PullRequestStatus({
    pullRequest,
}: {
    pullRequest: RailGithubPullRequest;
}) {
    const state = pullRequest.state.toLowerCase();
    const label = pullRequest.isDraft
        ? 'github_pr.draft'
        : state === 'merged'
          ? 'github_pr.merged'
          : state === 'closed'
            ? 'github_pr.closed'
            : 'github_pr.open';
    const color =
        state === 'merged'
            ? 'bg-violet-500/15 text-violet-300'
            : state === 'closed'
              ? 'bg-rose-500/10 text-rose-400'
              : 'bg-emerald-500/15 text-emerald-400';
    return (
        <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${color}`}
        >
            {t(label)}
        </span>
    );
}
