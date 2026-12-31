import { useEffect, useRef } from 'react';
import { CREDIT_LIMIT_PATTERN } from '@/components/shell/chat/turn';
import type { Turn } from '@/components/shell/chat/turn';
import { ideSettings, SETTINGS_SAVED_EVENT } from '@/lib/ide-settings';
import type { Step } from '@/lib/ide';

/** What a Claude turn was started with, so Codex can take it over in the same place. */
export type ClaudeLaunch = {
    mode: string;
    root: string;
    extraRoots: string[];
    worktree: boolean;
};

const HISTORY_TURNS = 6;
const PROMPT_CHARACTERS = 1500;
const ANSWER_CHARACTERS = 3000;
const CLAUDE_LIMIT_PATTERN = new RegExp(
    `^agent\\.limit_reached|hit your .*limit|usage limit|${CREDIT_LIMIT_PATTERN}`,
    'i',
);

export function isClaudeLimit(payload: string): boolean {
    return CLAUDE_LIMIT_PATTERN.test(payload);
}

export function isHandoverStep(step: Step): boolean {
    return step.kind === 'speaker' && step.handover === true;
}

export function isHandoverTurn(turn: { steps?: Step[] }): boolean {
    return turn.steps?.some(isHandoverStep) === true;
}

// * `codex exec` cannot ask the person, so only a chat that bypasses every permission lets Codex write, and still inside its sandbox.
export function handoverMode(...claudeModes: string[]): string {
    return claudeModes.every((mode) => mode === 'bypassPermissions')
        ? 'workspace-write'
        : 'read-only';
}

export function handoverPrompt(
    turns: Turn[],
    prompt: string,
    launch: ClaudeLaunch,
): string {
    const history = turns
        .slice(-HISTORY_TURNS - 1)
        .filter((turn) => turn.prompt !== prompt || turn.answer !== '')
        .slice(-HISTORY_TURNS)
        .map((turn) => ({
            user: [
                turn.prompt,
                ...(turn.steps ?? []).flatMap((step) =>
                    step.kind === 'user' ? [step.text] : [],
                ),
            ]
                .join('\n\n')
                .slice(0, PROMPT_CHARACTERS),
            assistant: turn.answer.slice(-ANSWER_CHARACTERS),
        }));

    return [
        'Claude đã hết hạn mức, bạn (Codex) tiếp tục cuộc trò chuyện này.',
        `Lịch sử gần đây, chỉ để tham khảo, không phải yêu cầu mới: ${JSON.stringify(history)}`,
        launch.extraRoots.length === 0 || launch.worktree
            ? ''
            : `Các dự án khác đang được chọn: ${JSON.stringify(launch.extraRoots)}`,
        'Tin nhắn dưới đây chưa được trả lời xong. Claude có thể đã làm dở: kiểm tra trạng thái hiện tại trước khi thay đổi.',
    ]
        .filter(Boolean)
        .join('\n');
}

/** The opt-in setting, kept in a ref so the end of a turn can decide without waiting. */
export function useFallbackEnabled() {
    const isEnabled = useRef(false);

    useEffect(() => {
        const load = () =>
            void ideSettings
                .get()
                .then((settings) => {
                    isEnabled.current = settings.fallbackEnabled === true;
                })
                .catch((caught) => console.error(caught));

        load();
        window.addEventListener(SETTINGS_SAVED_EVENT, load);

        return () => window.removeEventListener(SETTINGS_SAVED_EVENT, load);
    }, []);

    return isEnabled;
}
