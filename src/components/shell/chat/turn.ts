import type { ContextUsage } from '@/components/shell/chat/turn-events';
import type { AgentCli, ChangedFile, ChatHistory, Step } from '@/lib/ide';

export type PermissionRequest = {
    id: string;
    tool: string;
    description: string | null;
    input: Record<string, unknown>;
};

export type Turn = {
    id: string;
    startedAt?: number;
    prompt: string;
    answer: string;
    error: string | null;
    running: boolean;
    cli: AgentCli;
    steps?: Step[];
    sub?: Record<string, Step[]>;
    changed?: ChangedFile[];
    permissions?: PermissionRequest[];
    context?: ContextUsage;
    restored?: boolean;
};

/** New turn IDs contain their creation time in base 36 for old saved chats. */
export function turnStartedAt(id: string): number | null {
    const match = /^run-([0-9a-z]+)-\d+$/.exec(id);

    if (match === null) {
        return null;
    }

    const timestamp = Number.parseInt(match[1], 36);

    return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null;
}

export const CREDIT_LIMIT_PATTERN =
    'out of credits|insufficient credits|add credits';
const LIMIT_PATTERN = new RegExp(
    `hit your .*limit|usage limit|limit reached|rate limit|${CREDIT_LIMIT_PATTERN}|hết hạn mức`,
    'i',
);
const MAX_LIMIT_ANSWER_CHARACTERS = 200;

export function isLimitError(text: string): boolean {
    return LIMIT_PATTERN.test(text);
}

export function isDuplicateLimitAnswer(turn: Turn): boolean {
    return (
        turn.error !== null &&
        turn.answer.length < MAX_LIMIT_ANSWER_CHARACTERS &&
        isLimitError(turn.answer)
    );
}

const OLD_TOOL_LINES = /^> ⚙ .*$/gm;

const ATTACHMENT_LINE = /^@(\/.+)$/;
const SAVED_PREFIX = /^[0-9a-f]{8}-/;

export function splitPrompt(prompt: string) {
    const files: { path: string; name: string }[] = [];
    const lines: string[] = [];

    for (const line of prompt.split('\n')) {
        const image = /^!\[(?:\\.|[^\]\\])*\]\((\/.+)\)$/.exec(line);
        let path = ATTACHMENT_LINE.exec(line)?.[1].trim();
        if (image) {
            try {
                path = decodeURI(image[1]);
            } catch {
                path = undefined;
            }
        }

        if (path === undefined) {
            lines.push(line);
        } else {
            const base = path.split('/').pop() ?? path;

            if (!files.some((file) => file.path === path)) {
                files.push({ path, name: base.replace(SAVED_PREFIX, '') });
            }
        }
    }

    return { text: lines.join('\n').trim(), files };
}

function parseSteps(saved: string | null | undefined): Step[] | undefined {
    if (saved === null || saved === undefined || saved === '') {
        return undefined;
    }

    try {
        const steps: unknown = JSON.parse(saved);

        return Array.isArray(steps) && steps.length > 0
            ? (steps as Step[])
            : undefined;
    } catch {
        return undefined;
    }
}

function parseContext(
    saved: string | null | undefined,
): ContextUsage | undefined {
    if (saved === null || saved === undefined || saved === '') {
        return undefined;
    }

    try {
        return JSON.parse(saved) as ContextUsage;
    } catch {
        return undefined;
    }
}

export function restoreContext(history: ChatHistory): ContextUsage | null {
    const saved = [...history.turns]
        .reverse()
        .map((turn) => parseContext(turn.context))
        .find((usage) => usage !== undefined);

    return saved ?? null;
}

export function restoreTurns(history: ChatHistory): Turn[] {
    return history.turns.map(({ steps, context, ...turn }) => ({
        ...turn,
        startedAt: turnStartedAt(turn.id) ?? undefined,
        context: parseContext(context),
        steps: parseSteps(steps),
        answer: turn.answer
            .replace(OLD_TOOL_LINES, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim(),
        running: false,
        restored: true,
    }));
}
