import { useState } from 'react';
import {
    AlignLeft,
    Bot,
    Check,
    ChevronDown,
    Columns2,
    GitMerge,
    LoaderCircle,
    MessageSquarePlus,
    MessageSquareText,
    MoreHorizontal,
    RotateCcw,
    Sparkles,
    TriangleAlert,
} from 'lucide-react';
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ideSessionRail } from '@/lib/ide-session-rail';
import type {
    RailGithubMergeMethod,
    RailGithubReviewMode,
} from '@/lib/ide-session-rail';
import { ideSettings } from '@/lib/ide-settings';
import { t } from '@/lib/i18n';

const REVIEW_MODES: { value: RailGithubReviewMode; label: string }[] = [
    { value: 'comment', label: 'github_pr.review_mode_comment' },
    { value: 'approve', label: 'github_pr.review_mode_approve' },
    {
        value: 'request_changes',
        label: 'github_pr.review_mode_request_changes',
    },
];

const MERGE_METHODS: { value: RailGithubMergeMethod; label: string }[] = [
    { value: 'merge', label: 'github_pr.merge_method_merge' },
    { value: 'squash', label: 'github_pr.merge_method_squash' },
    { value: 'rebase', label: 'github_pr.merge_method_rebase' },
];

const MESSAGE_ENTER =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';

function Spinner({ className = 'size-4' }: { className?: string }) {
    return (
        <LoaderCircle
            aria-hidden="true"
            className={`${className} animate-spin motion-reduce:animate-none`}
        />
    );
}

async function getAiCli() {
    const settings = await ideSettings.get();
    const cliName = settings.defaultCli || 'claude';
    const model =
        cliName === 'codex' ? settings.codexModel : settings.claudeModel;

    return { cliName, model: model || null };
}

function actionError(status: string): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    if (status === 'conflict') return t('github_pr.merge_conflict');
    return t('github_pr.action_failed');
}

