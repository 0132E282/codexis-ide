import type { Turn } from '@/components/shell/chat/turn';
import { ideAuth } from '@/lib/ide-auth';
import { ideProfiles } from '@/lib/ide-profiles';

export function isExpiredSession(error: string | null): boolean {
    return /OAuth session expired and could not be refreshed/i.test(
        error ?? '',
    );
}

export async function selectRetryAccount(
    turn: Turn,
    tried: number[],
    isCurrent: () => boolean,
): Promise<number[] | null> {
    const { cli } = turn;

    // A relay error belongs to another CLI. Never replay tools or accepted follow-ups.
    if (
        (cli !== 'claude' && cli !== 'codex') ||
        !isExpiredSession(turn.error) ||
        turn.steps?.some(
            (step) =>
                step.kind === 'tool' ||
                step.kind === 'user' ||
                (step.kind === 'speaker' && !step.handover),
        )
    ) {
        return null;
    }

    const profiles = (await ideProfiles.list()).filter(
        (profile) => profile.cli === cli,
    );
    const excluded = new Set(tried);
    const active = profiles.find((profile) => profile.active);

    if (!active || !isCurrent()) return null;

    excluded.add(active.id);

    for (const { id } of profiles) {
        if (!isCurrent()) return null;
        if (excluded.has(id)) continue;

        excluded.add(id);
        try {
            const status = await ideAuth.statusProfile(cli, id);

            if (!status.installed || !status.loggedIn) continue;

            const limits = await (cli === 'claude'
                ? ideAuth.claudeUsage(id)
                : ideAuth.codexUsage(id));

            if (limits?.some((limit) => limit.percent >= 100)) continue;
        } catch (caught) {
            console.error(caught);
            continue;
        }

        // The status checks can take seconds. Respect a manual change in the meantime.
        const current = (await ideProfiles.list()).find(
            (profile) => profile.cli === cli && profile.active,
        );

        if (!isCurrent() || current?.id !== active.id) return null;

        await ideProfiles.select(cli, id);
        return [...excluded];
    }

    return null;
}
