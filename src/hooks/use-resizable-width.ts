import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, RefObject } from 'react';

const KEYBOARD_STEP = 16;

// * While a handle is dragged: no text can be selected (the panels hold diffs, chats and editors) and the cursor stays the resize one, even over other elements.
function lockPage(cursor: string) {
    window.getSelection()?.removeAllRanges();
    document.body.style.userSelect = 'none';
    document.body.style.setProperty('-webkit-user-select', 'none');
    document.body.style.cursor = cursor;
}

function unlockPage() {
    document.body.style.userSelect = '';
    document.body.style.removeProperty('-webkit-user-select');
    document.body.style.cursor = '';
}

// * A live drag writes the size straight onto the panel and the handle's value, without a render.
function showLiveSize(
    element: HTMLElement,
    handle: HTMLElement,
    axis: 'x' | 'y',
    size: number,
) {
    element.style[axis === 'x' ? 'width' : 'height'] = `${size}px`;
    handle.setAttribute('aria-valuenow', String(Math.round(size)));
}

function readWidth(key: string, fallback: number, min: number, max: number) {
    try {
        const stored = Number(localStorage.getItem(key));

        return Number.isFinite(stored) && stored > 0
            ? Math.min(max, Math.max(min, stored))
            : fallback;
    } catch {
        return fallback;
    }
}

/**
 * Width of a side panel that the user drags by its left edge (pointer events, one update per frame)
 * or resizes with the arrow keys. The width is a display preference kept in localStorage.
 * With `axis` 'y' the same hook sizes a panel by its top edge (its "width" is then the height; dragging up makes it taller).
 * `max` may be a function: it is read each time, so the width follows the room there is now (e.g. a window resized after the width was saved). The displayed width is clamped to it; the saved width is only changed by a drag, a key or `setTo`.
 * With `edge` 'trailing' the handle is on the right (or bottom) edge instead, so dragging right (or down) makes the panel larger.
 * With `liveElement` a drag writes the size straight onto that element (and the handle's `aria-valuenow`) each frame and sets the state once, on release: the component that owns the panel is not rendered again on every frame.
 */
