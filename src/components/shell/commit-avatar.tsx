import { GitCommitHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { GitCommit } from '@/lib/ide';
import type { GithubProfile } from '@/lib/ide-auth';
import { cn } from '@/lib/utils';

const NOREPLY_EMAIL = /^(?:(\d+)\+)?([^@+\s]+)@users\.noreply\.github\.com$/i;

export function parseGithubAuthor(
    email: string,
): { login: string; id: string | undefined } | null {
    const match = NOREPLY_EMAIL.exec(email.trim());

    return match === null ? null : { id: match[1], login: match[2] };
}

function getGithubAvatarUrl(email: string): string | null {
    const author = parseGithubAuthor(email);

    if (author === null) {
        return null;
    }

    return author.id !== undefined
        ? `https://avatars.githubusercontent.com/u/${author.id}?s=40`
        : `https://github.com/${author.login}.png?size=40`;
}

export function isProfileAuthor(
    commit: GitCommit,
    profile: GithubProfile,
): boolean {
    const email = commit.authorEmail.trim().toLowerCase();
    const name = commit.authorName.trim().toLowerCase();

    return (
        (profile.email !== '' && email === profile.email.toLowerCase()) ||
        (profile.name !== '' && name === profile.name.toLowerCase()) ||
        name === profile.login.toLowerCase() ||
        parseGithubAuthor(email)?.login.toLowerCase() ===
            profile.login.toLowerCase()
    );
}

export function CommitAvatar({
    name,
    email,
    ownAvatar,
    sizeClassName = 'size-5',
}: {
    name: string;
    email: string;
    ownAvatar: string;
    sizeClassName?: string;
}) {
    const url = ownAvatar !== '' ? ownAvatar : getGithubAvatarUrl(email);
    const [failed, setFailed] = useState(false);

    if (url !== null && !failed) {
        return (
            <img
                src={url}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setFailed(true)}
                className={cn(
                    'shrink-0 rounded-full bg-muted object-cover',
                    sizeClassName,
                )}
            />
        );
    }

    return (
        <span
            aria-hidden="true"
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground text-[10px] font-medium uppercase',
                sizeClassName,
            )}
        >
            {name.charAt(0) || <GitCommitHorizontal className="size-3" />}
        </span>
    );
}
