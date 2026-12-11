import { t } from '@/lib/i18n';

import type {
    RailGithubMergeMethod,
    RailGithubReviewMode,
} from '@/lib/ide-session-rail';

import { ideSettings } from '@/lib/ide-settings';

import { LoaderCircle } from 'lucide-react';

export const REVIEW_MODES: { value: RailGithubReviewMode; label: string }[] = [
    { value: 'comment', label: 'github_pr.review_mode_comment' },
    { value: 'approve', label: 'github_pr.review_mode_approve' },
    {
        value: 'request_changes',
        label: 'github_pr.review_mode_request_changes',
    },
];

export const MERGE_METHODS: { value: RailGithubMergeMethod; label: string }[] =
    [
        { value: 'merge', label: 'github_pr.merge_method_merge' },
        { value: 'squash', label: 'github_pr.merge_method_squash' },
        { value: 'rebase', label: 'github_pr.merge_method_rebase' },
    ];

export const MESSAGE_ENTER =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';

export function Spinner({ className = 'size-4' }: { className?: string }) {
    return (
        <LoaderCircle
            aria-hidden="true"
            className={`${className} animate-spin motion-reduce:animate-none`}
        />
    );
}

export async function getAiCli() {
    const settings = await ideSettings.get();
    const cliName = settings.defaultCli || 'claude';
    const model =
        cliName === 'codex' ? settings.codexModel : settings.claudeModel;

    return { cliName, model: model || null };
}

export function actionError(status: string): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    if (status === 'conflict') return t('github_pr.merge_conflict');
    return t('github_pr.action_failed');
}
