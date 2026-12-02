import { useCallback, useEffect, useRef, useState } from 'react';
import type { Attachment } from '@/components/shell/chat/attachment';
import { useStableCallback } from '@/components/shell/chat/use-stable-callback';
import { errorText, ide } from '@/lib/ide';
import { t } from '@/lib/i18n';

function releasePreview(attachment: Attachment) {
    if (attachment.preview !== null) {
        URL.revokeObjectURL(attachment.preview);
    }
}

export function useAttachments(
    root: string,
    attachFile: { path: string; n: number } | null,
    selectedFile: string | null = null,
    getConversation?: () => number | undefined,
) {
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [attachError, setAttachError] = useState<string | null>(null);
    const attachmentCounter = useRef(0);

    const pasteFiles = useCallback(
        (files: File[]) => {
            setAttachError(null);
            files.forEach((file) =>
                ide
                    .saveAttachment(file, {
                        root,
                        conversation: getConversation?.(),
                    })
                    .then((path) =>
                        setAttachments((current) => [
                            ...current,
                            {
                                id: `attachment-${attachmentCounter.current++}`,
                                name: file.name || t('use_attachments.file'),
                                path,
                                preview: file.type.startsWith('image/')
                                    ? URL.createObjectURL(file)
                                    : null,
                            },
                        ]),
                    )
                    .catch((caught) => setAttachError(errorText(caught))),
            );
        },
        [root, getConversation],
    );

    const pastePaths = useCallback((paths: string[]) => {
        setAttachError(null);
        setAttachments((current) => [
            ...current,
            ...paths.map((path) => ({
                id: `attachment-${attachmentCounter.current++}`,
                name: path.split('/').pop() ?? path,
                path,
                preview: null,
            })),
        ]);
    }, []);

    useEffect(() => {
        if (attachFile === null) {
            return;
        }

        const path = `${root.replace(/\/$/, '')}/${attachFile.path}`;

        setAttachments((current) =>
            current.some((item) => item.path === path)
                ? current.map((item) =>
                      item.path === path ? { ...item, selected: false } : item,
                  )
                : [
                      ...current,
                      {
                          id: `attachment-${attachmentCounter.current++}`,
                          name: attachFile.path.split('/').pop() ?? path,
                          path,
                          preview: null,
                      },
                  ],
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attachFile]);

    const pasteReference = useCallback((reference: string) => {
        const match = /^(.+):(\d+)(?:-(\d+))?$/.exec(reference);

        if (match === null) {
            return;
        }

        const path = match[1];
        const start = Number(match[2]);
        const end = match[3] === undefined ? start : Number(match[3]);

        setAttachments((current) =>
            current.some(
                (item) =>
                    item.path === path &&
                    item.lines?.start === start &&
                    item.lines.end === end,
            )
                ? current
                : [
                      ...current,
                      {
                          id: `attachment-${attachmentCounter.current++}`,
                          name: path.split('/').pop() ?? path,
                          path,
                          preview: null,
                          lines: { start, end },
                      },
                  ],
        );
    }, []);

    useEffect(() => {
        const path =
            selectedFile === null
                ? null
                : `${root.replace(/\/$/, '')}/${selectedFile}`;

        setAttachments((current) => {
            const others = current.filter((item) => item.selected !== true);

            if (path === null || others.some((item) => item.path === path)) {
                return others.length === current.length ? current : others;
            }

            return [
                ...others,
                {
                    id: `attachment-${attachmentCounter.current++}`,
                    name: selectedFile?.split('/').pop() ?? path,
                    path,
                    preview: null,
                    selected: true,
                },
            ];
        });
    }, [root, selectedFile]);

    const removeAttachment = useStableCallback((id: string) => {
        const removed = attachments.find((item) => item.id === id);

        if (removed !== undefined) {
            releasePreview(removed);
        }

        setAttachments((current) => current.filter((item) => item.id !== id));
    });

    const clearAfterSend = useStableCallback(() => {
        attachments.forEach(releasePreview);
        setAttachments([]);
        setAttachError(null);
    });

    const reset = useCallback(() => {
        setAttachments([]);
        setAttachError(null);
    }, []);

    return {
        attachments,
        attachError,
        pasteFiles,
        pastePaths,
        pasteReference,
        removeAttachment,
        clearAfterSend,
        reset,
    };
}
