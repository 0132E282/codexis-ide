import { translateError } from '@/lib/i18n';

import { errorText } from '@/lib/ide';

import { type Profile } from '@/lib/ide-profiles';

import { type SessionCleanupCli } from '@/lib/ide-session-cleanup';

export const PROVIDER_LABELS: Record<SessionCleanupCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
};

export function describeError(caught: unknown): string {
    return caught instanceof Error
        ? caught.message
        : translateError(errorText(caught));
}

export const profileKeyOf = (profile: { cli: string; id: number }) =>
    `${profile.cli}:${profile.id}`;

export const sumBytes = (items: { sizeBytes: number }[]) =>
    items.reduce((total, item) => total + item.sizeBytes, 0);

export function isSessionProfile(profile: Profile): profile is Profile & {
    cli: SessionCleanupCli;
} {
    return profile.cli === 'claude' || profile.cli === 'codex';
}
