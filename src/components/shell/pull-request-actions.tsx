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
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n';
import {
    Bot,
    Check,
    ChevronDown,
    GitMerge,
    MessageSquareText,
    MoreHorizontal,
    Sparkles,
    TriangleAlert,
} from 'lucide-react';
import {
    MERGE_METHODS,
    MESSAGE_ENTER,
    REVIEW_MODES,
    Spinner,
} from './pull-request-action-options';
import { usePullRequestActions } from './use-pull-request-actions';

export function PullRequestActions({
    root,
    number,
    isOpen,
    isMerged,
    showReviewDecisionButtons,
    patch,
    canRunAiReview,
    compact = false,
    onReviewSubmitted,
    onMerged,
    onReverted,
}: {
    root: string;
    number: number;
    isOpen: boolean;
    isMerged: boolean;
    showReviewDecisionButtons: boolean;
    patch: string;
    canRunAiReview: boolean;
    compact?: boolean;
    onReviewSubmitted: () => void;
    onMerged: () => void;
    onReverted: () => void;
}) {
    const {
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
    } = usePullRequestActions({
        root,
        number,
        isOpen,
        isMerged,
        showReviewDecisionButtons,
        patch,
        canRunAiReview,
        compact,
        onReviewSubmitted,
        onMerged,
        onReverted,
    });

    if (isMerged) return mergedActions;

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
                                    aiPending || reviewPending || mergePending
                                }
                                aria-label={t('github_pr.more_actions')}
                            >
                                {aiPending ? (
                                    <Spinner />
                                ) : (
                                    <MoreHorizontal aria-hidden="true" />
                                )}
                                {t('github_pr.more_actions')}
                                <ChevronDown
                                    aria-hidden="true"
                                    className="size-3.5"
                                />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuItem
                                disabled={!canRunAiReview || aiPending}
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
                                onSelect={() => openReview('comment')}
                            >
                                <MessageSquareText aria-hidden="true" />
                                {t('github_pr.review_mode_comment')}
                            </DropdownMenuItem>
                            {isOpen && !didMerge && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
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

export { PullRequestConversationComment } from './pull-request-conversation-comment';

export {
    actionError,
    getAiCli,
    MERGE_METHODS,
    MESSAGE_ENTER,
    REVIEW_MODES,
    Spinner,
} from './pull-request-action-options';