export function useResizableWidth(
    storageKey: string,
    initial: number,
    min: number,
    max: number | (() => number),
    axis: 'x' | 'y' = 'x',
    edge: 'leading' | 'trailing' = 'leading',
    liveElement?: RefObject<HTMLElement | null>,
    resizeMinimum = min,
) {
    const direction = edge === 'leading' ? 1 : -1;
    const readMax = typeof max === 'function' ? max : () => max;
    const maxRef = useRef(readMax);
    const [width, setWidth] = useState(() =>
        readWidth(storageKey, initial, min, Infinity),
    );
    // * Bumped on a window resize so a changing `max` is read again.
    const [, setResizes] = useState(0);

    useEffect(() => {
        maxRef.current = readMax;
    });

    useEffect(() => {
        if (typeof max !== 'function') {
            return;
        }

        const onResize = () => setResizes((count) => count + 1);

        window.addEventListener('resize', onResize);

        return () => window.removeEventListener('resize', onResize);
    }, [max]);
    const drag = useRef<{
        start: number;
        startWidth: number;
        handle: HTMLElement;
    } | null>(null);
    const frame = useRef<number | undefined>(undefined);
    const limit = Math.max(min, readMax());
    const shownWidth = Math.min(width, limit);
    const latest = useRef(shownWidth);
    const [dragging, setDragging] = useState(false);

    useEffect(() => {
        latest.current = shownWidth;
    }, [shownWidth]);

    useEffect(
        () => () => {
            cancelAnimationFrame(frame.current ?? 0);
            unlockPage();
        },
        [],
    );

    const clamp = useCallback(
        (value: number) =>
            Math.min(Math.max(min, maxRef.current()), Math.max(min, value)),
        [min],
    );

    const save = useCallback(() => {
        try {
            localStorage.setItem(
                storageKey,
                String(Math.round(latest.current)),
            );
        } catch {
            // * Storage blocked: the width still applies for this visit.
        }
    }, [storageKey]);

    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        // * Only the primary button drags; a right-click must not start a drag that never ends.
        if (event.button !== 0) {
            return;
        }

        // * A pointerdown default starts a text selection: stop it, and drop one that already exists.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        drag.current = {
            start: axis === 'x' ? event.clientX : event.clientY,
            startWidth: latest.current,
            handle: event.currentTarget,
        };
        // * No text selection while dragging.
        lockPage(axis === 'x' ? 'col-resize' : 'row-resize');
    };

    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        const current = drag.current;

        if (current === null) {
            return;
        }

        // * With the handle on the leading (left or top) edge dragging left (or up) makes the panel larger; on the trailing edge it is the other way round.
        const wanted =
            current.startWidth +
            direction *
                (current.start -
                    (axis === 'x' ? event.clientX : event.clientY));

        const next = clamp(Math.max(resizeMinimum, wanted));

        const element = liveElement?.current;

        // * A live drag keeps the size it shows here, so a release before the next frame still keeps the last move.
        if (element !== null && element !== undefined) {
            latest.current = next;
        }

        cancelAnimationFrame(frame.current ?? 0);
        frame.current = requestAnimationFrame(() => {
            if (element === null || element === undefined) {
                setWidth(next);

                return;
            }

            showLiveSize(element, current.handle, axis, next);
        });
    };

    // * Runs on pointer up, pointer cancel and lost capture (e.g. a drag released outside the window), so the drag never stays stuck.
    const endDrag = (event: PointerEvent<HTMLElement>) => {
        const current = drag.current;

        if (current === null) {
            return;
        }

        drag.current = null;
        setDragging(false);
        unlockPage();

        // * A live drag only touched the element: a frame still pending is applied now, and the last size becomes the state.
        const element = liveElement?.current;

        if (element !== null && element !== undefined) {
            cancelAnimationFrame(frame.current ?? 0);
            frame.current = undefined;
            showLiveSize(element, current.handle, axis, latest.current);
            setWidth(latest.current);
        }

        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }

        // * Mouse use must not leave the handle focused (and highlighted); keyboard focus is untouched.
        event.currentTarget.blur();
        save();
    };

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const towardStart = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
        const towardEnd = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
        const grow = edge === 'leading' ? towardStart : towardEnd;
        const shrink = edge === 'leading' ? towardEnd : towardStart;
        const delta =
            event.key === grow
                ? KEYBOARD_STEP
                : event.key === shrink
                  ? -KEYBOARD_STEP
                  : 0;

        if (delta === 0) {
            return;
        }

        event.preventDefault();
        const next = clamp(Math.max(resizeMinimum, latest.current + delta));

        latest.current = next;
        setWidth(next);
        save();
    };

    // * Narrows the panel to `limit` when it is wider (not saved: it is a one-off, e.g. to make room for the chat).
    const shrinkTo = useCallback(
        (limit: number) => {
            const next = clamp(Math.min(latest.current, limit));

            latest.current = next;
            setWidth(next);
        },
        [clamp],
    );

    // * Sets the width to `value` (clamped) and keeps it, like the end of a drag does.
    const setTo = useCallback(
        (value: number) => {
            const next = clamp(value);

            latest.current = next;
            setWidth(next);
            save();
        },
        [clamp, save],
    );

    return {
        width: shownWidth,
        shrinkTo,
        setTo,
        handleProps: {
            role: 'separator' as const,
            'aria-orientation': (axis === 'x' ? 'vertical' : 'horizontal') as
                'vertical' | 'horizontal',
            'aria-valuenow': Math.round(shownWidth),
            'aria-valuemin': resizeMinimum,
            'aria-valuemax': limit,
            'data-dragging': dragging,
            tabIndex: 0,
            onPointerDown,
            // * The mouse press must not select text or take focus (the handle is blurred after a drag anyway); keyboard focus still works.
            onMouseDown: (event: MouseEvent<HTMLElement>) =>
                event.preventDefault(),
            onPointerMove,
            onPointerUp: endDrag,
            onPointerCancel: endDrag,
            onLostPointerCapture: endDrag,
            onKeyDown,
        },
    };
}
