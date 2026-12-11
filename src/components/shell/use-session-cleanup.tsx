import { formatBytes } from '@/lib/format-bytes';

import { t, useLanguage } from '@/lib/i18n';

import { ideProfiles, type Profile } from '@/lib/ide-profiles';

import {
    ideSessionCleanup,
    type SessionCleanupCli,
    type SessionFile,
    type SessionSuggestionReason,
    type TempFile,
} from '@/lib/ide-session-cleanup';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { toast } from 'sonner';

import { type SessionCleanupPanel } from './session-cleanup-panel';
import {
    describeError,
    isSessionProfile,
    profileKeyOf,
    sumBytes,
} from './session-cleanup-utils';

export function useSessionCleanup({
    active,
}: Parameters<typeof SessionCleanupPanel>[0]) {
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
        (profile) => profileKeyOf(profile) === profileKey,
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
    const selectedBytes = sumBytes(selectedSessions);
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
    const suggestedBytes = sumBytes(suggestedSessions);
    const selectedTempFiles = useMemo(
        () =>
            tempFiles?.filter((file) => selectedTempNames.has(file.name)) ?? [],
        [tempFiles, selectedTempNames],
    );
    const selectedTempBytes = sumBytes(selectedTempFiles);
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
    const suggestedTempBytes = sumBytes(suggestedTempFiles);
    const busy = loading || refreshing || deleting || suggesting;

    const applyTempFiles = useCallback((files: TempFile[]) => {
        setTempFiles(files);
        setSelectedTempNames(new Set());
        setTempSuggestions(null);
        setTempFailure(null);
    }, []);

    const applySessions = useCallback((key: string, listed: SessionFile[]) => {
        setInventory({ profileKey: key, sessions: listed });
        setSelectedIds(new Set());
        setSuggestions(null);
        setFailure(null);
    }, []);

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
                    available.some((profile) => profileKeyOf(profile) === key)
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
                    applyTempFiles(result.files);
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
    }, [active, applyTempFiles]);

    useEffect(() => {
        if (!active || selectedProfile === undefined) {
            return;
        }

        let current = true;
        ideSessionCleanup
            .list(selectedProfile.cli, selectedProfile.id)
            .then((result) => {
                if (current) {
                    applySessions(profileKey, result.sessions);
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
    }, [active, applySessions, profileKey, selectedProfile]);

    const refreshTempFiles = () =>
        ideSessionCleanup
            .tempList()
            .then((result) => applyTempFiles(result.files))
            .catch((caught: unknown) => setTempFailure(describeError(caught)));

    const refreshSessions = () => {
        if (selectedProfile === undefined) {
            return;
        }
        const requestedProfileKey = profileKeyOf(selectedProfile);
        setRefreshing(true);
        ideSessionCleanup
            .list(selectedProfile.cli, selectedProfile.id)
            .then((result) =>
                applySessions(requestedProfileKey, result.sessions),
            )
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

    const suggest = () => {
        if (selectedProfile === undefined || sessions === null) {
            return;
        }
        const requestedProfileKey = profileKeyOf(selectedProfile);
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
    return {
        language,
        profiles,
        profileKey,
        setProfileKey,
        selectedIds,
        setSelectedIds,
        deleting,
        failure,
        suggestions,
        suggesting,
        tempFiles,
        selectedTempNames,
        setSelectedTempNames,
        tempSuggestions,
        tempFailure,
        confirmTarget,
        setConfirmTarget,
        selectedProfile,
        sessions,
        loading,
        selectedSessions,
        selectedBytes,
        suggestionReasons,
        suggestedSessions,
        suggestedBytes,
        selectedTempFiles,
        selectedTempBytes,
        selectedTempInChat,
        suggestedTempFiles,
        suggestedTempBytes,
        busy,
        refresh,
        suggest,
        removeSelected,
        removeSelectedTempFiles,
        confirmingTempFiles,
        confirmCount,
    };
}
