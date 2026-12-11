import { ChevronRight, Sparkles } from 'lucide-react';

import { useMemo, useState } from 'react';

import { Badge } from '@/components/ui/badge';

import { Button } from '@/components/ui/button';

import { Checkbox } from '@/components/ui/checkbox';

import { formatBytes } from '@/lib/format-bytes';

import {
    type SessionFile,
    type SessionSuggestionReason,
    type TempFile,
} from '@/lib/ide-session-cleanup';

import { t } from '@/lib/i18n';

import { cn } from '@/lib/utils';
import { sumBytes } from './session-cleanup-utils';

export const REASON_LABEL_KEYS: Record<SessionSuggestionReason, string> = {
    temp_project: 'usage_page.session_cleanup_reason_temp_project',
    missing_project: 'usage_page.session_cleanup_reason_missing_project',
    tiny: 'usage_page.session_cleanup_reason_tiny',
    old: 'usage_page.session_cleanup_reason_old',
    temp_file: 'usage_page.session_cleanup_reason_temp_file',
};

export function selectAllState(
    selectedCount: number,
    totalCount: number,
): boolean | 'indeterminate' {
    if (selectedCount === 0 || totalCount === 0) {
        return false;
    }
    return selectedCount === totalCount ? true : 'indeterminate';
}

export function toggleKey(
    current: Set<string>,
    key: string,
    checked: boolean,
): Set<string> {
    const next = new Set(current);
    if (checked) {
        next.add(key);
    } else {
        next.delete(key);
    }
    return next;
}

export const INDETERMINATE_CHECKBOX =
    'data-[state=indeterminate]:grid data-[state=indeterminate]:place-content-center data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary dark:data-[state=indeterminate]:bg-primary data-[state=indeterminate]:after:h-0.5 data-[state=indeterminate]:after:w-2 data-[state=indeterminate]:after:rounded-full data-[state=indeterminate]:after:bg-primary-foreground data-[state=indeterminate]:after:content-[""] data-[state=indeterminate]:[&_[data-slot=checkbox-indicator]]:hidden';

export const TEMP_GROUP_KEY = ':temp';

export type SessionGroup = {
    key: string;
    label: string;
    title: string;
    sessions: SessionFile[];
    sizeBytes: number;
};

export function groupSessions(sessions: SessionFile[]): SessionGroup[] {
    const groups = new Map<string, SessionGroup & { folders: Set<string> }>();

    for (const session of sessions) {
        const key = session.isTempProject ? TEMP_GROUP_KEY : session.project;
        let group = groups.get(key);
        if (group === undefined) {
            group = {
                key,
                label: session.isTempProject ? '' : session.projectLabel,
                title: '',
                sessions: [],
                sizeBytes: 0,
                folders: new Set(),
            };
            groups.set(key, group);
        }
        group.sessions.push(session);
        group.sizeBytes += session.sizeBytes;
        group.folders.add(session.project);
    }

    return [...groups.values()]
        .map(({ folders, ...group }) => ({
            ...group,
            title: [...folders].join('\n'),
        }))
        .sort((left, right) => right.sizeBytes - left.sizeBytes);
}

