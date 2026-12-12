import { useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';

import { LIVE_REFRESH_MS } from '@/components/code-viewer/constants';

import { type useFileSession } from './use-file-session';

export function useFileSessionState({
    repo,
    localRoot,
}: Parameters<typeof useFileSession>[0]) {
    const [selected, setSelected] = useState<string | null>(null);
    // * Files open as tabs (the active one is `selected`); an unsaved edit of a tab that is not active waits in `drafts`.
    const [tabs, setTabs] = useState<string[]>([]);
    // * Like VS Code: a file opened by a click is a preview tab (italic) that the next opened file replaces; typing or saving keeps it.
    const [previewTab, setPreviewTab] = useState<string | null>(null);
    const previewRef = useRef<string | null>(null);

    previewRef.current = previewTab;

    const moveTab = (from: string, to: string) =>
        setTabs((current) => {
            const without = current.filter((item) => item !== from);

            without.splice(current.indexOf(to), 0, from);

            return without;
        });
    const drafts = useRef(new Map<string, string>());
    const [content, setContent] = useState<string | null>(null);
    // * The column left of the tree shows the open file, or (local projects) every file that differs from git HEAD.
    const [view, setView] = useState<'files' | 'changes'>('files');
    // * The person's unsaved edit of the open local file (null = none).
    const [draft, setDraftState] = useState<string | null>(null);
    // * Counts every change of the text or the open file: a disk read that started before a change is stale and is dropped.
    const versionRef = useRef(0);
    const savingRef = useRef(false);
    const setDraft = (next: string | null) => {
        versionRef.current += 1;
        setDraftState(next);

        // * An edit typed back to the disk's text is no longer unsaved.
        if (next === null && selected !== null) {
            drafts.current.delete(selected);
        }
    };
    // * Where the AI changed the open file: the editor scrolls there (the first changed line of the stored diff).
    // * While an edit the AI just wrote is "typed" into the editor: the text shown (null: the file as it is).
    const [typing, setTyping] = useState<string | null>(null);
    const stopTyping = useRef<() => void>(() => undefined);
    const [revealAt, setRevealAt] = useState<{
        line: number;
        count: number;
        id: number;
    } | null>(null);
    // * The open local file as it is in git HEAD (null: not tracked, or no git): the editor marks the lines that differ.
    const [baseline, setBaseline] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    // * For a changed file: the AI's version, shown as a diff against `content` (the file as it is on the default branch).
    const [proposed, setProposed] = useState<string | null>(null);
    // * For an applied local edit: the file before the edit, rebuilt from the stored diff (the diff's left side).
    const [base, setBase] = useState<string | null>(null);
    const [fileError, setFileError] = useState<string | null>(null);
    // * An image file arrives as a data URL and is shown as a picture instead of text.
    const [image, setImage] = useState<string | null>(null);

    // * Another project: its files are not these tabs.
    const shownRepo = useRef(repo);

    useEffect(() => {
        if (shownRepo.current !== repo) {
            shownRepo.current = repo;
            drafts.current.clear();
            setTabs([]);
            setPreviewTab(null);
            setSelected(null);
        }
    }, [repo]);

    // * An open local file follows the disk: every few seconds (tab visible, not while a diff is shown) it is read again and replaced only when its text changed.
    const contentRef = useRef<string | null>(null);

    const draftRef = useRef<string | null>(null);

    useEffect(() => {
        contentRef.current = content;
    }, [content]);

    useEffect(() => {
        draftRef.current = draft;
    }, [draft]);

    useEffect(() => {
        if (localRoot === null || selected === null || proposed !== null) {
            return;
        }

        let cancelled = false;
        const timer = window.setInterval(() => {
            // * An unsaved edit is never replaced by the disk's text.
            if (
                document.hidden ||
                contentRef.current === null ||
                draftRef.current !== null ||
                savingRef.current
            ) {
                return;
            }

            const startedVersion = versionRef.current;

            api.get<{ content?: string; image?: string }>(
                '/ai-chat/local/file',
                { params: { root: localRoot, path: selected } },
            )
                .then(({ data }) => {
                    // * The answer is stale when typing, a save or another file came in while it was on its way.
                    if (
                        !cancelled &&
                        draftRef.current === null &&
                        !savingRef.current &&
                        versionRef.current === startedVersion &&
                        data.content !== undefined &&
                        data.content !== contentRef.current
                    ) {
                        setContent(data.content);
                    }
                })
                .catch(() => undefined);
        }, LIVE_REFRESH_MS);

        return () => {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [localRoot, selected, proposed]);
    return {
        selected,
        setSelected,
        tabs,
        setTabs,
        previewTab,
        setPreviewTab,
        previewRef,
        moveTab,
        drafts,
        content,
        setContent,
        view,
        setView,
        draft,
        setDraftState,
        versionRef,
        savingRef,
        setDraft,
        typing,
        setTyping,
        stopTyping,
        revealAt,
        setRevealAt,
        baseline,
        setBaseline,
        saving,
        setSaving,
        saveError,
        setSaveError,
        proposed,
        setProposed,
        base,
        setBase,
        fileError,
        setFileError,
        image,
        setImage,
        draftRef,
    };
}
