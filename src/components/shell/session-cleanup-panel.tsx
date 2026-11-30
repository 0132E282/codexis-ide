import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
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
} from '@/lib/ide-session-cleanup';
import { t, translateError, useLanguage } from '@/lib/i18n';

const PROVIDER_LABELS: Record<SessionCleanupCli, string> = {
    claude: 'Claude',
    codex: 'Codex',
};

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
    const [confirmOpen, setConfirmOpen] = useState(false);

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
                        message: translateError(errorText(caught)),
                    });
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
                    setFailure(null);
                }
            })
            .catch((caught: unknown) => {
                if (current) {
                    setFailure({
                        key: profileKey,
                        message: translateError(errorText(caught)),
                    });
                }
            });

        return () => {
            current = false;
        };
    }, [active, profileKey, selectedProfile]);

    const refresh = () => {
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
                setFailure(null);
            })
            .catch((caught: unknown) =>
                setFailure({
                    key: requestedProfileKey,
                    message: translateError(errorText(caught)),
                }),
            )
            .finally(() => setRefreshing(false));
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
            setConfirmOpen(false);
            toast.success(
                t('usage_page.session_cleanup_deleted', {
                    count: result.deleted,
                    size: formatBytes(result.bytes),
                }),
            );
            refresh();
        } catch (caught) {
            setFailure({
                key: profileKey,
                message: translateError(errorText(caught)),
            });
        } finally {
            setDeleting(false);
        }
    };

    return (
        <section className="rounded-lg border bg-card/30">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                <div>
                    <h2 className="font-semibold">
                        {t('usage_page.session_cleanup_title')}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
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
                        className="h-9 max-w-56 rounded-md border bg-background px-2 text-sm"
                        value={profileKey}
                        onChange={(event) => setProfileKey(event.target.value)}
                        disabled={
                            profiles.length === 0 ||
                            loading ||
                            refreshing ||
                            deleting
                        }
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
                        onClick={refresh}
                        disabled={
                            selectedProfile === undefined ||
                            loading ||
                            refreshing ||
                            deleting
                        }
                    >
                        {t('usage_page.session_cleanup_refresh')}
                    </Button>
                </div>
            </div>

            {failure !== null &&
                (failure.key === profileKey || failure.key === 'profiles') && (
                    <p
                        role="alert"
                        className="m-4 rounded-md border border-destructive/30 p-3 text-sm text-destructive"
                    >
                        {failure.message}
                    </p>
                )}
            {loading ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">
                    {t('usage_page.session_cleanup_loading')}
                </p>
            ) : sessions?.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted-foreground">
                    {t('usage_page.session_cleanup_empty')}
                </p>
            ) : sessions !== null ? (
                <>
                    <ul className="max-h-72 divide-y overflow-y-auto">
                        {sessions?.map((session) => (
                            <SessionRow
                                key={session.id}
                                session={session}
                                language={language}
                                checked={selectedIds.has(session.id)}
                                onCheckedChange={(checked) =>
                                    setSelectedIds((current) => {
                                        const next = new Set(current);
                                        if (checked) {
                                            next.add(session.id);
                                        } else {
                                            next.delete(session.id);
                                        }
                                        return next;
                                    })
                                }
                            />
                        ))}
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
                        <span className="text-xs text-muted-foreground">
                            {t('usage_page.session_cleanup_selected', {
                                count: selectedSessions.length,
                                size: formatBytes(selectedBytes),
                            })}
                        </span>
                        <Button
                            type="button"
                            variant="destructive"
                            disabled={selectedSessions.length === 0 || deleting}
                            onClick={() => setConfirmOpen(true)}
                        >
                            {t('usage_page.session_cleanup_delete')}
                        </Button>
                    </div>
                </>
            ) : null}

            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <DialogContent>
                    <DialogTitle>
                        {t('usage_page.session_cleanup_confirm_title')}
                    </DialogTitle>
                    <DialogDescription>
                        {t('usage_page.session_cleanup_confirm_description', {
                            provider: selectedProfile
                                ? PROVIDER_LABELS[selectedProfile.cli]
                                : '',
                            count: selectedSessions.length,
                            size: formatBytes(selectedBytes),
                        })}
                    </DialogDescription>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setConfirmOpen(false)}
                            disabled={deleting}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() => void removeSelected()}
                            disabled={deleting || selectedSessions.length === 0}
                        >
                            {t('usage_page.session_cleanup_confirm_action')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}

function SessionRow({
    session,
    language,
    checked,
    onCheckedChange,
}: {
    session: SessionFile;
    language: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
}) {
    return (
        <li className="flex min-w-0 items-start gap-3 px-4 py-3">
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
                    {session.group && (
                        <span className="ml-2 font-normal text-muted-foreground">
                            {session.group}
                        </span>
                    )}
                </span>
                <span className="text-xs text-muted-foreground">
                    {formatModifiedAt(session.modifiedAt, language)} ·{' '}
                    {formatBytes(session.sizeBytes)}
                </span>
            </label>
        </li>
    );
}
