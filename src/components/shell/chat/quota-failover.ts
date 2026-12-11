import type { Turn } from '@/components/shell/chat/turn';

import type { ContextUsage } from '@/components/shell/chat/turn-events';

import type { AgentCli, ChangedFile, Subagent } from '@/lib/ide';

import { ideAuth } from '@/lib/ide-auth';

import type { Profile } from '@/lib/ide-profiles';

import { ideProfiles } from '@/lib/ide-profiles';

import { ideUsage } from '@/lib/ide-usage';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

export type Waiting = {
    prompt: string;
    cli: AgentCli;
    conversation: number | null;
};

export type FailoverCli = Extract<AgentCli, 'claude' | 'codex' | 'antigravity'>;

export type QuotaAttempt = { cli: FailoverCli; profile: number };

export type StartTurn = (
    prompt: string,
    target: AgentCli,
    tried: AgentCli[],
    fromComposer: boolean,
    profile?: number,
    sharedFailoverChain?: Set<string>,
) => void;

export const FAILOVER_ORDER: FailoverCli[] = ['claude', 'codex', 'antigravity'];

export const isFailoverCli = (cli: AgentCli): cli is FailoverCli =>
    cli === 'claude' || cli === 'codex' || cli === 'antigravity';

export const attemptKey = ({ cli, profile }: QuotaAttempt) =>
    `${cli}:${profile}`;

export const recordUsage = (
    turn: Turn,
    model: string | null,
    profile?: number,
): Promise<boolean> =>
    ideUsage
        .record({
            cli: turn.cli,
            profile,
            promptCharacters: turn.prompt.length,
            answerCharacters: turn.answer.length,
            model,
            error: turn.error,
        })
        .catch(() => false);

export function orderedProfiles(profiles: Profile[], cli: FailoverCli) {
    return profiles
        .filter((profile) => profile.cli === cli)
        .sort((left, right) => Number(right.active) - Number(left.active));
}

export async function nextQuotaAttempt(
    currentCli: FailoverCli,
    tried: Set<string>,
): Promise<QuotaAttempt | null> {
    const profiles = await ideProfiles.list().catch(() => []);
    const startIndex = FAILOVER_ORDER.indexOf(currentCli);
    const candidates = FAILOVER_ORDER.slice(startIndex).flatMap((cli) =>
        orderedProfiles(profiles, cli)
            .map((profile) => ({ cli, profile: profile.id }))
            .filter((attempt) => !tried.has(attemptKey(attempt))),
    );
    const available = await Promise.all(
        candidates.map(async (attempt) => {
            try {
                const [status, usage] = await Promise.all([
                    ideAuth.statusProfile(attempt.cli, attempt.profile),
                    ideUsage.statsProfile(attempt.cli, attempt.profile),
                ]);

                return status.loggedIn && !usage.limitReached ? attempt : null;
            } catch {
                return null;
            }
        }),
    );

    return available.find((attempt) => attempt !== null) ?? null;
}

export function changeSignature(file: ChangedFile): string {
    return `${file.status}:${file.added}:${file.removed}`;
}

export type RunSession = {
    setTurns: Dispatch<SetStateAction<Turn[]>>;
    setContext: Dispatch<SetStateAction<ContextUsage | null>>;
    setSubagents: Dispatch<SetStateAction<Subagent[]>>;
    sessions: MutableRefObject<Partial<Record<AgentCli, string>>>;
    workspace: MutableRefObject<string | null>;
    conversation: MutableRefObject<number | null>;
};
