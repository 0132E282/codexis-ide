import { ChevronLeft, ChevronRight, MessageSquareText } from 'lucide-react';

import { useState } from 'react';

import type { FormEvent } from 'react';

import { cn } from '@/lib/utils';

import { t } from '@/lib/i18n';

import type { Change } from '@/components/ai-chat/local-changes';

import { Button } from '@/components/ui/button';

import { Input } from '@/components/ui/input';

export type ChangeFilter = 'all' | Change['status'];

export const DESKTOP_VIEWPORT_QUERY = '(min-width: 64rem)';

export function subscribeToDesktopViewport(onChange: () => void) {
    const query = window.matchMedia(DESKTOP_VIEWPORT_QUERY);

    query.addEventListener('change', onChange);

    return () => query.removeEventListener('change', onChange);
}

export function isDesktopViewport() {
    return window.matchMedia(DESKTOP_VIEWPORT_QUERY).matches;
}

export const FILTERS: { key: ChangeFilter; label: string }[] = [
    { key: 'all', label: 'changes_panel.filter_all' },
    { key: 'M', label: 'changes_panel.filter_modified' },
    { key: 'A', label: 'changes_panel.filter_added' },
    { key: 'D', label: 'changes_panel.filter_deleted' },
];

/** The searchable, filterable changed-file list shared by desktop and mobile. */
export function ChangesFilters({
    query,
    onQueryChange,
    filter,
    onFilterChange,
}: {
    query: string;
    onQueryChange: (query: string) => void;
    filter: ChangeFilter;
    onFilterChange: (filter: ChangeFilter) => void;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2 border-b bg-sidebar/30 p-3">
            <Input
                type="search"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder={t('changes_panel.search_files')}
                aria-label={t('changes_panel.search_files')}
                className="h-8 text-sm"
            />
            <div
                role="group"
                aria-label={t('changes_panel.filter_status')}
                className="flex min-w-0 gap-1 overflow-x-auto"
            >
                {FILTERS.map(({ key, label }) => (
                    <Button
                        key={key}
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-pressed={filter === key}
                        onClick={() => onFilterChange(key)}
                        className={cn(
                            'text-muted-foreground',
                            filter === key &&
                                'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/25 hover:bg-primary/20',
                        )}
                    >
                        {t(label)}
                    </Button>
                ))}
            </div>
        </div>
    );
}

export function FileNavigation({
    files,
    selectedPath,
    onSelect,
}: {
    files: Change[];
    selectedPath: string | null;
    onSelect: (path: string) => void;
}) {
    const selectedIndex = files.findIndex((file) => file.path === selectedPath);

    if (files.length === 0) {
        return null;
    }

    const selectOffset = (offset: number) => {
        const index = selectedIndex < 0 ? 0 : selectedIndex;
        const nextIndex = (index + offset + files.length) % files.length;

        onSelect(files[nextIndex].path);
    };

    return (
        <div className="flex shrink-0 items-center gap-1">
            <span className="px-1 text-xs text-muted-foreground tabular-nums">
                {t('changes_panel.file_of_count', {
                    current: selectedIndex < 0 ? 1 : selectedIndex + 1,
                    count: files.length,
                })}
            </span>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('changes_panel.previous_file')}
                title={t('changes_panel.previous_file')}
                disabled={files.length < 2}
                onClick={() => selectOffset(-1)}
            >
                <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('changes_panel.next_file')}
                title={t('changes_panel.next_file')}
                disabled={files.length < 2}
                onClick={() => selectOffset(1)}
            >
                <ChevronRight aria-hidden="true" />
            </Button>
        </div>
    );
}

export function ReviewNoteComposer({
    path,
    onSend,
}: {
    path: string;
    onSend: (path: string, note: string) => void;
}) {
    const [note, setNote] = useState('');
    const inputId = 'changes-review-note';

    const send = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const text = note.trim();

        if (text === '') {
            return;
        }

        onSend(path, text);
        setNote('');
    };

    return (
        <form
            onSubmit={send}
            className="flex flex-col gap-2 border-b bg-sidebar/20 p-3"
        >
            <div className="flex items-start gap-2">
                <MessageSquareText
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
                <div className="min-w-0">
                    <label
                        htmlFor={inputId}
                        className="text-sm font-medium text-foreground"
                    >
                        {t('changes_panel.review_note_title')}
                    </label>
                    <p className="text-xs text-muted-foreground">
                        {t('changes_panel.review_note_for_file', { path })}
                    </p>
                </div>
            </div>
            <p className="text-xs text-muted-foreground">
                {t('changes_panel.review_note_description')}
            </p>
            <textarea
                id={inputId}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t('changes_panel.review_note_placeholder')}
                className="min-h-20 w-full resize-y rounded-sm border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
            <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={note.trim() === ''}>
                    {t('changes_panel.send_note_to_agent')}
                </Button>
            </div>
        </form>
    );
}
