import { invoke } from '@tauri-apps/api/core';
import { useContext, useEffect, useRef, useState } from 'react';
import { ProjectRootContext } from '@/contexts/project-root-context';
import { mediaMime } from '@/lib/media-file';
import { cn } from '@/lib/utils';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { ChatPreviewDialog } from './chat-preview-dialog';
import { t } from '@/lib/i18n';

const LOCAL_IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** Whether `url` is a path on this machine (relative, or absolute) to a picture, not a link with a scheme. */
export function isLocalImagePath(url: string): boolean {
    return (
        LOCAL_IMAGE.test(url) &&
        !/^(?:\/\/|\\\\)/.test(url) &&
        (!/^[a-z][a-z\d+.-]*:/i.test(url) || /^[a-z]:[/\\]/i.test(url))
    );
}

/** A picture in the answer: click to see it at full size. */
export function ChatImage({
    src,
    alt,
    className,
}: {
    src: string;
    alt: string;
    className?: string;
}) {
    return (
        <Dialog>
            <DialogTrigger asChild>
                <button
                    type="button"
                    title={alt}
                    aria-label={alt || undefined}
                    className={cn(
                        'my-2 block max-w-full cursor-zoom-in focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        className,
                    )}
                >
                    <ImageRaster src={src} alt={alt} className="max-h-72" />
                </button>
            </DialogTrigger>
            <ChatPreviewDialog title={alt}>
                <ImageRaster src={src} alt={alt} className="max-h-[70dvh]" />
            </ChatPreviewDialog>
        </Dialog>
    );
}

function ImageRaster({
    src,
    alt,
    className,
}: {
    src: string;
    alt: string;
    className: string;
}) {
    const [failedSource, setFailedSource] = useState<string | null>(null);

    if (failedSource === src) {
        return (
            <span role="alert" className="font-mono text-xs break-all">
                {t('chat_image.unavailable', { path: alt })}
            </span>
        );
    }

    return (
        <img
            src={src}
            alt={alt}
            onError={() => setFailedSource(src)}
            className={cn(
                'min-h-0 min-w-0 max-w-full rounded-lg border object-contain',
                className,
            )}
        />
    );
}

/** A picture the AI saved on disk (inside the project or a temp folder): read through the backend, which refuses any other path. Shows the path while it loads or when it cannot be read. */
export function LocalImage({
    path,
    alt,
    variant = 'thumbnail',
}: {
    path: string;
    alt: string;
    variant?: 'thumbnail' | 'preview';
}) {
    const root = useContext(ProjectRootContext);
    const request = useRef<{
        path: string;
        root: string | undefined;
        bytes: Promise<ArrayBuffer>;
    } | null>(null);
    const [preview, setPreview] = useState<{
        path: string;
        root: string | undefined;
        source: string | null;
    } | null>(null);

    useEffect(() => {
        const mime = mediaMime(path);
        let url: string | null = null;
        let cancelled = false;

        if (request.current?.path !== path || request.current?.root !== root) {
            request.current = {
                path,
                root,
                bytes: invoke<ArrayBuffer>('chat_image_read', { path, root }),
            };
        }
        request.current.bytes
            .then((bytes) => {
                if (!cancelled) {
                    url = URL.createObjectURL(
                        new Blob([bytes], { type: mime ?? 'image/png' }),
                    );
                    setPreview({ path, root, source: url });
                }
            })
            .catch(() => {
                if (!cancelled) setPreview({ path, root, source: null });
            });

        return () => {
            cancelled = true;

            if (url !== null) {
                URL.revokeObjectURL(url);
            }
        };
    }, [path, root]);

    return preview === null ||
        preview.path !== path ||
        preview.root !== root ? (
        <span className="font-mono text-xs break-all">{alt || path}</span>
    ) : preview.source === null ? (
        <span role="alert" className="font-mono text-xs break-all">
            {t('chat_image.unavailable', { path: alt || path })}
        </span>
    ) : variant === 'preview' ? (
        <ImageRaster
            key={preview.source}
            src={preview.source}
            alt={alt || path}
            className="max-h-[70dvh]"
        />
    ) : (
        <ChatImage
            key={preview.source}
            src={preview.source}
            alt={alt || path}
        />
    );
}
