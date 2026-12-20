import { ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import Field from '@/components/form/field';
import { GithubRepositoryPicker } from '@/components/shell/github-repository-picker';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    errorText,
    ide,
    pickFolders,
    type EnvVar,
    type GithubRepository,
    type Project,
} from '@/lib/ide';
import { t, translateError } from '@/lib/i18n';
import {
    DISPLAY_NAME_MAX_LENGTH,
    ENV_KEY_MAX_LENGTH,
    ENV_VALUE_MAX_LENGTH,
} from '@/lib/limits';

export function NewProjectDialog({
    onCreated,
    children,
}: {
    onCreated: (project: Project) => void;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState('local');
    const [name, setName] = useState('');
    const [repositoryUrl, setRepositoryUrl] = useState('');
    const [gitSource, setGitSource] = useState('github');
    const [selectedRepository, setSelectedRepository] = useState<string | null>(
        null,
    );
    const [githubReady, setGithubReady] = useState(false);
    const [cloneParent, setCloneParent] = useState('');
    const [cloneFolder, setCloneFolder] = useState('');
    const [clonedPath, setClonedPath] = useState<string | null>(null);
    const [folders, setFolders] = useState<string[]>([]);
    const [env, setEnv] = useState<EnvVar[]>([]);
    const [envOpen, setEnvOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const reset = () => {
        setName('');
        setRepositoryUrl('');
        setGitSource('github');
        setSelectedRepository(null);
        setGithubReady(false);
        setCloneParent('');
        setCloneFolder('');
        setClonedPath(null);
        setFolders([]);
        setEnv([]);
        setEnvOpen(false);
        setError(null);
        setTab('local');
    };

    const changeOpen = (next: boolean) => {
        if (saving && !next) return;
        setOpen(next);

        if (!next) {
            reset();
        }
    };

    const addFolders = async () => {
        try {
            const chosen = await pickFolders();

            setFolders((current) => [
                ...current,
                ...chosen.filter((folder) => !current.includes(folder)),
            ]);
            setName((current) =>
                current.trim() === ''
                    ? (chosen[0]?.split(/[\\/]/).filter(Boolean).pop() ?? '')
                    : current,
            );
        } catch (caught) {
            setError(translateError(errorText(caught)));
        }
    };

    const updateEnv = (index: number, change: Partial<EnvVar>) =>
        setEnv((current) =>
            current.map((entry, at) =>
                at === index ? { ...entry, ...change } : entry,
            ),
        );

    const keys = env.map((entry) => entry.key.trim());
    const envProblem =
        new Set(keys).size !== keys.length ||
        keys.some((key) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key));
    const valid = name.trim() !== '' && (tab === 'git' || !envProblem);
    const onRepositoriesLoaded = useCallback(
        (repositories: GithubRepository[] | null) => {
            setGithubReady(repositories !== null);
            if (repositories !== null) {
                setSelectedRepository((current) =>
                    repositories.some((repo) => repo.fullName === current)
                        ? current
                        : null,
                );
            }
        },
        [],
    );

    const create = async () => {
        setSaving(true);
        setError(null);

        try {
            const cloned =
                tab === 'git'
                    ? (clonedPath ??
                      (gitSource === 'github' && selectedRepository !== null
                          ? await ide.cloneGithubRepository(
                                selectedRepository,
                                cloneParent,
                                cloneFolder.trim(),
                            )
                          : await ide.cloneRepository(
                                repositoryUrl.trim(),
                                cloneParent,
                                cloneFolder.trim(),
                            )))
                    : null;
            if (cloned !== null) setClonedPath(cloned);
            const project = await ide.addProject({
                name: name.trim(),
                folders: cloned === null ? folders : [cloned],
                env:
                    tab === 'git'
                        ? []
                        : env.map((entry) => ({
                              key: entry.key.trim(),
                              value: entry.value,
                          })),
            });

            onCreated(project);
            setOpen(false);
            reset();
        } catch (caught) {
            setError(translateError(errorText(caught)));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={changeOpen}>
            <DialogTrigger asChild>{children}</DialogTrigger>
            <DialogContent className="max-h-[90vh] gap-3 overflow-y-auto p-0 sm:max-w-2xl">
                <DialogHeader className="px-4 pt-4">
                    <DialogTitle className="text-base">
                        {t(
                            tab === 'git'
                                ? 'new_project_dialog.clone_title'
                                : 'new_project_dialog.new_environment',
                        )}
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                        {t('new_project_dialog.create_aproject_to')}
                    </DialogDescription>
                </DialogHeader>
                <Tabs
                    value={tab}
                    onValueChange={(next) => {
                        if (next === 'git') setGithubReady(false);
                        setTab(next);
                    }}
                    className="gap-3 px-4"
                >
                    <TabsList variant="line" className="-ml-1">
                        <TabsTrigger value="local">Local</TabsTrigger>
                        <TabsTrigger value="git">Git</TabsTrigger>
                    </TabsList>
                    <TabsContent value="local" className="grid gap-4">
                        <Field
                            name="project-name"
                            label={t('common.name')}
                            autoComplete="off"
                            value={name}
                            maxLength={DISPLAY_NAME_MAX_LENGTH}
                            placeholder={t('new_project_dialog.my_app')}
                            onChange={(event) => setName(event.target.value)}
                        />
                        <div className="grid gap-2">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium">
                                    {t('new_project_dialog.folders')}{' '}
                                    <span className="font-normal text-muted-foreground">
                                        {t('new_project_dialog.optional')}
                                    </span>
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void addFolders()}
                                >
                                    <Plus aria-hidden="true" />
                                    {t('common.add')}
                                </Button>
                            </div>
                            {folders.length === 0 ? (
                                <p className="rounded-sm border border-dashed px-3 py-3 text-sm text-muted-foreground">
                                    {t(
                                        'new_project_dialog.choose_the_folders_the',
                                    )}
                                </p>
                            ) : (
                                <ul className="grid gap-1">
                                    {folders.map((folder) => (
                                        <li
                                            key={folder}
                                            className="flex items-center gap-2 rounded-sm border px-3 py-1.5"
                                        >
                                            <span
                                                title={folder}
                                                className="min-w-0 flex-1 truncate text-sm"
                                            >
                                                {folder}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-xs"
                                                aria-label={t(
                                                    'new_project_dialog.remove_folder_name',
                                                    {
                                                        name: folder,
                                                    },
                                                )}
                                                onClick={() =>
                                                    setFolders((current) =>
                                                        current.filter(
                                                            (item) =>
                                                                item !== folder,
                                                        ),
                                                    )
                                                }
                                            >
                                                <X aria-hidden="true" />
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div className="rounded-sm border">
                            <button
                                type="button"
                                aria-expanded={envOpen}
                                onClick={() =>
                                    setEnvOpen((current) => !current)
                                }
                                className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-medium">
                                        {t(
                                            'new_project_dialog.environment_variables',
                                        )}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {env.length === 0
                                            ? t('new_project_dialog.none')
                                            : t(
                                                  'new_project_dialog.count_variables',
                                                  {
                                                      count: env.length,
                                                  },
                                              )}
                                    </span>
                                </span>
                                <ChevronRight
                                    aria-hidden="true"
                                    className={`size-4 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none ${envOpen ? 'rotate-90' : ''}`}
                                />
                            </button>
                            {envOpen && (
                                <div className="grid animate-in gap-2 border-t p-3 duration-150 ease-out fade-in slide-in-from-top-1 motion-reduce:animate-none">
                                    {env.map((entry, index) => (
                                        <div
                                            key={index}
                                            className="flex items-center gap-2"
                                        >
                                            <Field
                                                name={`env-key-${index}`}
                                                className="min-w-0 flex-1"
                                                autoComplete="off"
                                                value={entry.key}
                                                maxLength={ENV_KEY_MAX_LENGTH}
                                                aria-label={t(
                                                    'new_project_dialog.variable_name',
                                                )}
                                                placeholder={t(
                                                    'new_project_dialog.var_name',
                                                )}
                                                onChange={(event) =>
                                                    updateEnv(index, {
                                                        key: event.target.value,
                                                    })
                                                }
                                            />
                                            <Field
                                                name={`env-value-${index}`}
                                                className="min-w-0 flex-1"
                                                value={entry.value}
                                                maxLength={ENV_VALUE_MAX_LENGTH}
                                                aria-label={t('common.value')}
                                                placeholder={t(
                                                    'new_project_dialog.value',
                                                )}
                                                autoComplete="off"
                                                onChange={(event) =>
                                                    updateEnv(index, {
                                                        value: event.target
                                                            .value,
                                                    })
                                                }
                                            />
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={t(
                                                    'new_project_dialog.delete_variable',
                                                )}
                                                onClick={() =>
                                                    setEnv((current) =>
                                                        current.filter(
                                                            (_, at) =>
                                                                at !== index,
                                                        ),
                                                    )
                                                }
                                            >
                                                <Trash2 aria-hidden="true" />
                                            </Button>
                                        </div>
                                    ))}
                                    {envProblem && (
                                        <p className="text-xs text-destructive">
                                            {t(
                                                'new_project_dialog.variable_names_may_only',
                                            )}
                                        </p>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="w-fit"
                                        onClick={() =>
                                            setEnv((current) => [
                                                ...current,
                                                { key: '', value: '' },
                                            ])
                                        }
                                    >
                                        <Plus aria-hidden="true" />
                                        {t('new_project_dialog.add_variable')}
                                    </Button>
                                </div>
                            )}
                        </div>
                    </TabsContent>
                    <TabsContent value="git" className="grid gap-4">
                        <Tabs
                            value={gitSource}
                            onValueChange={(next) => {
                                if (next === 'github') setGithubReady(false);
                                setGitSource(next);
                            }}
                            className="gap-3"
                        >
                            <TabsList className="grid w-full grid-cols-2">
                                <TabsTrigger
                                    value="github"
                                    disabled={saving || clonedPath !== null}
                                >
                                    GitHub
                                </TabsTrigger>
                                <TabsTrigger
                                    value="url"
                                    disabled={saving || clonedPath !== null}
                                >
                                    URL
                                </TabsTrigger>
                            </TabsList>
                            <TabsContent value="github">
                                <GithubRepositoryPicker
                                    selected={selectedRepository}
                                    disabled={saving || clonedPath !== null}
                                    onLoaded={onRepositoriesLoaded}
                                    onSelect={(repo) => {
                                        setSelectedRepository(repo.fullName);
                                        const shortName =
                                            repo.fullName.split('/').pop() ??
                                            '';
                                        setName(shortName);
                                        setCloneFolder(shortName);
                                    }}
                                />
                            </TabsContent>
                            <TabsContent value="url">
                                <Field
                                    name="git-url"
                                    label={t('new_project_dialog.git_url')}
                                    value={repositoryUrl}
                                    disabled={saving || clonedPath !== null}
                                    autoComplete="off"
                                    placeholder="https://github.com/user/repository.git"
                                    onChange={(event) =>
                                        setRepositoryUrl(event.target.value)
                                    }
                                />
                            </TabsContent>
                        </Tabs>
                        <Field
                            name="git-project-name"
                            label={t('common.name')}
                            value={name}
                            maxLength={DISPLAY_NAME_MAX_LENGTH}
                            autoComplete="off"
                            onChange={(event) => setName(event.target.value)}
                        />
                        <Field
                            name="git-folder-name"
                            label={t('new_project_dialog.git_folder')}
                            value={cloneFolder}
                            disabled={saving || clonedPath !== null}
                            autoComplete="off"
                            onChange={(event) =>
                                setCloneFolder(event.target.value)
                            }
                        />
                        <div className="flex min-w-0 items-end gap-2">
                            <Field
                                name="git-local-path"
                                label={t('new_project_dialog.git_local_path')}
                                value={cloneParent}
                                placeholder={t(
                                    'new_project_dialog.git_no_folder',
                                )}
                                readOnly
                                className="min-w-0 flex-1"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                disabled={saving || clonedPath !== null}
                                onClick={() =>
                                    void pickFolders()
                                        .then((chosen) => {
                                            if (chosen[0])
                                                setCloneParent(chosen[0]);
                                        })
                                        .catch((caught) =>
                                            setError(errorText(caught)),
                                        )
                                }
                            >
                                {t('new_project_dialog.git_choose_folder')}
                            </Button>
                        </div>
                        {clonedPath !== null && (
                            <p className="text-sm text-muted-foreground">
                                {t('new_project_dialog.git_cloned_retry', {
                                    path: clonedPath,
                                })}
                            </p>
                        )}
                    </TabsContent>
                </Tabs>
                {error !== null && (
                    <p role="alert" className="px-4 text-sm text-destructive">
                        {error}
                    </p>
                )}
                <DialogFooter className="border-t px-4 py-3">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => changeOpen(false)}
                        disabled={saving}
                    >
                        {t('common.cancel')}
                    </Button>
                    <Button
                        type="button"
                        disabled={
                            saving ||
                            !valid ||
                            (tab !== 'local' &&
                                (tab !== 'git' ||
                                    (gitSource === 'github'
                                        ? selectedRepository === null ||
                                          (!githubReady && clonedPath === null)
                                        : !repositoryUrl.trim()) ||
                                    !cloneParent ||
                                    !cloneFolder.trim()))
                        }
                        onClick={() => void create()}
                    >
                        {saving && tab === 'git'
                            ? t('new_project_dialog.git_cloning')
                            : t(
                                  tab === 'git'
                                      ? 'new_project_dialog.clone_action'
                                      : 'new_project_dialog.create',
                              )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
