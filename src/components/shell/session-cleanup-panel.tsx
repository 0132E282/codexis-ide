import { ChevronRight, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from '@/components/ui/dialog';
import { errorText } from '@/lib/ide';
import { formatBytes } from '@/lib/format-bytes';
import { ideProfiles, type Profile } from '@/lib/ide-profiles';
import {
    ideSessionCleanup,
    type SessionCleanupCli,
    type SessionFile,
    type SessionSuggestionReason,
    type TempFile,
} from '@/lib/ide-session-cleanup';
import { t, translateError, useLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const PROVIDER_LABELS: Record<SessionCleanupCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
};

/** Labels of the reasons the local rules give; thresholds match `session_cleanup.rs`. */
const REASON_LABEL_KEYS: Record<SessionSuggestionReason, string> = {
    temp_project: 'usage_page.session_cleanup_reason_temp_project',
    missing_project: 'usage_page.session_cleanup_reason_missing_project',
    tiny: 'usage_page.session_cleanup_reason_tiny',
    old: 'usage_page.session_cleanup_reason_old',
    temp_file: 'usage_page.session_cleanup_reason_temp_file',
};

/** State of a select-all box: every listed row, some of them, or none. */
function selectAllState(
    selectedCount: number,
    totalCount: number,
): boolean | 'indeterminate' {
    if (selectedCount === 0 || totalCount === 0) {
        return false;
    }
    return selectedCount === totalCount ? true : 'indeterminate';
}

/** `current` with `key` added or removed. */
function toggleKey(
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

/** A box with only some rows selected: filled like a checked box, with a dash instead of the tick. */
const INDETERMINATE_CHECKBOX =
    'data-[state=indeterminate]:grid data-[state=indeterminate]:place-content-center data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary dark:data-[state=indeterminate]:bg-primary data-[state=indeterminate]:after:h-0.5 data-[state=indeterminate]:after:w-2 data-[state=indeterminate]:after:rounded-full data-[state=indeterminate]:after:bg-primary-foreground data-[state=indeterminate]:after:content-[""] data-[state=indeterminate]:[&_[data-slot=checkbox-indicator]]:hidden';

/** Group key of every session whose Claude project is a system temp folder; real keys never start with `:`. */
const TEMP_GROUP_KEY = ':temp';

type SessionGroup = {
    key: string;
    /** Readable name; empty for the temp group and for files at the top (labelled at render time). */
    label: string;
    /** Full folder names, shown on hover. */
    title: string;
    sessions: SessionFile[];
    sizeBytes: number;
};

/** Sessions by project (all temp-folder projects together), the largest group first. */
function groupSessions(sessions: SessionFile[]): SessionGroup[] {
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

/** The backend's error key translated, or the message of an error raised in the panel itself (such as a reply an older backend shapes differently), so the real reason is shown. */
function describeError(caught: unknown): string {
    return caught instanceof Error
        ? caught.message
        : translateError(errorText(caught));
}

function isSessionProfile(profile: Profile): profile is Profile & {
    cli: SessionCleanupCli;
} {
    return profile.cli === 'claude' || profile.cli === 'codex';
}

function formatModifiedAt(seconds: number, language: string): string {
    return new Date(seconds * 1000).toLocaleString(language, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

/** Lists and removes selected old Codex or Claude session files. */
export function SessionCleanupPanel({ active }: { active: boolean }) {
    const language = useLanguage();
    const [profiles, setProfiles] = useState<
        (Profile & {
            cli: SessionCleanupCli;
        })[]
    >([]);
    const [profileKey, setProfileKey] = useState('');
    const [inventory, setInventory] = useState<{
        profileKey: string;
        sessions: SessionFile[];
    } | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(
        () => new Set(),
    );
    const [refreshing, setRefreshing] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [failure, setFailure] = useState<{
        key: string;
        message: string;
    } | null>(null);
    const [suggestions, setSuggestions] = useState<{
        profileKey: string;
        reasons: Map<string, SessionSuggestionReason[]>;
    } | null>(null);
    const [suggesting, setSuggesting] = useState(false);
    const [tempFiles, setTempFiles] = useState<TempFile[] | null>(null);
    const [selectedTempNames, setSelectedTempNames] = useState<Set<string>>(
        () => new Set(),
    );
    const [tempSuggestions, setTempSuggestions] = useState<Map<
        string,
        SessionSuggestionReason[]
    > | null>(null);
    const [tempFailure, setTempFailure] = useState<string | null>(null);
    const [confirmTarget, setConfirmTarget] = useState<
        'sessions' | 'temp_files' | null
    >(null);
    const profileKeyRef = useRef(profileKey);

    const selectedProfile = profiles.find(
        (profile) => `${profile.cli}:${profile.id}` === profileKey,
    );
    const sessions =
        inventory?.profileKey === profileKey ? inventory.sessions : null;
    const loading =
        selectedProfile !== undefined &&
        sessions === null &&
        failure?.key !== profileKey;
    const selectedSessions = useMemo(
        () => sessions?.filter((session) => selectedIds.has(session.id)) ?? [],
        [sessions, selectedIds],
    );
    const selectedBytes = selectedSessions.reduce(
        (total, session) => total + session.sizeBytes,
        0,
    );
    const suggestionReasons =
        suggestions?.profileKey === profileKey ? suggestions.reasons : null;
    const suggestedSessions = useMemo(
        () =>
            suggestionReasons === null
                ? []
                : (sessions?.filter((session) =>
                      suggestionReasons.has(session.id),
                  ) ?? []),
        [sessions, suggestionReasons],
    );
    const suggestedBytes = suggestedSessions.reduce(
        (total, session) => total + session.sizeBytes,
        0,
    );
    const selectedTempFiles = useMemo(
        () =>
            tempFiles?.filter((file) => selectedTempNames.has(file.name)) ?? [],
        [tempFiles, selectedTempNames],
    );
    const selectedTempBytes = selectedTempFiles.reduce(
        (total, file) => total + file.sizeBytes,
        0,
    );
    const selectedTempInChat = selectedTempFiles.filter(
        (file) => file.inChat,
    ).length;
    const suggestedTempFiles = useMemo(
        () =>
            tempSuggestions === null
                ? []
                : (tempFiles?.filter((file) =>
                      tempSuggestions.has(file.name),
                  ) ?? []),
        [tempFiles, tempSuggestions],
    );
    const suggestedTempBytes = suggestedTempFiles.reduce(
        (total, file) => total + file.sizeBytes,
        0,
    );
    const busy = loading || refreshing || deleting || suggesting;

    useEffect(() => {
        profileKeyRef.current = profileKey;
    }, [profileKey]);

    useEffect(() => {
        if (!active) {
            return;
        }

        let current = true;
        ideProfiles
            .list()
            .then((all) => {
                if (!current) {
                    return;
                }
                const available = all.filter(isSessionProfile);
                setProfiles(available);
                setProfileKey((key) =>
                    available.some(
                        (profile) => `${profile.cli}:${profile.id}` === key,
                    )
                        ? key
                        : `${available[0]?.cli ?? 'codex'}:${available[0]?.id ?? 0}`,
                );
            })
            .catch((caught: unknown) => {
                if (current) {
                    setFailure({
                        key: 'profiles',
                        message: describeError(caught),
                    });
                }
            });

        return () => {
            current = false;
        };
    }, [active]);

    useEffect(() => {
        if (!active) {
            return;
        }

        let current = true;
        ideSessionCleanup
            .tempList()
            .then((result) => {
                if (current) {
                    setTempFiles(result.files);
                    setSelectedTempNames(new Set());
                    setTempSuggestions(null);
                    setTempFailure(null);
                }
            })
            .catch((caught: unknown) => {
                if (current) {
                    setTempFailure(describeError(caught));
                }
            });

        return () => {
            current = false;
        };
    }, [active]);

    useEffect(() => {
        if (!active || selectedProfile === undefined) {
            return;
        }

        let current = true;
        ideSessionCleanup
            .list(selectedProfile.cli, selectedProfile.id)
            .then((result) => {
                if (current) {
                    setInventory({ profileKey, sessions: result.sessions });
                    setSelectedIds(new Set());
                    setSuggestions(null);
                    setFailure(null);
                }
            })
            .catch((caught: unknown) => {
                if (current) {
                    setFailure({
                        key: profileKey,
                        message: describeError(caught),
                    });
                }
            });

        return () => {
            current = false;
        };
    }, [active, profileKey, selectedProfile]);

    const refreshTempFiles = () =>
        ideSessionCleanup
            .tempList()
            .then((result) => {
                setTempFiles(result.files);
                setSelectedTempNames(new Set());
                setTempSuggestions(null);
                setTempFailure(null);
            })
            .catch((caught: unknown) => setTempFailure(describeError(caught)));

    const refreshSessions = () => {
        if (selectedProfile === undefined) {
            return;
        }
        const requestedProfileKey = `${selectedProfile.cli}:${selectedProfile.id}`;
        setRefreshing(true);
        ideSessionCleanup
            .list(selectedProfile.cli, selectedProfile.id)
            .then((result) => {
                setInventory({
                    profileKey: requestedProfileKey,
                    sessions: result.sessions,
                });
                setSelectedIds(new Set());
                setSuggestions(null);
                setFailure(null);
            })
            .catch((caught: unknown) =>
                setFailure({
                    key: requestedProfileKey,
                    message: describeError(caught),
                }),
            )
            .finally(() => setRefreshing(false));
    };

    const refresh = () => {
        refreshSessions();
        void refreshTempFiles();
    };

    /** Pre-selects the sessions and temp files the local rules suggest; the user still reviews and confirms the deletion. */
    const suggest = () => {
        if (selectedProfile === undefined || sessions === null) {
            return;
        }
        const requestedProfileKey = `${selectedProfile.cli}:${selectedProfile.id}`;
        const listedIds = new Set(sessions.map((session) => session.id));
        const listedTempNames = new Set(
            tempFiles?.map((file) => file.name) ?? [],
        );
        setSuggesting(true);
        ideSessionCleanup
            .suggest(selectedProfile.cli, selectedProfile.id)
            .then((result) => {
                if (profileKeyRef.current !== requestedProfileKey) {
                    return;
                }
                const reasons = new Map(
                    result.suggestions
                        .filter((suggestion) => listedIds.has(suggestion.id))
                        .map((suggestion) => [
                            suggestion.id,
                            suggestion.reasons,
                        ]),
                );
                const tempReasons = new Map(
                    result.tempFiles
                        .filter((suggestion) =>
                            listedTempNames.has(suggestion.id),
                        )
                        .map((suggestion) => [
                            suggestion.id,
                            suggestion.reasons,
                        ]),
                );
                setSuggestions({ profileKey: requestedProfileKey, reasons });
                setSelectedIds(new Set(reasons.keys()));
                setTempSuggestions(tempReasons);
                setSelectedTempNames(new Set(tempReasons.keys()));
                setFailure(null);
                if (reasons.size === 0 && tempReasons.size === 0) {
                    toast.info(t('usage_page.session_cleanup_suggest_none'));
                }
            })
            .catch((caught: unknown) =>
                setFailure({
                    key: requestedProfileKey,
                    message: describeError(caught),
                }),
            )
            .finally(() => setSuggesting(false));
    };

    const removeSelected = async () => {
        if (selectedProfile === undefined || selectedSessions.length === 0) {
            return;
        }

        setDeleting(true);
        try {
            const result = await ideSessionCleanup.delete(
                selectedProfile.cli,
                selectedProfile.id,
                selectedSessions.map((session) => session.id),
                true,
            );
            setConfirmTarget(null);
            toast.success(
                t('usage_page.session_cleanup_deleted', {
                    count: result.deleted,
                    size: formatBytes(result.bytes),
                }),
            );
            refreshSessions();
        } catch (caught) {
            setFailure({
                key: profileKey,
                message: describeError(caught),
            });
        } finally {
            setDeleting(false);
        }
    };

    const removeSelectedTempFiles = async () => {
        if (selectedTempFiles.length === 0) {
            return;
        }

        setDeleting(true);
        try {
            const result = await ideSessionCleanup.tempDelete(
                selectedTempFiles.map((file) => file.name),
                true,
            );
            setConfirmTarget(null);
            toast.success(
                t('usage_page.session_cleanup_temp_deleted', {
                    count: result.deleted,
                    size: formatBytes(result.bytes),
                }),
            );
            await refreshTempFiles();
        } catch (caught) {
            setTempFailure(describeError(caught));
        } finally {
            setDeleting(false);
        }
    };

    const confirmingTempFiles = confirmTarget === 'temp_files';
    const confirmCount = confirmingTempFiles
        ? selectedTempFiles.length
        : selectedSessions.length;

    return (
        <section className="flex flex-col rounded-lg border bg-card/40">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
                <div className="min-w-0">
                    <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {t('usage_page.session_cleanup_title')}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {t('usage_page.session_cleanup_description')}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <label
                        className="sr-only"
                        htmlFor="session-cleanup-profile"
                    >
                        {t('usage_page.session_cleanup_profile')}
                    </label>
                    <select
                        id="session-cleanup-profile"
                        className="h-8 max-w-56 rounded-md border bg-background px-2 text-sm"
                        value={profileKey}
                        onChange={(event) => setProfileKey(event.target.value)}
                        disabled={profiles.length === 0 || busy}
                    >
                        {profiles.map((profile) => (
                            <option
                                key={`${profile.cli}:${profile.id}`}
                                value={`${profile.cli}:${profile.id}`}
                            >
                                {PROVIDER_LABELS[profile.cli]} · {profile.name}
                            </option>
                        ))}
                    </select>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={refresh}
                        disabled={selectedProfile === undefined || busy}
                    >
                        {t('usage_page.session_cleanup_refresh')}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={suggest}
                        disabled={
                            selectedProfile === undefined ||
                            busy ||
                            sessions === null ||
                            (sessions.length === 0 && !tempFiles?.length)
                        }
                    >
                        <Sparkles />
                        {suggesting
                            ? t('usage_page.session_cleanup_suggesting')
                            : t('usage_page.session_cleanup_suggest')}
                    </Button>
                </div>
            </div>

            {failure !== null &&
                (failure.key === profileKey || failure.key === 'profiles') && (
                    <p
                        role="alert"
                        className="mx-4 my-2 text-sm text-destructive"
                    >
                        {failure.message}
                    </p>
                )}
            {loading ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                    {t('usage_page.session_cleanup_loading')}
                </p>
            ) : sessions?.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                    {t('usage_page.session_cleanup_empty')}
                </p>
            ) : sessions !== null ? (
                <>
                    {suggestionReasons !== null &&
                        suggestedSessions.length > 0 && (
                            <div className="border-b bg-primary/5 px-4 py-2">
                                <p className="flex items-center gap-1.5 text-sm font-medium">
                                    <Sparkles className="size-3.5 text-primary" />
                                    {t(
                                        'usage_page.session_cleanup_suggest_summary',
                                        {
                                            count: suggestedSessions.length,
                                            size: formatBytes(suggestedBytes),
                                        },
                                    )}
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    {t(
                                        'usage_page.session_cleanup_suggest_hint',
                                    )}
                                </p>
                            </div>
                        )}
                    <SelectAllRow
                        id="session-cleanup-select-all"
                        label={t('usage_page.session_cleanup_select_all')}
                        state={selectAllState(
                            selectedSessions.length,
                            sessions.length,
                        )}
                        onCheckedChange={(checked) =>
                            setSelectedIds(
                                checked
                                    ? new Set(
                                          sessions.map((session) => session.id),
                                      )
                                    : new Set(),
                            )
                        }
                    />
                    <SessionGroupList
                        sessions={sessions}
                        language={language}
                        selectedIds={selectedIds}
                        suggestionReasons={suggestionReasons}
                        onSelectedIdsChange={setSelectedIds}
                    />
                    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 px-4 py-2 backdrop-blur">
                        <span className="text-xs text-muted-foreground">
                            {t('usage_page.session_cleanup_selected', {
                                count: selectedSessions.length,
                                total: sessions.length,
                                size: formatBytes(selectedBytes),
                            })}
                        </span>
                        <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={selectedSessions.length === 0 || deleting}
                            onClick={() => setConfirmTarget('sessions')}
                        >
                            {t('usage_page.session_cleanup_delete')}
                        </Button>
                    </div>
                </>
            ) : null}

            <TempFilesSection
                files={tempFiles}
                failure={tempFailure}
                language={language}
                selectedNames={selectedTempNames}
                selectedCount={selectedTempFiles.length}
                selectedBytes={selectedTempBytes}
                suggestions={tempSuggestions}
                suggestedCount={suggestedTempFiles.length}
                suggestedBytes={suggestedTempBytes}
                deleting={deleting}
                onSelectedNamesChange={setSelectedTempNames}
                onDelete={() => setConfirmTarget('temp_files')}
            />

            <Dialog
                open={confirmTarget !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setConfirmTarget(null);
                    }
                }}
            >
                <DialogContent>
                    <DialogTitle>
                        {confirmingTempFiles
                            ? t('usage_page.session_cleanup_temp_confirm_title')
                            : t('usage_page.session_cleanup_confirm_title')}
                    </DialogTitle>
                    <DialogDescription>
                        {confirmingTempFiles
                            ? t(
                                  'usage_page.session_cleanup_temp_confirm_description',
                                  {
                                      count: selectedTempFiles.length,
                                      size: formatBytes(selectedTempBytes),
                                  },
                              )
                            : t(
                                  'usage_page.session_cleanup_confirm_description',
                                  {
                                      provider: selectedProfile
                                          ? PROVIDER_LABELS[selectedProfile.cli]
                                          : '',
                                      count: selectedSessions.length,
                                      size: formatBytes(selectedBytes),
                                  },
                              )}
                        {confirmingTempFiles && selectedTempInChat > 0 && (
                            <span className="mt-2 block">
                                {t(
                                    'usage_page.session_cleanup_temp_confirm_in_chat',
                                    { count: selectedTempInChat },
                                )}
                            </span>
                        )}
                    </DialogDescription>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setConfirmTarget(null)}
                            disabled={deleting}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() =>
                                void (confirmingTempFiles
                                    ? removeSelectedTempFiles()
                                    : removeSelected())
                            }
                            disabled={deleting || confirmCount === 0}
                        >
                            {t('usage_page.session_cleanup_confirm_action')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}

function SessionGroupList({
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
    // * Share bars are relative to the largest group, as in the process table.
    const largestGroupBytes = Math.max(
        1,
        ...groups.map((group) => group.sizeBytes),
    );
    // * Every group starts collapsed, so a list of thousands of sessions renders only its group headers.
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
                        <div className="flex min-w-0 items-center gap-3 px-4 py-1.5 hover:bg-muted/30">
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
                                        'size-4 shrink-0 text-muted-foreground transition-transform',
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
                                        className="block h-1 rounded-full bg-muted-foreground/40"
                                        style={{
                                            width: `${Math.max(2, (group.sizeBytes / largestGroupBytes) * 100)}%`,
                                        }}
                                    />
                                </span>
                            </button>
                        </div>
                        {isExpanded && (
                            <ul id={listId} className="border-y bg-muted/10">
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

function SessionRow({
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

function SelectAllRow({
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
                // * From "some selected" a click selects every row, like most file managers.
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

/** Pasted chat attachments in the app cache: a separate group with its own selection and delete button. */
function TempFilesSection({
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
    const totalBytes =
        files?.reduce((total, file) => total + file.sizeBytes, 0) ?? 0;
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
                        <div className="border-b bg-primary/5 px-4 py-2">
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

function TempFileRow({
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
        <li className="flex min-w-0 items-start gap-3 px-4 py-1.5 hover:bg-muted/30">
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
