import { CircleX, Repeat, Reply, Sparkles, Undo2, X } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { ideProfiles } from '@/lib/ide-profiles';
import { ideAuth } from '@/lib/ide-auth';
import { Button } from '@/components/ui/button';
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker';
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from '@/components/ui/trace';
import type { ChoiceHandlers } from '@/components/ai-chat/choice-card';
import { MarkdownContent } from '@/components/ai-chat/markdown-content';
import { isExpiredSession } from '@/components/shell/chat/account-retry';
import { isHandoverTurn } from '@/components/shell/chat/limit-fallback';
import { UserMessage } from '@/components/shell/chat/user-message';
import {
    isDuplicateLimitAnswer,
    isLimitError,
    turnStartedAt,
} from '@/components/shell/chat/turn';
import type { PermissionRequest, Turn } from '@/components/shell/chat/turn';
import { TurnSteps } from '@/components/shell/turn-steps';
import { useTypewriter } from '@/hooks/use-typewriter';
import { t, useLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const MAX_REQUEST_CHARACTERS = 300;

function TurnError({ error }: { error: string }) {
    const [title, ...frames] = error
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    const hasFrames = frames.length > 0;
    const line = (
        <TraceLine status="error">
            <TraceIcon>
                <CircleX />
            </TraceIcon>
            <TraceTitle
                className={
                    hasFrames ? undefined : 'break-words whitespace-normal'
                }
            >
                {title}
            </TraceTitle>
        </TraceLine>
    );

    return (
        <Trace role="alert">
            {hasFrames ? (
                <TraceCollapsible>
                    <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
                    <TraceCollapsibleContent>
                        <div className="flex flex-col gap-2 rounded-md bg-muted p-3 font-mono text-xs">
                            <p className="text-destructive">{title}</p>
                            <ol>
                                {frames.map((frame, index) => (
                                    <li
                                        key={index}
                                        className={cn(
                                            frame.includes('node_modules') &&
                                                'text-muted-foreground',
                                        )}
                                    >
                                        {frame}
                                    </li>
                                ))}
                            </ol>
                        </div>
                    </TraceCollapsibleContent>
                </TraceCollapsible>
            ) : (
                line
            )}
        </Trace>
    );
}

function describeRequest(request: PermissionRequest): string {
    const { input } = request;
    const detail = [input.file_path, input.command, input.path, input.url]
        .concat(request.description)
        .find((value) => typeof value === 'string' && value !== '');

    return typeof detail === 'string'
        ? detail.slice(0, MAX_REQUEST_CHARACTERS)
        : JSON.stringify(input).slice(0, MAX_REQUEST_CHARACTERS);
}

function AccountPicker({
    turn,
    onSwitchAccount,
}: {
    turn: Turn;
    onSwitchAccount: (turn: Turn, account: number) => void;
}) {
    const [open, setOpen] = useState(false);
    const [accounts, setAccounts] = useState<
        { id: number; name: string; available: boolean }[]
    >([]);
    const [selected, setSelected] = useState('');
    const [error, setError] = useState(false);
    const load = async () => {
        setOpen(true);
        setError(false);
        if (turn.cli === 'ollama' || turn.cli === 'openclaw') return;
        const cli = turn.cli;
        try {
            const profiles = (await ideProfiles.list()).filter(
                (profile) => profile.cli === cli && !profile.active,
            );
            const options = await Promise.all(
                profiles.map(async (profile) => {
                    const status = await ideAuth.statusProfile(cli, profile.id);
                    const limits =
                        cli === 'claude'
                            ? await ideAuth.claudeUsage(profile.id)
                            : cli === 'codex'
                              ? await ideAuth.codexUsage(profile.id)
                              : null;
                    return {
                        id: profile.id,
                        name: profile.name,
                        available:
                            status.installed &&
                            status.loggedIn &&
                            limits !== null &&
                            limits.length > 0 &&
                            limits.every((limit) => limit.percent < 100),
                    };
                }),
            );
            setAccounts(options);
            setSelected(
                String(options.find((account) => account.available)?.id ?? ''),
            );
        } catch (caught) {
            console.error(caught);
            setError(true);
        }
    };
    if (!open)
        return (
            <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void load()}
            >
                <Repeat aria-hidden="true" />
                {t('turn_view.switch_account')}
            </Button>
        );
    return (
        <div className="mt-2 flex max-w-full flex-wrap items-center gap-2">
            <select
                aria-label={t('turn_view.switch_account')}
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                className="h-9 min-w-0 max-w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <option value="">
                    {t(
                        error
                            ? 'turn_view.account_load_error'
                            : 'turn_view.choose_account',
                    )}
                </option>
                {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                        {account.name}
                        {account.available ? ' ✓' : ''}
                    </option>
                ))}
            </select>
            <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selected === ''}
                onClick={() => onSwitchAccount(turn, Number(selected))}
            >
                {t('turn_view.switch_account')}
            </Button>
        </div>
    );
}

