import { lazy, Suspense, useContext, useState } from 'react';
import type { ComponentProps } from 'react';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { ChatPreviewDialog } from './chat-preview-dialog';
import { LocalImage } from './chat-image';
import { ProjectRootContext } from '@/contexts/project-root-context';
import { parseMarkdownLink } from '@/lib/markdown-links';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const FilePane = lazy(() =>
    import('@/components/shell/tab-pane').then((module) => ({
        default: module.FilePane,
    })),
);

export function MarkdownLink({
    href = '',
    children,
    className,
    ...props
}: ComponentProps<'a'>) {
    const [open, setOpen] = useState(false);
    const root = useContext(ProjectRootContext);
    const link = parseMarkdownLink(href);
    const classes = cn(
        'font-medium break-all text-primary underline underline-offset-2 hover:opacity-80',
        className,
    );
    if (link === null) return <span>{children}</span>;
    if (link.kind !== 'local')
        return (
            <a
                {...props}
                href={link.href}
                className={classes}
                target={link.kind === 'external' ? '_blank' : undefined}
                rel={
                    link.kind === 'external' ? 'noreferrer noopener' : undefined
                }
            >
                {children}
            </a>
        );
    const isImage = /\.(?:png|jpe?g|gif|webp)$/i.test(link.path);
    const path =
        root !== undefined && link.path.startsWith(`${root}/`)
            ? link.path.slice(root.length + 1)
            : link.path;
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <a
                    {...props}
                    href={link.path}
                    className={classes}
                    onClick={(event) => {
                        event.preventDefault();
                        setOpen(true);
                    }}
                >
                    {children}
                </a>
            </DialogTrigger>
            <ChatPreviewDialog title={link.path}>
                {open &&
                    (isImage ? (
                        <LocalImage
                            path={link.path}
                            alt={link.path}
                            variant="preview"
                        />
                    ) : root !== undefined ? (
                        <Suspense fallback={<p>{t('loading_rows.loading')}</p>}>
                            <div className="flex h-[70dvh] min-h-0 min-w-0 [&_section[aria-label]]:flex!">
                                <FilePane root={root} path={path} />
                            </div>
                        </Suspense>
                    ) : (
                        <p role="alert">
                            {t('common.something_went_wrong')} {link.path}
                        </p>
                    ))}
            </ChatPreviewDialog>
        </Dialog>
    );
}
