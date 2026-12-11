import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from '@/components/ui/dialog';
import { formatBytes } from '@/lib/format-bytes';
import { t } from '@/lib/i18n';
import { Sparkles } from 'lucide-react';
import {
    SelectAllRow,
    selectAllState,
    SessionGroupList,
    TempFilesSection,
} from './session-cleanup-lists';
import { profileKeyOf, PROVIDER_LABELS } from './session-cleanup-utils';
import { useSessionCleanup } from './use-session-cleanup';

export function SessionCleanupPanel({ active }: { active: boolean }) {
    const {
        language,
        profiles,
        profileKey,
        setProfileKey,
        selectedIds,
        setSelectedIds,
        deleting,
        failure,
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
    } = useSessionCleanup({ active });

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
                                key={profileKeyOf(profile)}
                                value={profileKeyOf(profile)}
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
                            <div className="animate-in border-b bg-primary/5 px-4 py-2 duration-200 fade-in-0 motion-reduce:animate-none">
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

export {
    describeError,
    isSessionProfile,
    profileKeyOf,
    PROVIDER_LABELS,
    sumBytes,
} from './session-cleanup-utils';