export const TurnView = memo(function TurnView({
    turn,
    interactive,
    followUp,
    onChoose,
    onReply,
    choicesInPopup = false,
    onSwitchAccount,
    onPermission,
    projectName,
    waitingSubagentCount = 0,
    pendingPrompts,
    onRemoveWaiting,
    onRestoreWaiting,
}: {
    turn: Turn;
    onSwitchAccount: (turn: Turn, account: number) => void;
    onPermission: (
        turn: Turn,
        request: PermissionRequest,
        allow: boolean,
    ) => void;
    interactive: boolean;
    followUp: string | null;
    onChoose: (text: string) => void;
    onReply?: (text: string) => void;
    choicesInPopup?: boolean;
    projectName: string;
    waitingSubagentCount?: number;
    pendingPrompts?: { id: string; prompt: string; locked: boolean }[];
    onRemoveWaiting?: (id: string) => void;
    onRestoreWaiting?: (id: string) => void;
}) {
    const choices: ChoiceHandlers = useMemo(
        () => ({
            interactive,
            answer: followUp,
            onChoose,
            inPopup: choicesInPopup,
        }),
        [interactive, followUp, onChoose, choicesInPopup],
    );
    const typed = useTypewriter(turn.answer, turn.restored !== true);
    const language = useLanguage();
    const waiting = turn.permissions?.[0];
    const expired = isExpiredSession(turn.error);
    const canSwitchAccount = expired || isLimitError(turn.error ?? '');
    // * The CLI can report an error twice (as answer and as error).
    const duplicateError =
        isDuplicateLimitAnswer(turn) ||
        (expired &&
            turn.answer.trim() === turn.error?.trim() &&
            !turn.steps?.some((step) => step.kind !== 'text'));
    const startedAt = turn.startedAt ?? turnStartedAt(turn.id);
    const startedDate = startedAt === null ? null : new Date(startedAt);
    const formattedTime =
        startedDate === null
            ? null
            : startedDate.toLocaleTimeString(language, {
                  hour: 'numeric',
                  minute: '2-digit',
              });
    const answerReply = onReply &&
        turn.answer.trim() !== '' &&
        !duplicateError && (
            <button
                type="button"
                className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => onReply(turn.answer)}
            >
                {t('turn_view.reply')}
            </button>
        );

    return (
        <div className="min-w-0 space-y-3">
            <UserMessage prompt={turn.prompt} />
            {isHandoverTurn(turn) && (
                <p
                    role="status"
                    className="rounded-lg border bg-muted/40 px-3 py-2 text-sm"
                >
                    {t('limit_fallback.notice')}
                </p>
            )}
            {duplicateError ? null : turn.steps !== undefined &&
              turn.steps.length > 0 ? (
                <TurnSteps
                    steps={turn.steps}
                    sub={turn.sub}
                    running={turn.running}
                    changed={turn.changed}
                    choices={choices}
                    projectName={projectName}
                    waitingSubagentCount={waitingSubagentCount}
                />
            ) : (
                typed !== '' && (
                    <div className="flex min-w-0 items-start gap-2">
                        <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                            <MarkdownContent
                                content={typed}
                                choices={choices}
                            />
                        </div>
                    </div>
                )
            )}
            {turn.answer.trim() !== '' && !duplicateError && (
                <div
                    className={cn(
                        'flex items-center gap-3 text-xs text-muted-foreground',
                        turn.steps !== undefined &&
                            turn.steps.length > 0 &&
                            'pl-6',
                    )}
                >
                    {startedDate !== null && formattedTime !== null && (
                        <time dateTime={startedDate.toISOString()}>
                            {t('turn_view.time', { time: formattedTime })}
                        </time>
                    )}
                    {answerReply}
                </div>
            )}
            {turn.running && turn.answer === '' && turn.steps === undefined && (
                <Marker role="status">
                    <MarkerIcon>
                        <Sparkles className="animate-pulse text-primary motion-reduce:animate-none" />
                    </MarkerIcon>
                    <MarkerContent>{t('turn_view.answering')}</MarkerContent>
                    <span
                        aria-hidden="true"
                        className="flex items-center gap-1"
                    >
                        {[0, 150, 300].map((delay) => (
                            <span
                                key={delay}
                                style={{ animationDelay: `${delay}ms` }}
                                className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
                            />
                        ))}
                    </span>
                </Marker>
            )}
            {turn.error !== null && <TurnError error={turn.error} />}
            {turn.running && waiting !== undefined && (
                <div
                    role="group"
                    aria-label={t('turn_view.allow_ai')}
                    className="space-y-2 rounded-lg border bg-muted/40 p-3"
                >
                    <p className="font-medium">
                        {t('turn_view.allow_the_ai_to', { tool: waiting.tool })}
                    </p>
                    <p className="font-mono text-xs break-all text-muted-foreground">
                        {describeRequest(waiting)}
                    </p>
                    <div className="flex justify-end gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onPermission(turn, waiting, false)}
                        >
                            {t('turn_view.deny')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            onClick={() => onPermission(turn, waiting, true)}
                        >
                            {t('turn_view.allow')}
                        </Button>
                    </div>
                </div>
            )}
            {interactive && canSwitchAccount && (
                <AccountPicker turn={turn} onSwitchAccount={onSwitchAccount} />
            )}
            {pendingPrompts !== undefined && pendingPrompts.length > 0 && (
                <div role="status" className="space-y-2">
                    {pendingPrompts.map((item) => (
                        <div
                            key={item.id}
                            className="flex items-center justify-end gap-1"
                        >
                            <div className="flex items-center opacity-60 transition-opacity focus-within:opacity-100 hover:opacity-100">
                                {[
                                    {
                                        Icon: Undo2,
                                        label: t('chat_panel.waiting_restore'),
                                        onClick: onRestoreWaiting,
                                    },
                                    {
                                        Icon: X,
                                        label: t('chat_panel.waiting_remove'),
                                        onClick: onRemoveWaiting,
                                    },
                                ].map(({ Icon, label, onClick }) => (
                                    <Button
                                        key={label}
                                        type="button"
                                        variant="ghost"
                                        size="icon-xs"
                                        disabled={item.locked}
                                        aria-label={label}
                                        title={label}
                                        onClick={() => onClick?.(item.id)}
                                    >
                                        <Icon className="size-3.5" />
                                    </Button>
                                ))}
                            </div>
                            <UserMessage prompt={item.prompt} />
                        </div>
                    ))}
                    <p className="text-right text-xs text-muted-foreground">
                        {t('chat_panel.waiting_title', {
                            count: pendingPrompts.length,
                        })}
                    </p>
                </div>
            )}
        </div>
    );
});