export function formatModifiedAt(seconds: number, language: string): string {
    return new Date(seconds * 1000).toLocaleString(language, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

export function SessionGroupList({
    sessions,
    language,
    selectedIds,
    suggestionReasons,
    onSelectedIdsChange,
}: {
    sessions: SessionFile[];
    language: string;
    selectedIds: Set<string>;
    suggestionReasons: Map<string, SessionSuggestionReason[]> | null;
    onSelectedIdsChange: (
        update: (current: Set<string>) => Set<string>,
    ) => void;
}) {
    const groups = useMemo(() => groupSessions(sessions), [sessions]);
    const largestGroupBytes = Math.max(
        1,
        ...groups.map((group) => group.sizeBytes),
    );
    const [expandedKeys, setExpandedKeys] = useState<Set<string>>(
        () => new Set(),
    );

    return (
        <ul className="max-h-96 overflow-y-auto">
            {groups.map((group) => {
                const isExpanded = expandedKeys.has(group.key);
                const selectedCount = group.sessions.filter((session) =>
                    selectedIds.has(session.id),
                ).length;
                const suggestedCount =
                    suggestionReasons === null
                        ? 0
                        : group.sessions.filter((session) =>
                              suggestionReasons.has(session.id),
                          ).length;
                const label =
                    group.key === TEMP_GROUP_KEY
                        ? t('usage_page.session_cleanup_group_temp')
                        : group.label ||
                          t('usage_page.session_cleanup_group_other');
                const listId = `session-group-${group.key}`;

                return (
                    <li key={group.key}>
                        <div className="flex min-w-0 items-center gap-3 px-4 py-1.5 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
                            <Checkbox
                                className={INDETERMINATE_CHECKBOX}
                                checked={selectAllState(
                                    selectedCount,
                                    group.sessions.length,
                                )}
                                onCheckedChange={(value) =>
                                    onSelectedIdsChange((current) => {
                                        const next = new Set(current);
                                        for (const session of group.sessions) {
                                            if (value === false) {
                                                next.delete(session.id);
                                            } else {
                                                next.add(session.id);
                                            }
                                        }
                                        return next;
                                    })
                                }
                                aria-label={t(
                                    'usage_page.session_cleanup_select_group',
                                    { name: label },
                                )}
                            />
                            <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-controls={listId}
                                onClick={() =>
                                    setExpandedKeys((current) =>
                                        toggleKey(
                                            current,
                                            group.key,
                                            !isExpanded,
                                        ),
                                    )
                                }
                                className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                            >
                                <ChevronRight
                                    aria-hidden="true"
                                    className={cn(
                                        'size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none',
                                        isExpanded && 'rotate-90',
                                    )}
                                />
                                <span
                                    className="min-w-0 truncate font-medium"
                                    title={group.title || undefined}
                                >
                                    {label}
                                </span>
                                {suggestedCount > 0 && (
                                    <Badge variant="secondary">
                                        {t(
                                            'usage_page.session_cleanup_group_suggested',
                                            { count: suggestedCount },
                                        )}
                                    </Badge>
                                )}
                                <span className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                    {t(
                                        'usage_page.session_cleanup_group_summary',
                                        {
                                            count: group.sessions.length,
                                            size: formatBytes(group.sizeBytes),
                                        },
                                    )}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className="hidden w-24 shrink-0 sm:block"
                                >
                                    <span
                                        className="block h-1 rounded-full bg-muted-foreground/40 transition-[width] duration-300 ease-out motion-reduce:transition-none"
                                        style={{
                                            width: `${Math.max(2, (group.sizeBytes / largestGroupBytes) * 100)}%`,
                                        }}
                                    />
                                </span>
                            </button>
                        </div>
                        {isExpanded && (
                            <ul
                                id={listId}
                                className="animate-in border-y bg-muted/10 duration-150 ease-out fade-in-0 slide-in-from-top-1 motion-reduce:animate-none"
                            >
                                {group.sessions.map((session) => (
                                    <SessionRow
                                        key={session.id}
                                        session={session}
                                        language={language}
                                        reasons={suggestionReasons?.get(
                                            session.id,
                                        )}
                                        checked={selectedIds.has(session.id)}
                                        onCheckedChange={(checked) =>
                                            onSelectedIdsChange((current) =>
                                                toggleKey(
                                                    current,
                                                    session.id,
                                                    checked,
                                                ),
                                            )
                                        }
                                    />
                                ))}
                            </ul>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

export function SessionRow({
    session,
    language,
    reasons,
    checked,
    onCheckedChange,
}: {
    session: SessionFile;
    language: string;
    reasons: SessionSuggestionReason[] | undefined;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
}) {
    return (
        <li className="flex min-w-0 items-start gap-3 py-1.5 pr-4 pl-11">
            <Checkbox
                id={`session-${session.id}`}
                checked={checked}
                onCheckedChange={(value) => onCheckedChange(value === true)}
                aria-label={t('usage_page.session_cleanup_select', {
                    name: session.name,
                })}
                className="mt-0.5"
            />
            <label
                htmlFor={`session-${session.id}`}
                className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"
            >
                <span className="min-w-0 truncate font-medium">
                    {session.name}
                    {session.group && session.group !== session.project && (
                        <span className="ml-2 font-normal text-muted-foreground">
                            {session.group}
                        </span>
                    )}
                </span>
                <span className="text-xs text-muted-foreground">
                    {formatModifiedAt(session.modifiedAt, language)} ·{' '}
                    {formatBytes(session.sizeBytes)}
                </span>
                {reasons !== undefined && reasons.length > 0 && (
                    <span className="flex basis-full flex-wrap gap-1">
                        {reasons.map((reason) => (
                            <Badge key={reason} variant="secondary">
                                {t(REASON_LABEL_KEYS[reason])}
                            </Badge>
                        ))}
                    </span>
                )}
            </label>
        </li>
    );
}

export function SelectAllRow({
    id,
    label,
    state,
    onCheckedChange,
}: {
    id: string;
    label: string;
    state: boolean | 'indeterminate';
    onCheckedChange: (checked: boolean) => void;
}) {
    return (
        <div className="flex items-center gap-3 border-b px-4 py-1.5">
            <Checkbox
                id={id}
                checked={state}
                className={INDETERMINATE_CHECKBOX}
                onCheckedChange={(value) => onCheckedChange(value !== false)}
            />
            <label
                htmlFor={id}
                className="cursor-pointer text-xs font-medium text-muted-foreground"
            >
                {label}
            </label>
        </div>
    );
}

export function TempFilesSection({
    files,
    failure,
    language,
    selectedNames,
    selectedCount,
    selectedBytes,
    suggestions,
    suggestedCount,
    suggestedBytes,
    deleting,
    onSelectedNamesChange,
    onDelete,
}: {
    files: TempFile[] | null;
    failure: string | null;
    language: string;
    selectedNames: Set<string>;
    selectedCount: number;
    selectedBytes: number;
    suggestions: Map<string, SessionSuggestionReason[]> | null;
    suggestedCount: number;
    suggestedBytes: number;
    deleting: boolean;
    onSelectedNamesChange: (
        update: (current: Set<string>) => Set<string>,
    ) => void;
    onDelete: () => void;
}) {
    const totalBytes = files === null ? 0 : sumBytes(files);
    const selectAll = () =>
        onSelectedNamesChange(
            () => new Set(files?.map((file) => file.name) ?? []),
        );

    return (
        <div className="border-t">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
                <div className="min-w-0">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {t('usage_page.session_cleanup_temp_title')}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {t('usage_page.session_cleanup_temp_description')}
                    </p>
                    {files !== null && files.length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                            {t('usage_page.session_cleanup_temp_total', {
                                count: files.length,
                                size: formatBytes(totalBytes),
                            })}
                        </p>
                    )}
                </div>
                <Button
                    type="button"
                    variant="outline"
                    onClick={selectAll}
                    disabled={!files?.length || deleting}
                >
                    {t('usage_page.session_cleanup_temp_select_all')}
                </Button>
            </div>

            {failure !== null && (
                <p role="alert" className="mx-4 my-2 text-sm text-destructive">
                    {failure}
                </p>
            )}
            {files === null ? (
                failure === null && (
                    <p className="px-4 py-3 text-sm text-muted-foreground">
                        {t('usage_page.session_cleanup_temp_loading')}
                    </p>
                )
            ) : files.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                    {t('usage_page.session_cleanup_temp_empty')}
                </p>
            ) : (
                <>
                    {suggestions !== null && suggestedCount > 0 && (
                        <div className="animate-in border-b bg-primary/5 px-4 py-2 duration-200 fade-in-0 motion-reduce:animate-none">
                            <p className="flex items-center gap-1.5 text-sm font-medium">
                                <Sparkles className="size-3.5 text-primary" />
                                {t(
                                    'usage_page.session_cleanup_temp_suggest_summary',
                                    {
                                        count: suggestedCount,
                                        size: formatBytes(suggestedBytes),
                                    },
                                )}
                            </p>
                        </div>
                    )}
                    <SelectAllRow
                        id="session-cleanup-temp-select-all"
                        label={t('usage_page.session_cleanup_select_all')}
                        state={selectAllState(selectedCount, files.length)}
                        onCheckedChange={(checked) =>
                            onSelectedNamesChange(() =>
                                checked
                                    ? new Set(files.map((file) => file.name))
                                    : new Set(),
                            )
                        }
                    />
                    <ul className="max-h-72 overflow-y-auto">
                        {files.map((file) => (
                            <TempFileRow
                                key={file.name}
                                file={file}
                                language={language}
                                reasons={suggestions?.get(file.name)}
                                checked={selectedNames.has(file.name)}
                                onCheckedChange={(checked) =>
                                    onSelectedNamesChange((current) =>
                                        toggleKey(current, file.name, checked),
                                    )
                                }
                            />
                        ))}
                    </ul>
                    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 px-4 py-2 backdrop-blur">
                        <span className="text-xs text-muted-foreground">
                            {t('usage_page.session_cleanup_temp_selected', {
                                count: selectedCount,
                                total: files.length,
                                size: formatBytes(selectedBytes),
                            })}
                        </span>
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={selectedCount === 0 || deleting}
                            onClick={onDelete}
                        >
                            {t('usage_page.session_cleanup_temp_delete')}
                        </Button>
                    </div>
                </>
            )}
        </div>
    );
}

export function TempFileRow({
    file,
    language,
    reasons,
    checked,
    onCheckedChange,
}: {
    file: TempFile;
    language: string;
    reasons: SessionSuggestionReason[] | undefined;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
}) {
    const id = `temp-file-${file.name}`;

    return (
        <li className="flex min-w-0 items-start gap-3 px-4 py-1.5 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
            <Checkbox
                id={id}
                checked={checked}
                onCheckedChange={(value) => onCheckedChange(value === true)}
                aria-label={t('usage_page.session_cleanup_temp_select', {
                    name: file.name,
                })}
                className="mt-0.5"
            />
            <label
                htmlFor={id}
                className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"
            >
                <span className="min-w-0 truncate font-mono text-xs font-medium">
                    {file.name}
                </span>
                <span className="text-xs text-muted-foreground">
                    {formatModifiedAt(file.modifiedAt, language)} ·{' '}
                    {formatBytes(file.sizeBytes)}
                </span>
                {(file.inChat ||
                    (reasons !== undefined && reasons.length > 0)) && (
                    <span className="flex basis-full flex-wrap gap-1">
                        {reasons?.map((reason) => (
                            <Badge key={reason} variant="secondary">
                                {t(REASON_LABEL_KEYS[reason])}
                            </Badge>
                        ))}
                        {file.inChat && (
                            <Badge variant="outline">
                                {t('usage_page.session_cleanup_temp_in_chat')}
                            </Badge>
                        )}
                    </span>
                )}
            </label>
        </li>
    );
}
