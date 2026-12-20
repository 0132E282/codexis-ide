import { GitFork, LockKeyhole, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import Field from '@/components/form/field';
import { Button } from '@/components/ui/button';
import { t, translateError } from '@/lib/i18n';
import { errorText, ide, type GithubRepository } from '@/lib/ide';
import { cn } from '@/lib/utils';

export function GithubRepositoryPicker({
    selected,
    disabled,
    onSelect,
    onLoaded,
}: {
    selected: string | null;
    disabled: boolean;
    onSelect: (repository: GithubRepository) => void;
    onLoaded: (repositories: GithubRepository[] | null) => void;
}) {
    const [repositories, setRepositories] = useState<GithubRepository[] | null>(
        null,
    );
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        let current = true;
        void ide.githubRepositories().then(
            (result) => {
                if (current) {
                    setRepositories(result);
                    onLoaded(result);
                }
            },
            (caught) => {
                if (current) setError(translateError(errorText(caught)));
            },
        );
        return () => {
            current = false;
        };
    }, [refresh, onLoaded]);
    const groups = useMemo(() => {
        const grouped = new Map<string, GithubRepository[]>();
        const needle = query.trim().toLowerCase();
        for (const repo of repositories ?? []) {
            if (!repo.fullName.toLowerCase().includes(needle)) continue;
            const owner = repo.fullName.split('/')[0];
            const group = grouped.get(owner) ?? [];
            group.push(repo);
            grouped.set(owner, group);
        }
        return [...grouped.entries()];
    }, [repositories, query]);
    return (
        <div className="grid min-w-0 gap-2">
            <div className="flex min-w-0 items-center gap-2">
                <Field
                    name="github-repository-filter"
                    aria-label={t('new_project_dialog.github_filter')}
                    placeholder={t('new_project_dialog.github_filter')}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="min-w-0 flex-1"
                />
                <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={disabled}
                    aria-label={t('new_project_dialog.github_refresh')}
                    title={t('new_project_dialog.github_refresh')}
                    onClick={() => {
                        setRepositories(null);
                        setError(null);
                        onLoaded(null);
                        setRefresh((value) => value + 1);
                    }}
                >
                    <RefreshCw aria-hidden="true" />
                </Button>
            </div>
            <div
                className="max-h-48 min-h-32 overflow-y-auto rounded-md border"
                aria-label={t('new_project_dialog.github_repositories')}
            >
                {repositories === null && error === null && (
                    <p
                        role="status"
                        className="p-3 text-sm text-muted-foreground"
                    >
                        {t('common.loading')}
                    </p>
                )}
                {error !== null && (
                    <p role="alert" className="p-3 text-sm text-destructive">
                        {error}
                    </p>
                )}
                {repositories !== null && groups.length === 0 && (
                    <p className="p-3 text-sm text-muted-foreground">
                        {t('new_project_dialog.github_empty')}
                    </p>
                )}
                {groups.map(([owner, repos]) => (
                    <section key={owner} aria-label={owner}>
                        <h3 className="px-3 pt-2 text-xs font-semibold text-muted-foreground">
                            {owner}
                        </h3>
                        {repos.map((repo) => (
                            <button
                                key={repo.fullName}
                                type="button"
                                disabled={disabled}
                                aria-pressed={selected === repo.fullName}
                                onClick={() => onSelect(repo)}
                                className={cn(
                                    'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                    selected === repo.fullName &&
                                        'bg-accent text-accent-foreground',
                                )}
                            >
                                {repo.isPrivate ? (
                                    <LockKeyhole
                                        aria-hidden="true"
                                        className="size-4 shrink-0"
                                    />
                                ) : (
                                    <GitFork
                                        aria-hidden="true"
                                        className="size-4 shrink-0"
                                    />
                                )}
                                <span className="min-w-0 truncate">
                                    {repo.fullName}
                                </span>
                                {repo.isPrivate && (
                                    <span className="ml-auto text-xs text-muted-foreground">
                                        {t('new_project_dialog.github_private')}
                                    </span>
                                )}
                            </button>
                        ))}
                    </section>
                ))}
            </div>
        </div>
    );
}
