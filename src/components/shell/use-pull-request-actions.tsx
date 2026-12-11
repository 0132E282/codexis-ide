import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';

import { Button } from '@/components/ui/button';

import { t } from '@/lib/i18n';

import type {
    RailGithubMergeMethod,
    RailGithubReviewMode,
} from '@/lib/ide-session-rail';

import { ideSessionRail } from '@/lib/ide-session-rail';

import { RotateCcw } from 'lucide-react';

import { useState } from 'react';

import {
    MESSAGE_ENTER,
    Spinner,
    actionError,
    getAiCli,
} from './pull-request-action-options';
import { type PullRequestActions } from './pull-request-actions';

export function usePullRequestActions({
    root,
    number,
    patch,
    compact = false,
    onReviewSubmitted,
    onMerged,
    onReverted,
}: Parameters<typeof PullRequestActions>[0]) {
    const [reviewOpen, setReviewOpen] = useState(false);
    const [reviewMode, setReviewMode] =
        useState<RailGithubReviewMode>('comment');
    const [reviewBody, setReviewBody] = useState('');
    const [reviewPending, setReviewPending] = useState(false);
    const [aiPending, setAiPending] = useState(false);
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergeMethod, setMergeMethod] =
        useState<RailGithubMergeMethod>('squash');
    const [mergePending, setMergePending] = useState(false);
    const [revertOpen, setRevertOpen] = useState(false);
    const [revertPending, setRevertPending] = useState(false);
    const [didMerge, setDidMerge] = useState(false);
    const [mergeConflict, setMergeConflict] = useState(false);
    const [conflictSuggestionOpen, setConflictSuggestionOpen] = useState(false);
    const [conflictSuggestion, setConflictSuggestion] = useState('');
    const [conflictSuggestionPending, setConflictSuggestionPending] =
        useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const clearMessages = () => {
        setErrorMessage(null);
        setSuccessMessage(null);
    };

    const openReview = (mode: RailGithubReviewMode) => {
        clearMessages();
        setReviewMode(mode);
        setReviewBody('');
        setReviewOpen(true);
    };

    const generateAiReview = async () => {
        setAiPending(true);
        clearMessages();
        try {
            const { cliName, model } = await getAiCli();
            const draft = await ideSessionRail.githubPullRequestAiReview(
                root,
                number,
                cliName,
                model,
                patch,
            );
            setReviewBody(draft);
            setReviewMode('comment');
            setReviewOpen(true);
        } catch {
            setErrorMessage(t('github_pr.ai_review_failed'));
        } finally {
            setAiPending(false);
        }
    };

    const submitReview = async () => {
        setReviewPending(true);
        clearMessages();
        try {
            const response = await ideSessionRail.githubPullRequestReview(
                root,
                number,
                reviewMode,
                reviewBody,
            );
            if (response.status !== 'ok') {
                setErrorMessage(actionError(response.status));
                return;
            }
            setReviewOpen(false);
            setReviewBody('');
            setSuccessMessage(t('github_pr.review_success'));
            onReviewSubmitted();
        } catch {
            setErrorMessage(t('github_pr.action_failed'));
        } finally {
            setReviewPending(false);
        }
    };

    const mergePullRequest = async () => {
        setMergePending(true);
        clearMessages();
        try {
            const response = await ideSessionRail.githubPullRequestMerge(
                root,
                number,
                mergeMethod,
            );
            if (response.status !== 'ok') {
                setErrorMessage(actionError(response.status));
                setMergeConflict(response.status === 'conflict');
                setMergeOpen(false);
                return;
            }
            setMergeOpen(false);
            setDidMerge(true);
            setSuccessMessage(t('github_pr.merge_success'));
            onMerged();
        } catch {
            setErrorMessage(t('github_pr.action_failed'));
            setMergeOpen(false);
        } finally {
            setMergePending(false);
        }
    };

    const suggestConflictResolution = async () => {
        setConflictSuggestionPending(true);
        setErrorMessage(null);
        try {
            const { cliName, model } = await getAiCli();
            const suggestion =
                await ideSessionRail.githubPullRequestAiConflictSuggestion(
                    root,
                    number,
                    cliName,
                    model,
                    patch,
                );
            setConflictSuggestion(suggestion);
            setConflictSuggestionOpen(true);
        } catch {
            setErrorMessage(t('github_pr.conflict_suggestion_failed'));
        } finally {
            setConflictSuggestionPending(false);
        }
    };

    const needsReviewBody = reviewMode !== 'approve';

    const revertPullRequest = async () => {
        setRevertPending(true);
        clearMessages();
        try {
            const response = await ideSessionRail.githubPullRequestRevert(
                root,
                number,
            );
            if (response.status !== 'ok') {
                setErrorMessage(actionError(response.status));
                return;
            }
            setRevertOpen(false);
            setSuccessMessage(t('github_pr.revert_success'));
            onReverted();
        } catch {
            setErrorMessage(t('github_pr.action_failed'));
        } finally {
            setRevertPending(false);
        }
    };

    const mergedActions = (
        <div
            className={
                compact
                    ? 'flex min-w-0 flex-wrap items-center gap-2'
                    : 'flex w-full min-w-0 flex-col items-start gap-2'
            }
        >
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={revertPending}
                onClick={() => {
                    clearMessages();
                    setRevertOpen(true);
                }}
            >
                {revertPending ? <Spinner /> : <RotateCcw aria-hidden="true" />}
                {t('github_pr.revert_action')}
            </Button>
            {errorMessage && (
                <p
                    role="alert"
                    className={`text-xs text-destructive ${MESSAGE_ENTER}`}
                >
                    {errorMessage}
                </p>
            )}
            {successMessage && (
                <p
                    role="status"
                    className={`text-xs text-emerald-500 ${MESSAGE_ENTER}`}
                >
                    {successMessage}
                </p>
            )}
            <AlertDialog open={revertOpen} onOpenChange={setRevertOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('github_pr.revert_confirm_title')} #{number}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('github_pr.revert_confirm_description')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={revertPending}>
                            {t('common.cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={revertPending}
                            onClick={(event) => {
                                event.preventDefault();
                                void revertPullRequest();
                            }}
                        >
                            {revertPending && <Spinner />}
                            {t('github_pr.revert_confirm_action')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
    return {
        mergedActions,
        reviewOpen,
        setReviewOpen,
        reviewMode,
        setReviewMode,
        reviewBody,
        setReviewBody,
        reviewPending,
        aiPending,
        mergeOpen,
        setMergeOpen,
        mergeMethod,
        setMergeMethod,
        mergePending,
        didMerge,
        mergeConflict,
        setMergeConflict,
        conflictSuggestionOpen,
        setConflictSuggestionOpen,
        conflictSuggestion,
        conflictSuggestionPending,
        errorMessage,
        successMessage,
        clearMessages,
        openReview,
        generateAiReview,
        submitReview,
        mergePullRequest,
        suggestConflictResolution,
        needsReviewBody,
    };
}
