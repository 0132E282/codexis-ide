import { useState } from 'react';

import { MessageSquarePlus } from 'lucide-react';

import { Button } from '@/components/ui/button';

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

import { t } from '@/lib/i18n';
import { actionError, MESSAGE_ENTER, Spinner } from './pull-request-actions';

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
