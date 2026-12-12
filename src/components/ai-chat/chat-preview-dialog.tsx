import type { ReactNode } from 'react';
import { DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function ChatPreviewDialog({
    title,
    children,
    className,
}: {
    title: string;
    children: ReactNode;
    className?: string;
}) {
    return (
        <DialogContent
            aria-describedby={undefined}
            className={cn(
                'flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-5xl flex-col overflow-hidden sm:max-w-5xl',
                className,
            )}
        >
            <DialogTitle className="pr-6 text-sm leading-6 break-all">
                {title}
            </DialogTitle>
            {children}
        </DialogContent>
    );
}
