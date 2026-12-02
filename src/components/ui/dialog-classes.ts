export const DIALOG_OVERLAY_CLASSES =
    'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/80';

export const DIALOG_CONTENT_CLASSES =
    'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed left-[50%] top-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg';

export const DIALOG_HEADER_CLASSES =
    'flex flex-col gap-2 text-center sm:text-left';

export const DIALOG_FOOTER_CLASSES =
    'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end';

export const DIALOG_DESCRIPTION_CLASSES = 'text-muted-foreground text-sm';
