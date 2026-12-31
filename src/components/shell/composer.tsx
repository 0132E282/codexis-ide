import { ArrowUp, Folder, Mic, Plus, Volume2, X } from 'lucide-react';
import { memo, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { shutdownSpeech } from '@/hooks/use-speech-output';
import type { VoiceConversation } from '@/hooks/use-voice-conversation';
import { setVoiceReply, useVoiceReply } from '@/hooks/use-voice-preferences';
import { VoicePopup } from '@/components/shell/chat/voice-wave';
import {
    pastedFiles,
    pastedPaths,
    type Attachment,
} from '@/components/shell/chat/attachment';
import { AttachmentList } from '@/components/shell/chat/attachment-list';
import { MODES } from '@/components/shell/chat/cli-options';
import {
    builtinCommandOf,
    type BuiltinCommand,
} from '@/components/shell/chat/builtin-commands';
import { ComposerTools } from '@/components/shell/chat/composer-tools';
import { Inert } from '@/components/shell/chat/inert-button';
import { ModelMenu } from '@/components/shell/chat/model-menu';
import { SuggestionList } from '@/components/shell/chat/suggestion-list';
import { useCommandSuggestions } from '@/components/shell/chat/use-command-suggestions';
import { Button } from '@/components/ui/button';
import { referenceForPaste } from '@/lib/editor-copy';
import type {
    AgentCli,
    ClaudeReasoningEffort,
    CodexReasoningEffort,
} from '@/lib/ide';
import type { ToolEntry } from '@/lib/ide-tools';
import { t } from '@/lib/i18n';
import { isImeEvent } from '@/lib/ime-event';
import { cn } from '@/lib/utils';
import {
    CHAT_PASTE_FILE_THRESHOLD,
    CHAT_PROMPT_MAX_LENGTH,
} from '@/lib/limits';

const TEXTAREA_BOX =
    'whitespace-pre-wrap break-words px-1 py-1.5 text-sm leading-5 [overflow-wrap:anywhere]';
const COMMAND_PATTERN = /^\/[\w:-]+/;

export { MODES, pastedPaths };
export type { Attachment };

export const Composer = memo(function Composer({
    project,
    onClearProject,
    topControls,
    toolbarControls,
    focusRequest,
    value,
    onChange,
    onSubmit,
    busy,
    onStop,
    onCommand,
    cli,
    model,
    onChoose,
    codexReasoningEffort,
    onCodexReasoningEffortChange,
    claudeReasoningEffort,
    onClaudeReasoningEffortChange,
    onAddFiles,
    attachments,
    attachError,
    onPasteFiles,
    onPastePaths,
    onPasteReference,
    onRemoveAttachment,
    lastAnswer,
    voice,
    popup,
}: {
    project: string | null;
    onClearProject: () => void;
    topControls?: ReactNode;
    toolbarControls?: ReactNode;
    focusRequest?: number;
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    busy: boolean;
    onStop: () => void;
    onCommand: (command: BuiltinCommand) => void;
    cli: AgentCli;
    model: string | null;
    onChoose: (cli: AgentCli, model: string | null) => void;
    codexReasoningEffort: CodexReasoningEffort;
    onCodexReasoningEffortChange: (effort: CodexReasoningEffort) => void;
    claudeReasoningEffort: ClaudeReasoningEffort;
    onClaudeReasoningEffortChange: (effort: ClaudeReasoningEffort) => void;
    onAddFiles: () => void;
    attachments: Attachment[];
    attachError: string | null;
    onPasteFiles: (files: File[]) => void;
    onPastePaths: (paths: string[]) => void;
    onPasteReference: (reference: string) => void;
    onRemoveAttachment: (id: string) => void;
    lastAnswer: string;
    voice: VoiceConversation;
    popup?: ReactNode;
}) {
    const voiceReply = useVoiceReply();
    const showsVoice =
        voice.isActive ||
        (voiceReply && (voice.listening || voice.isReading || voice.failed));
    const hidesSurface =
        voice.isActive || (voiceReply && (voice.listening || voice.isReading));

    const canSend = value.trim() !== '' || attachments.length > 0;
    const submit = (event: FormEvent) => {
        event.preventDefault();

        const command =
            attachments.length === 0 ? builtinCommandOf(value) : null;

        if (command !== null) {
            onChange('');
            onCommand(command);

            return;
        }

        if (canSend) {
            voice.end();
            onSubmit();
        }
    };
    const {
        prefix,
        suggestions,
        activeSuggestion,
        setActiveSuggestion,
        setDismissed,
        menuOpen,
        completed,
    } = useCommandSuggestions(value);
    const pick = (entry: ToolEntry) => {
        onChange(completed(entry));
        setActiveSuggestion(0);
    };
    const overlay = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const previousFocusRequest = useRef(focusRequest ?? 0);

    useEffect(() => {
        const request = focusRequest ?? 0;

        if (request !== previousFocusRequest.current) {
            previousFocusRequest.current = request;
            input.current?.focus();
        }
    }, [focusRequest]);

    const shownValue =
        voice.interim === ''
            ? value
            : `${value}${value === '' || /\s$/.test(value) ? '' : ' '}${voice.interim}`;
    const command = COMMAND_PATTERN.exec(shownValue)?.[0] ?? null;

    return (
        <form
            onSubmit={submit}
            data-testid="chat-composer"
            className="relative mx-auto w-[calc(100%_-_2rem)] max-w-3xl pb-4"
        >
            {popup}
            {showsVoice && (
                <VoicePopup
                    label={
                        voice.listening
                            ? t('voice_transcript.listening')
                            : voice.isReading
                              ? t('voice_transcript.reading')
                              : voice.failed
                                ? t('voice_transcript.failed')
                                : (voice.activity ??
                                  t('voice_transcript.listening'))
                    }
                    reading={voice.isReading}
                    failed={voice.failed && !voice.isReading}
                    onStopReading={voice.stopReading}
                    onClose={voice.end}
                />
            )}
            {!voice.isActive &&
                topControls !== undefined &&
                topControls !== null && (
                    <div className="mb-2 min-w-0">{topControls}</div>
                )}
            {!voice.isActive && project !== null && (
                <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-9 items-center gap-2 rounded-md bg-card px-3 text-sm">
                        <Folder
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground"
                        />
                        <span className="truncate">{project}</span>
                        <button
                            type="button"
                            aria-label={t('composer.deselect_project')}
                            onClick={onClearProject}
                            className="rounded-sm text-muted-foreground transition-colors duration-150 hover:text-foreground motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            <X aria-hidden="true" className="size-3.5" />
                        </button>
                    </span>
                    <Inert
                        label={t('composer.add_project')}
                        className="text-muted-foreground"
                    >
                        <Plus aria-hidden="true" />
                    </Inert>
                </div>
            )}
            <div
                data-testid="chat-composer-surface"
                className={cn(
                    'relative @container cursor-text rounded-[1.5rem] border border-border/70 bg-card/80 p-3 shadow-sm transition-shadow duration-150 ease-out focus-within:ring-2 focus-within:ring-primary/15 motion-reduce:transition-none sm:p-4',
                    hidesSurface && 'hidden',
                )}
                onMouseDown={(event) => {
                    if (
                        event.target === event.currentTarget ||
                        (event.target instanceof HTMLElement &&
                            event.target.dataset.focusInput !== undefined)
                    ) {
                        event.preventDefault();
                        input.current?.focus();
                    }
                }}
            >
                <AttachmentList
                    attachments={attachments}
                    attachError={attachError}
                    onRemove={onRemoveAttachment}
                />
                {menuOpen && (
                    <SuggestionList
                        prefix={prefix}
                        suggestions={suggestions}
                        activeSuggestion={activeSuggestion}
                        onPick={pick}
                    />
                )}
                <div className="relative">
                    {command !== null && (
                        <div
                            ref={overlay}
                            aria-hidden="true"
                            className={cn(
                                TEXTAREA_BOX,
                                'absolute inset-0 overflow-hidden',
                            )}
                        >
                            <span className="text-primary">{command}</span>
                            {shownValue.slice(command.length)}
                        </div>
                    )}
                    <textarea
                        ref={input}
                        value={shownValue}
                        onScroll={(event) => {
                            if (overlay.current !== null) {
                                overlay.current.scrollTop =
                                    event.currentTarget.scrollTop;
                            }
                        }}
                        maxLength={CHAT_PROMPT_MAX_LENGTH}
                        onChange={(event) => {
                            onChange(event.target.value);
                            setActiveSuggestion(0);
                            setDismissed(false);
                        }}
                        onPaste={(event) => {
                            const { clipboardData } = event;
                            const files = pastedFiles(clipboardData);
                            const pastedText =
                                clipboardData.getData('text/plain');
                            const paths = pastedPaths(pastedText);
                            const reference = referenceForPaste(pastedText);

                            if (files.length > 0) {
                                event.preventDefault();
                                onPasteFiles(files);
                            } else if (reference !== null) {
                                event.preventDefault();
                                onPasteReference(reference);
                            } else if (paths.length > 0) {
                                event.preventDefault();
                                onPastePaths(paths);
                            } else if (
                                pastedText.length > CHAT_PASTE_FILE_THRESHOLD
                            ) {
                                event.preventDefault();
                                onPasteFiles([
                                    new File([pastedText], 'pasted-text.txt', {
                                        type: 'text/plain',
                                    }),
                                ]);
                            }
                        }}
                        onKeyDown={(event) => {
                            if (isImeEvent(event)) {
                                return;
                            }

                            if (
                                busy &&
                                event.ctrlKey &&
                                event.key.toLowerCase() === 'c' &&
                                event.currentTarget.selectionStart ===
                                    event.currentTarget.selectionEnd
                            ) {
                                event.preventDefault();
                                onStop();

                                return;
                            }

                            if (menuOpen) {
                                if (event.key === 'ArrowDown') {
                                    event.preventDefault();
                                    setActiveSuggestion(
                                        (activeSuggestion + 1) %
                                            suggestions.length,
                                    );

                                    return;
                                }

                                if (event.key === 'ArrowUp') {
                                    event.preventDefault();
                                    setActiveSuggestion(
                                        (activeSuggestion +
                                            suggestions.length -
                                            1) %
                                            suggestions.length,
                                    );

                                    return;
                                }

                                if (
                                    event.key === 'Enter' ||
                                    event.key === 'Tab'
                                ) {
                                    event.preventDefault();
                                    pick(suggestions[activeSuggestion]);

                                    return;
                                }

                                if (event.key === 'Escape') {
                                    setDismissed(true);

                                    return;
                                }
                            }

                            if (event.key === 'Enter' && !event.shiftKey) {
                                event.preventDefault();
                                event.currentTarget.form?.requestSubmit();
                            }
                        }}
                        rows={2}
                        aria-label={t('composer.message')}
                        placeholder={
                            voice.listening
                                ? t('voice_transcript.speak')
                                : t('composer.message_the_ai_assistant')
                        }
                        className={cn(
                            TEXTAREA_BOX,
                            'relative block w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground',
                            command !== null &&
                                'text-transparent caret-foreground selection:bg-primary/20',
                        )}
                    />
                </div>
                <div
                    data-focus-input
                    className="@container mt-2 flex items-center gap-1"
                >
                    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                        {project === null ? (
                            <ComposerTools
                                busy={busy}
                                onAddFiles={onAddFiles}
                            />
                        ) : (
                            <Inert
                                label={t('common.add')}
                                className="text-muted-foreground"
                            >
                                <Plus aria-hidden="true" />
                            </Inert>
                        )}
                        {toolbarControls}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center justify-end gap-1">
                        <ModelMenu
                            busy={busy}
                            cli={cli}
                            model={model}
                            onChoose={onChoose}
                            codexReasoningEffort={codexReasoningEffort}
                            onCodexReasoningEffortChange={
                                onCodexReasoningEffortChange
                            }
                            claudeReasoningEffort={claudeReasoningEffort}
                            onClaudeReasoningEffortChange={
                                onClaudeReasoningEffortChange
                            }
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('composer.voice_reply')}
                            aria-pressed={voiceReply}
                            title={
                                voice.readingFailure !== null
                                    ? t('composer.speech_output_failed', {
                                          reason: voice.readingFailure,
                                      })
                                    : t('composer.voice_reply')
                            }
                            disabled={!voice.readingSupported}
                            onClick={() => {
                                const next = !voiceReply;

                                setVoiceReply(next);

                                if (!next) {
                                    shutdownSpeech();
                                }
                            }}
                            onContextMenu={(event) => {
                                event.preventDefault();

                                if (lastAnswer.trim() !== '') {
                                    voice.toggleReading();
                                }
                            }}
                            className={cn(
                                'text-muted-foreground',
                                voiceReply &&
                                    'bg-accent text-accent-foreground',
                            )}
                        >
                            <Volume2 aria-hidden="true" />
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('composer.record')}
                            aria-pressed={voice.listening}
                            title={
                                !voice.supported
                                    ? t('composer.no_speech_input')
                                    : voice.failed
                                      ? t('composer.speech_input_failed')
                                      : t('composer.record')
                            }
                            disabled={!voice.supported || busy}
                            onClick={voice.toggleMic}
                            className={cn(
                                'text-muted-foreground',
                                voice.listening &&
                                    'animate-pulse text-red-500 motion-reduce:animate-none',
                                !voice.listening &&
                                    voice.failed &&
                                    'text-amber-500',
                            )}
                        >
                            <Mic aria-hidden="true" />
                        </Button>
                        <Button
                            type="submit"
                            size="icon-sm"
                            disabled={!canSend}
                            aria-label={t('common.send')}
                            className="rounded-full transition-[color,background-color,opacity,transform] duration-150 ease-out active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                        >
                            <ArrowUp aria-hidden="true" />
                        </Button>
                    </span>
                </div>
            </div>
        </form>
    );
});
