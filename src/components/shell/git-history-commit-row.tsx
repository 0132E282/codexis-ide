import { ChevronDown, ChevronRight, GitCommitHorizontal } from 'lucide-react';
import { memo, useState } from 'react';
import { getLanguage } from '@/lib/i18n';
import type { GitCommit } from '@/lib/ide';
import type { GithubProfile } from '@/lib/ide-auth';
import { cn } from '@/lib/utils';

// * Fixed row height (px) so the list can show only the rows in view.
export const ROW_HEIGHT = 28;
export const WORKSPACE_ROW_HEIGHT = 48;

const TIME_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
];

function formatRelativeTime(timestamp: number): string {
    const seconds = timestamp - Date.now() / 1000;
    const formatter = new Intl.RelativeTimeFormat(getLanguage(), {
        numeric: 'auto',
    });

    for (const [unit, size] of TIME_UNITS) {
        if (Math.abs(seconds) >= size) {
            return formatter.format(Math.round(seconds / size), unit);
        }
    }

    return formatter.format(0, 'second');
}

const REF_STYLE: Record<string, string> = {
    head: 'bg-accent text-accent-foreground',
    local: 'bg-muted text-muted-foreground',
    remote: 'bg-secondary text-secondary-foreground',
    tag: 'bg-muted text-muted-foreground',
};

const NOREPLY_EMAIL = /^(?:(\d+)\+)?([^@+\s]+)@users\.noreply\.github\.com$/i;

/** Login and numeric id (when the email has one) of a GitHub noreply email; null for any other email. */
export function parseGithubAuthor(
    email: string,
): { login: string; id: string | undefined } | null {
    const match = NOREPLY_EMAIL.exec(email.trim());

    return match === null ? null : { id: match[1], login: match[2] };
}

/** GitHub avatar address of a commit author, or null when the email is not a GitHub one. */
function getGithubAvatarUrl(email: string): string | null {
    const author = parseGithubAuthor(email);

    if (author === null) {
        return null;
    }

    return author.id !== undefined
        ? `https://avatars.githubusercontent.com/u/${author.id}?s=40`
        : `https://github.com/${author.login}.png?size=40`;
}

/** Whether the commit was written by the signed-in GitHub account (same email, display name or login). */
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

/** The author's GitHub picture (`ownAvatar` for the signed-in account), or the first letter of the name when there is none or it fails to load. */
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

/** One commit row. Memoized: scrolling or typing in the filter re-renders only the rows whose props changed. */
export const CommitRow = memo(function CommitRow({
    commit,
    ownAvatar,
    isOpen,
    selectionMode = false,
    onToggle,
}: {
    commit: GitCommit;
    ownAvatar: string;
    isOpen: boolean;
    /** Selects a commit for the workspace detail pane instead of expanding it inline. */
    selectionMode?: boolean;
    onToggle: (hash: string) => void;
}) {
    return (
        <button
            type="button"
            aria-expanded={selectionMode ? undefined : isOpen}
            aria-pressed={selectionMode ? isOpen : undefined}
            onClick={() => onToggle(commit.hash)}
            style={{
                height: selectionMode ? WORKSPACE_ROW_HEIGHT : ROW_HEIGHT,
            }}
            className={cn(
                'flex w-full items-center gap-2 px-2 text-left hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                selectionMode && 'py-1',
                isOpen && 'bg-accent/60',
            )}
        >
            {!selectionMode &&
                (isOpen ? (
                    <ChevronDown
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                    />
                ) : (
                    <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                    />
                ))}
            <CommitAvatar
                key={commit.authorEmail}
                name={commit.authorName}
                email={commit.authorEmail}
                ownAvatar={ownAvatar}
            />
            {selectionMode ? (
                <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                    <span className="truncate">{commit.subject}</span>
                    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                        <span className="min-w-0 truncate">
                            {parseGithubAuthor(commit.authorEmail)?.login ??
                                commit.authorName}
                        </span>
                        <span className="shrink-0">
                            {formatRelativeTime(commit.timestamp)}
                        </span>
                    </span>
                </span>
            ) : (
                <span className="min-w-0 flex-1 truncate">
                    {commit.subject}
                </span>
            )}
            {!selectionMode &&
                commit.refs.map((ref) => (
                    <span
                        key={`${ref.kind}:${ref.name}`}
                        className={cn(
                            'shrink-0 rounded px-1.5 py-px text-[10px] font-medium',
                            REF_STYLE[ref.kind],
                        )}
                    >
                        {ref.name}
                    </span>
                ))}
            {!selectionMode && (
                <>
                    <span
                        title={commit.authorName}
                        className="max-w-32 shrink-0 truncate text-muted-foreground"
                    >
                        {parseGithubAuthor(commit.authorEmail)?.login ??
                            commit.authorName}
                    </span>
                    <span className="w-24 shrink-0 text-right text-muted-foreground">
                        {formatRelativeTime(commit.timestamp)}
                    </span>
                </>
            )}
            {!selectionMode && (
                <code className="w-14 shrink-0 text-muted-foreground">
                    {commit.shortHash}
                </code>
            )}
        </button>
    );
});