function LayoutOptions({
    mode,
    onChange,
}: {
    mode: 'unified' | 'split';
    onChange: (mode: 'unified' | 'split') => void;
}) {
    return (
        <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('github_pr.diff_layout')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
                value={mode}
                onValueChange={(value) => {
                    if (value === 'unified' || value === 'split')
                        onChange(value);
                }}
            >
                <DropdownMenuRadioItem value="unified">
                    <AlignLeft aria-hidden="true" />
                    {t('github_pr.diff_view_unified')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="split">
                    <Columns2 aria-hidden="true" />
                    {t('github_pr.diff_view_split')}
                </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
        </>
    );
}

export function PullRequestActions({
    root,
    number,
    isOpen,
    isMerged,
    showReviewDecisionButtons,
    diffMode,
    onDiffModeChange,
    patch,
    canRunAiReview,
    onReviewSubmitted,
    onMerged,
    onReverted,
}: {
    root: string;
    number: number;
    isOpen: boolean;
    isMerged: boolean;
    showReviewDecisionButtons: boolean;
    diffMode?: 'unified' | 'split';
    onDiffModeChange: (mode: 'unified' | 'split') => void;
    patch: string;
    canRunAiReview: boolean;
    onReviewSubmitted: () => void;
    onMerged: () => void;
    onReverted: () => void;
}) {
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

    if (isMerged) {
        return (
            <div className="flex w-full min-w-0 flex-col items-start gap-2">
                <div className="flex flex-wrap items-center gap-2">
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
                        {revertPending ? (
                            <Spinner />
                        ) : (
                            <RotateCcw aria-hidden="true" />
                        )}
                        {t('github_pr.revert_action')}
                    </Button>
                    {diffMode !== undefined && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                >
                                    {t('github_pr.actions')}
                                    <ChevronDown aria-hidden="true" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <LayoutOptions
                                    mode={diffMode}
                                    onChange={onDiffModeChange}
                                />
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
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
    }

    return (
        <>
            <div className="flex w-full min-w-0 flex-col items-start gap-2">
                <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
                    {showReviewDecisionButtons && (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!isOpen || aiPending || reviewPending}
                                onClick={() => openReview('approve')}
                            >
                                <Check aria-hidden="true" />
                                {t('github_pr.review_mode_approve')}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!isOpen || aiPending || reviewPending}
                                onClick={() => openReview('request_changes')}
                            >
                                <TriangleAlert aria-hidden="true" />
                                {t('github_pr.review_mode_request_changes')}
                            </Button>
                        </>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={
                                    diffMode === undefined &&
                                    (aiPending || reviewPending || mergePending)
                                }
                                aria-label={t(
                                    diffMode === undefined
                                        ? 'github_pr.more_actions'
                                        : 'github_pr.actions',
                                )}
                            >
                                {aiPending ? (
                                    <Spinner />
                                ) : (
                                    <MoreHorizontal aria-hidden="true" />
                                )}
                                {t(
                                    diffMode === undefined
                                        ? 'github_pr.more_actions'
                                        : 'github_pr.actions',
                                )}
                                <ChevronDown
                                    aria-hidden="true"
                                    className="size-3.5"
                                />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuItem
                                disabled={
                                    !canRunAiReview ||
                                    aiPending ||
                                    reviewPending ||
                                    mergePending
                                }
                                onSelect={() => void generateAiReview()}
                            >
                                <Bot aria-hidden="true" />
                                {t('github_pr.ai_review')}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel>
                                {t('github_pr.submit_review')}
                            </DropdownMenuLabel>
                            <DropdownMenuItem
                                disabled={
                                    aiPending || reviewPending || mergePending
                                }
                                onSelect={() => openReview('comment')}
                            >
                                <MessageSquareText aria-hidden="true" />
                                {t('github_pr.review_mode_comment')}
                            </DropdownMenuItem>
                            {isOpen && !didMerge && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        disabled={
                                            aiPending ||
                                            reviewPending ||
                                            mergePending
                                        }
                                        onSelect={() => {
                                            clearMessages();
                                            setMergeConflict(false);
                                            setMergeOpen(true);
                                        }}
                                    >
                                        <GitMerge aria-hidden="true" />
                                        {t('github_pr.merge_action')}
                                    </DropdownMenuItem>
                                </>
                            )}
                            {diffMode !== undefined && (
                                <LayoutOptions
                                    mode={diffMode}
                                    onChange={onDiffModeChange}
                                />
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
                {aiPending && (
                    <p
                        role="status"
                        className={`flex items-center gap-2 text-xs text-muted-foreground ${MESSAGE_ENTER}`}
                    >
                        <Spinner className="size-3" />
                        {t('github_pr.ai_review_running')}
                    </p>
                )}
                {errorMessage && (
                    <p
                        role="alert"
                        className={`text-xs text-destructive ${MESSAGE_ENTER}`}
                    >
                        {errorMessage}
                    </p>
                )}
                {mergeConflict && (
                    <div className={`space-y-2 ${MESSAGE_ENTER}`}>
                        <p className="text-xs text-muted-foreground">
                            {t('github_pr.conflict_suggestion_description')}
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                                !canRunAiReview || conflictSuggestionPending
                            }
                            onClick={() => void suggestConflictResolution()}
                        >
                            {conflictSuggestionPending ? (
                                <Spinner />
                            ) : (
                                <Sparkles aria-hidden="true" />
                            )}
                            {t('github_pr.resolve_conflict_with_ai')}
                        </Button>
                    </div>
                )}
                {successMessage && (
                    <p
                        role="status"
                        className={`text-xs text-emerald-500 ${MESSAGE_ENTER}`}
                    >
                        {successMessage}
                    </p>
                )}
            </div>

            <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
                <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {t('github_pr.review_dialog_title')} #{number}
                        </DialogTitle>
                        <DialogDescription>
                            {t('github_pr.review_dialog_description')}
                        </DialogDescription>
                    </DialogHeader>
                    <div
                        role="radiogroup"
                        aria-label={t('github_pr.review_action')}
                        className="flex flex-wrap gap-2"
                    >
                        {REVIEW_MODES.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                role="radio"
                                aria-checked={reviewMode === option.value}
                                disabled={!isOpen && option.value !== 'comment'}
                                onClick={() => setReviewMode(option.value)}
                                className={`rounded-md border px-3 py-2 text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 ${reviewMode === option.value ? 'border-primary bg-accent text-foreground' : 'border-border text-muted-foreground hover:bg-accent/60'}`}
                            >
                                {t(option.label)}
                            </button>
                        ))}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="github-pr-review-body">
                            {t('github_pr.review_body_label')}
                        </Label>
                        <textarea
                            id="github-pr-review-body"
                            value={reviewBody}
                            onChange={(event) =>
                                setReviewBody(event.target.value)
                            }
                            maxLength={10_000}
                            rows={10}
                            placeholder={t('github_pr.review_body_placeholder')}
                            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        {needsReviewBody && !reviewBody.trim() && (
                            <p className="text-xs text-muted-foreground">
                                {t('github_pr.review_body_required')}
                            </p>
                        )}
                    </div>
                    {errorMessage && (
                        <p role="alert" className="text-sm text-destructive">
                            {errorMessage}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setReviewOpen(false)}
                            disabled={reviewPending}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            type="button"
                            onClick={() => void submitReview()}
                            disabled={
                                reviewPending ||
                                (needsReviewBody && !reviewBody.trim())
                            }
                        >
                            {reviewPending && <Spinner />}
                            {t('github_pr.submit_review')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AlertDialog open={mergeOpen} onOpenChange={setMergeOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('github_pr.merge_confirm_title')} #{number}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('github_pr.merge_confirm_description')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <fieldset className="space-y-2">
                        <legend className="text-sm font-medium">
                            {t('github_pr.merge_method')}
                        </legend>
                        {MERGE_METHODS.map((option) => (
                            <label
                                key={option.value}
                                className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm transition-colors duration-150 hover:bg-accent/50 motion-reduce:transition-none"
                            >
                                <input
                                    type="radio"
                                    name="github-pr-merge-method"
                                    value={option.value}
                                    checked={mergeMethod === option.value}
                                    onChange={() =>
                                        setMergeMethod(option.value)
                                    }
                                    className="accent-primary"
                                />
                                {t(option.label)}
                            </label>
                        ))}
                    </fieldset>
                    {errorMessage && (
                        <p role="alert" className="text-sm text-destructive">
                            {errorMessage}
                        </p>
                    )}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={mergePending}>
                            {t('common.cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={mergePending}
                            onClick={(event) => {
                                event.preventDefault();
                                void mergePullRequest();
                            }}
                        >
                            {mergePending && <Spinner />}
                            {t('github_pr.confirm_merge')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <Dialog
                open={conflictSuggestionOpen}
                onOpenChange={setConflictSuggestionOpen}
            >
                <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {t('github_pr.conflict_suggestion_title')}
                        </DialogTitle>
                        <DialogDescription>
                            {t('github_pr.conflict_suggestion_description')}
                        </DialogDescription>
                    </DialogHeader>
                    <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-3 text-xs leading-5">
                        {conflictSuggestion}
                    </pre>
                    <DialogFooter>
                        <Button
                            type="button"
                            onClick={() => setConflictSuggestionOpen(false)}
                        >
                            {t('common.close')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

export function PullRequestConversationComment({
    root,
    number,
    onSubmitted,
}: {
    root: string;
    number: number;
    onSubmitted: () => void;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [body, setBody] = useState('');
    const [isPending, setIsPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isSubmitted, setIsSubmitted] = useState(false);

    const openComposer = () => {
        setBody('');
        setError(null);
        setIsSubmitted(false);
        setIsOpen(true);
    };

    const submitComment = async () => {
        setIsPending(true);
        setError(null);
        try {
            const response = await ideSessionRail.githubPullRequestComment(
                root,
                number,
                body,
            );
            if (response.status !== 'ok') {
                setError(actionError(response.status));
                return;
            }
            setIsOpen(false);
            setBody('');
            setIsSubmitted(true);
            onSubmitted();
        } catch {
            setError(t('github_pr.action_failed'));
        } finally {
            setIsPending(false);
        }
    };

    return (
        <div className="flex flex-wrap items-center justify-end gap-2">
            {isSubmitted && (
                <p
                    role="status"
                    className={`text-xs text-emerald-400 ${MESSAGE_ENTER}`}
                >
                    {t('github_pr.comment_success')}
                </p>
            )}
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openComposer}
            >
                <MessageSquarePlus aria-hidden="true" />
                {t('github_pr.conversation_comment')}
            </Button>
            <Dialog
                open={isOpen}
                onOpenChange={(open) => {
                    if (!isPending) setIsOpen(open);
                }}
            >
                <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {t('github_pr.conversation_comment_title')} #
                            {number}
                        </DialogTitle>
                        <DialogDescription>
                            {t('github_pr.conversation_comment_description')}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="github-pr-conversation-comment">
                            {t('github_pr.comment_body_label')}
                        </Label>
                        <textarea
                            id="github-pr-conversation-comment"
                            value={body}
                            onChange={(event) => setBody(event.target.value)}
                            maxLength={10_000}
                            rows={8}
                            placeholder={t(
                                'github_pr.comment_body_placeholder',
                            )}
                            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    </div>
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setIsOpen(false)}
                            disabled={isPending}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            type="button"
                            onClick={() => void submitComment()}
                            disabled={isPending || !body.trim()}
                        >
                            {isPending && <Spinner />}
                            {t('github_pr.comment_submit')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
