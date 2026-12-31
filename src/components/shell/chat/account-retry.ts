import type { Turn } from '@/components/shell/chat/turn';
import { ideAuth } from '@/lib/ide-auth';

export function isExpiredSession(error: string | null): boolean {
    return /OAuth session expired and could not be refreshed/i.test(
        error ?? '',
    );
}

export async function selectRetryAccount(
    turn: Turn,
    tried: number[],
    isCurrent: () => boolean,
) {
    const { cli, error, steps = [] } = turn;
    if (!error || (cli !== 'claude' && cli !== 'codex' && cli !== 'antigravity'))
        return null;
    const candidate = await ideAuth.retryCandidate({
        cli,
        error,
        tried,
        hasRelay: steps.some((step) => step.kind === 'speaker' && !step.handover),
        hasToolsOrFollowups: steps.some((step) => step.kind === 'tool' || step.kind === 'user'),
    });
    // The user can stop or leave the conversation while Rust probes other accounts.
    if (!candidate || !isCurrent()) return null;
    return (await ideAuth.applyCandidate(cli, candidate)) ? candidate : null;
}
