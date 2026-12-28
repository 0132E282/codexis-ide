import { CircleX, Repeat, Reply, Sparkles } from 'lucide-react';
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
import { AttachmentView } from '@/components/shell/chat/attachment-view';
import {
    isDuplicateLimitAnswer,
    isLimitError,
    splitPrompt,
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

function HighlightedText({ text }: { text: string }) {
    return text
        .split(/((?:^|(?<=\s))\/[\w:-]+(?=\s|$))/g)
        .map((piece, index) =>
            index % 2 === 1 ? (
                <span key={index} className="font-medium text-primary">
                    {piece}
                </span>
            ) : (
                piece
            ),
        );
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
    const { text, files } = splitPrompt(turn.prompt);
    const waiting = turn.permissions?.[0];
    const hitLimit = isLimitError(turn.error ?? '');
    // * The CLI reports a limit twice (as answer and as error).
    const answerIsLimit = isDuplicateLimitAnswer(turn);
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
        !answerIsLimit && (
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
            <div className="ml-auto flex w-fit max-w-[85%] min-w-0 flex-col items-end gap-2">
                {files.length > 0 && (
                    <ul className="flex flex-wrap justify-end gap-2">
                        {files.map((file) => (
                            <li key={file.path}>
                                <AttachmentView
                                    path={file.path}
                                    name={file.name}
                                />
                            </li>
                        ))}
                    </ul>
                )}
                {text !== '' && (
                    <div className="flex min-w-0 items-start gap-2">
                        <p className="max-h-80 min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl bg-muted px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                            <HighlightedText text={text} />
                        </p>
                    </div>
                )}
            </div>
            {answerIsLimit ? null : turn.steps !== undefined &&
              turn.steps.length > 0 ? (
                <TurnSteps
                    steps={turn.steps}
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
            {turn.answer.trim() !== '' && !answerIsLimit && (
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
            {interactive && hitLimit && (
                <AccountPicker turn={turn} onSwitchAccount={onSwitchAccount} />
            )}
        </div>
    );
});
