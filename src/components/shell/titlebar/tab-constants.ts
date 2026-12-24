export const GROUP_KEY = 'group';
export const TAB_TRANSITION =
    'transition-[color,background-color,box-shadow] duration-150 ease-out motion-reduce:transition-none';
export const TAB_ICON_BUTTON =
    'flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-[color,background-color,opacity] duration-150 hover:bg-accent hover:text-foreground motion-reduce:transition-none';

export const isInside = (element: Element | null, x: number, y: number) => {
    const box = element?.getBoundingClientRect();

    return (
        box !== undefined &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom
    );
};
