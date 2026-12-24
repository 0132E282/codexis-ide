import { ArrowUp, Folder, Mic, Plus, Volume2, X } from 'lucide-react';
import { memo, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { useSpeechInput } from '@/hooks/use-speech-input';
import { shutdownSpeech, useSpeechOutput } from '@/hooks/use-speech-output';
import { setVoiceReply, useVoiceReply } from '@/hooks/use-voice-preferences';
import { VoicePopup } from '@/components/shell/chat/voice-wave';
import { followMicrophone } from '@/lib/voice-level';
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
import { cn } from '@/lib/utils';
import {
    CHAT_PASTE_FILE_THRESHOLD,
    CHAT_PROMPT_MAX_LENGTH,
} from '@/lib/limits';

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
    freshAnswer,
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
    freshAnswer: { id: string; text: string } | null;
    popup?: ReactNode;
}) {
    const typed = useRef(value);

    typed.current = value;

    const dictation = useSpeechInput((phrase) => {
        if (phrase === '') {
            return;
        }

        typed.current =
            typed.current === '' || /\s$/.test(typed.current)
                ? typed.current + phrase
                : `${typed.current} ${phrase}`;
        onChange(typed.current);
    }, !busy);
    const reading = useSpeechOutput(lastAnswer);
    const voiceReply = useVoiceReply();
    const { speak: speakReply, stop: stopReading } = reading;
    const seenAnswer = useRef<string | null>(null);

    useEffect(() => {
        if (freshAnswer === null || seenAnswer.current === freshAnswer.id) {
            return;
        }

        seenAnswer.current = freshAnswer.id;

        if (voiceReply) {
            speakReply(freshAnswer.text);
        }
    }, [freshAnswer, voiceReply, speakReply]);

    const {
        listening,
        failed: dictationFailed,
        stop: stopDictation,
    } = dictation;

    useEffect(() => {
        if (!voiceReply) {
            return;
        }

        void followMicrophone(listening);

        return () => {
            void followMicrophone(false);
        };
    }, [voiceReply, listening]);

    useEffect(() => {
        if (!listening && !reading.active) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                stopDictation();
                stopReading();
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [listening, reading.active, stopDictation, stopReading]);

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
            stopDictation();
            stopReading();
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
    const input = useRef<HTMLTextAreaElement>(null);
    const previousFocusRequest = useRef(focusRequest ?? 0);

    useEffect(() => {
        const request = focusRequest ?? 0;

        if (request !== previousFocusRequest.current) {
            previousFocusRequest.current = request;
            input.current?.focus();
        }
    }, [focusRequest]);

    return (
        <form
            onSubmit={submit}
            data-testid="chat-composer"
            className="relative mx-auto w-[calc(100%_-_2rem)] max-w-3xl pb-4"
        >
            {topControls !== undefined && topControls !== null && (
                <div className="mb-2 min-w-0">{topControls}</div>
            )}
            {voiceReply && (listening || reading.active || dictationFailed) ? (
                <VoicePopup
                    label={
                        listening
                            ? t('voice_transcript.listening')
                            : reading.active
                              ? t('voice_transcript.reading')
                              : t('voice_transcript.failed')
                    }
                    reading={reading.active}
                    failed={!listening && !reading.active}
                    onClose={() => {
                        stopDictation();

                        if (reading.active) {
                            reading.stop();
                        }
                    }}
                />
            ) : (
                popup
            )}
            {project !== null && (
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
                className="relative @container cursor-text rounded-2xl border border-border/70 bg-card/80 p-3 shadow-sm transition-shadow duration-150 ease-out focus-within:ring-2 focus-within:ring-primary/15 motion-reduce:transition-none sm:p-4"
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
                <textarea
                    ref={input}
                    value={
                        dictation.interim === ''
                            ? value
                            : `${value}${value === '' || /\s$/.test(value) ? '' : ' '}${dictation.interim}`
                    }
                    maxLength={CHAT_PROMPT_MAX_LENGTH}
                    onChange={(event) => {
                        onChange(event.target.value);
                        setActiveSuggestion(0);
                        setDismissed(false);
                    }}
                    onPaste={(event) => {
                        const { clipboardData } = event;
                        const files = pastedFiles(clipboardData);
                        const pastedText = clipboardData.getData('text/plain');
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
                                    (activeSuggestion + 1) % suggestions.length,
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

                            if (event.key === 'Enter' || event.key === 'Tab') {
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
                        listening
                            ? t('voice_transcript.speak')
                            : t('composer.message_the_ai_assistant')
                    }
                    className="block w-full resize-none bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
                />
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
                                reading.failure !== null
                                    ? t('composer.speech_output_failed', {
                                          reason: reading.failure,
                                      })
                                    : t('composer.voice_reply')
                            }
                            disabled={!reading.supported}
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
                                    reading.toggle();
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
                            aria-pressed={dictation.listening}
                            title={
                                !dictation.supported
                                    ? t('composer.no_speech_input')
                                    : dictation.failed
                                      ? t('composer.speech_input_failed')
                                      : t('composer.record')
                            }
                            disabled={!dictation.supported || busy}
                            onClick={dictation.toggle}
                            className={cn(
                                'text-muted-foreground',
                                dictation.listening &&
                                    'animate-pulse text-red-500 motion-reduce:animate-none',
                                !dictation.listening &&
                                    dictation.failed &&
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
