import type { PointerEvent as ReactPointerEvent } from 'react';
import { store } from '@/store';
import { splitDragChanged } from '@/store/split-drag-slice';
import type { SplitDragSource, SplitDragState } from '@/store/split-drag-slice';

export type { SplitDragSource, SplitDragState };

// * Pixels the pointer moves before a press becomes a drag, so a click still opens the chat.
const DRAG_THRESHOLD = 6;
const INTERACTIVE =
    'button, a, input, textarea, select, [role="button"], [role="menuitem"], [role="combobox"]';

// * The drag is followed with pointer events, not HTML5 drag and drop: Tauri's native file drop (used by the file tree) takes the webview's drag events on macOS, so dragover and drop never reach the page there.
const publish = (next: SplitDragState | null) => {
    store.dispatch(splitDragChanged(next));
};

export const getSplitDrag = () => store.getState().splitDrag.current;

export const subscribeSplitDrag = (listener: () => void) => {
    let previous = getSplitDrag();

    return store.subscribe(() => {
        const next = getSplitDrag();

        if (next !== previous) {
            previous = next;
            listener();
        }
    });
};

/** The label that follows the pointer while dragging. */
function createGhost(source: SplitDragSource) {
    const ghost = document.createElement('div');

    ghost.setAttribute('aria-hidden', 'true');
    ghost.dataset.testid = 'split-drag-ghost';
    ghost.className =
        'pointer-events-none fixed top-0 left-0 z-[100] max-w-60 truncate rounded-md border border-primary/40 bg-background/95 px-2.5 py-1 text-xs font-medium text-foreground shadow-lg will-change-transform';
    ghost.textContent =
        source.kind === 'chat'
            ? source.chat.title || '…'
            : source.kind === 'tabs'
              ? source.label
              : source.name;
    document.body.append(ghost);

    return ghost;
}

/** Starts a drag towards the split screen from a pointer press on a source (a sidebar chat or project, a pane header). Presses on a button inside the source are left to that button. */
export function beginSplitDrag(
    event: ReactPointerEvent<HTMLElement>,
    source: SplitDragSource,
) {
    const interactive = (event.target as Element).closest(INTERACTIVE);

    if (
        event.button !== 0 ||
        !event.isPrimary ||
        (interactive !== null && interactive !== event.currentTarget)
    ) {
        return;
    }

    const element = event.currentTarget;
    const pointerId = event.pointerId;
    const start = { x: event.clientX, y: event.clientY };
    let ghost: HTMLDivElement | null = null;
    let previousUserSelect = '';
    let previousWebkitUserSelect = '';
    let isCancelled = false;
    let last = { x: start.x, y: start.y, altKey: event.altKey };

    let frame: number | undefined;

    const moveGhost = () => {
        if (ghost !== null) {
            ghost.style.transform = `translate3d(${last.x + 12}px, ${last.y + 12}px, 0)`;
        }
    };
    const cancelFrame = () => {
        if (frame !== undefined) {
            cancelAnimationFrame(frame);
            frame = undefined;
        }
    };
    const show = () => {
        moveGhost();

        if (frame !== undefined) {
            return;
        }

        frame = requestAnimationFrame(() => {
            frame = undefined;
            publish({ source, ...last, isDropped: false });
        });
    };
    const onMove = (move: PointerEvent) => {
        if (move.pointerId !== pointerId || isCancelled) {
            return;
        }

        last = { x: move.clientX, y: move.clientY, altKey: move.altKey };

        if (ghost === null) {
            if (
                Math.hypot(last.x - start.x, last.y - start.y) < DRAG_THRESHOLD
            ) {
                return;
            }

            ghost = createGhost(source);
            previousUserSelect = document.body.style.userSelect;
            previousWebkitUserSelect = document.body.style.getPropertyValue(
                '-webkit-user-select',
            );
            window.getSelection()?.removeAllRanges();
            document.body.style.userSelect = 'none';
            document.body.style.setProperty('-webkit-user-select', 'none');
            // * Captured, the pointer keeps reporting over the editor, frames and the terminal, which would swallow it otherwise.
            element.setPointerCapture(pointerId);
        }

        show();
    };
    const onModifier = (key: KeyboardEvent) => {
        if (ghost !== null && !isCancelled && key.key === 'Alt') {
            last = { ...last, altKey: key.type === 'keydown' };
            show();
        }
    };
    const stop = () => {
        cancelFrame();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('keyup', onModifier);
        if (ghost !== null) {
            ghost.remove();
            document.body.style.userSelect = previousUserSelect;
            if (previousWebkitUserSelect) {
                document.body.style.setProperty(
                    '-webkit-user-select',
                    previousWebkitUserSelect,
                );
            } else {
                document.body.style.removeProperty('-webkit-user-select');
            }
        }

        if (element.hasPointerCapture(pointerId)) {
            element.releasePointerCapture(pointerId);
        }
    };
    const onUp = (up: PointerEvent) => {
        if (up.pointerId !== pointerId) {
            return;
        }

        const wasDragging = ghost !== null;

        stop();

        if (!wasDragging) {
            return;
        }

        // * The release after a drag is not a click: the chat is not also opened.
        const swallow = (click: MouseEvent) => {
            click.preventDefault();
            click.stopPropagation();
        };

        window.addEventListener('click', swallow, {
            capture: true,
            once: true,
        });
        window.setTimeout(
            () => window.removeEventListener('click', swallow, true),
            0,
        );
        if (isCancelled) return;
        last = { x: up.clientX, y: up.clientY, altKey: up.altKey };
        publish({ source, ...last, isDropped: true });
        publish(null);
    };
    const onCancel = () => {
        const wasDragging = ghost !== null;

        stop();

        if (wasDragging) {
            publish(null);
        }
    };
    const onKey = (key: KeyboardEvent) => {
        if (key.key === 'Escape' && ghost !== null) {
            isCancelled = true;
            ghost.style.display = 'none';
            publish(null);

            return;
        }

        onModifier(key);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onModifier);
}
