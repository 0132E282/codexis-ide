import { useEffect, useMemo, useRef, useState } from 'react';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import type { Turn } from '@/components/shell/chat/turn';
import { useSpeechInput } from '@/hooks/use-speech-input';
import { useSpeechOutput } from '@/hooks/use-speech-output';
import { useVoiceReply } from '@/hooks/use-voice-preferences';
import { t } from '@/lib/i18n';
import { followMicrophone } from '@/lib/voice-level';

const SEND_PAUSE_MS = 1500;
const LISTEN_AGAIN_MS = 400;

function currentActivity(turn: Turn | undefined): string {
    const step = [...(turn?.steps ?? [])]
        .reverse()
        .find((item) => item.kind === 'tool' && item.status === 'running');

    return step?.kind === 'tool'
        ? step.description || step.name
        : t('voice_transcript.thinking');
}

export function useVoiceConversation({
    value,
    onChange,
    onSend,
    busy,
    lastTurn,
    lastAnswer,
    freshAnswer,
    promptId,
    conversation,
    newChat,
}: {
    value: string;
    onChange: (value: string) => void;
    onSend: () => void;
    busy: boolean;
    lastTurn: Turn | undefined;
    lastAnswer: string;
    freshAnswer: { id: string; text: string } | null;
    promptId: string | null;
    conversation: object;
    newChat: number;
}) {
    const [isActive, setIsActive] = useState(false);
    const activeRef = useRef(isActive);
    const typed = useRef(value);
    const hasSpoken = useRef(false);

    typed.current = value;

    useEffect(() => {
        activeRef.current = isActive;
    }, [isActive]);

    const voiceReply = useVoiceReply();
    const reading = useSpeechOutput(lastAnswer);
    const { speak: speakReply, stop: stopReading, active: isReading } = reading;
    const dictation = useSpeechInput(
        (phrase) => {
            if (phrase === '') {
                return;
            }

            hasSpoken.current = true;
            typed.current =
                typed.current === '' || /\s$/.test(typed.current)
                    ? typed.current + phrase
                    : `${typed.current} ${phrase}`;
            onChange(typed.current);
        },
        !busy && !(isActive && isReading),
    );
    const {
        supported,
        listening,
        interim,
        failed,
        start: startDictation,
        stop: stopDictation,
        toggle: toggleDictation,
    } = dictation;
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

    useEffect(() => {
        if (!voiceReply) {
            return;
        }

        void followMicrophone(listening);

        return () => {
            void followMicrophone(false);
        };
    }, [voiceReply, listening]);

    const leave = useStableCallback(() => {
        activeRef.current = false;
        hasSpoken.current = false;
        setIsActive(false);
        stopDictation();
    });
    const end = useStableCallback(() => {
        leave();
        stopReading();
    });
    const toggleMic = useStableCallback(() => {
        if (voiceReply && !listening) {
            hasSpoken.current = false;
            setIsActive(true);
            startDictation();
        } else {
            toggleDictation();
        }
    });
    const toggleReading = useStableCallback(reading.toggle);

    useEffect(
        () => () => {
            if (activeRef.current) {
                end();
            }
        },
        [conversation, newChat, end],
    );

    useEffect(() => {
        if (promptId !== null && activeRef.current) {
            leave();
        }
    }, [promptId, leave]);

    useEffect(() => {
        if (!voiceReply && activeRef.current) {
            end();
        }
    }, [voiceReply, end]);

    if (isActive && failed) {
        setIsActive(false);
    }

    const isIdle = isActive && !busy && !isReading && !listening && !failed;

    useEffect(() => {
        if (!isIdle) {
            return;
        }

        const timer = window.setTimeout(startDictation, LISTEN_AGAIN_MS);

        return () => window.clearTimeout(timer);
    }, [isIdle, startDictation]);

    useEffect(() => {
        if (
            !isActive ||
            busy ||
            isReading ||
            interim !== '' ||
            !hasSpoken.current ||
            value.trim() === ''
        ) {
            return;
        }

        const timer = window.setTimeout(() => {
            hasSpoken.current = false;

            if (value.trim().startsWith('/')) {
                leave();

                return;
            }

            stopDictation();
            onSend();
        }, SEND_PAUSE_MS);

        return () => window.clearTimeout(timer);
    }, [
        isActive,
        busy,
        isReading,
        interim,
        value,
        leave,
        stopDictation,
        onSend,
    ]);

    useEffect(() => {
        if (!isActive && !listening && !isReading) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                end();
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [isActive, listening, isReading, end]);

    const activity = isActive && busy ? currentActivity(lastTurn) : null;

    return useMemo(
        () => ({
            isActive,
            activity,
            supported,
            listening,
            interim,
            failed,
            isReading,
            readingSupported: reading.supported,
            readingFailure: reading.failure,
            toggleMic,
            toggleReading,
            stopReading,
            end,
        }),
        [
            isActive,
            activity,
            supported,
            listening,
            interim,
            failed,
            isReading,
            reading.supported,
            reading.failure,
            toggleMic,
            toggleReading,
            stopReading,
            end,
        ],
    );
}

export type VoiceConversation = ReturnType<typeof useVoiceConversation>;
