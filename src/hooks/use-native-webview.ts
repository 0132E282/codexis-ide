import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { toast } from 'sonner';
import { errorText, ide } from '@/lib/ide';
import { getSplitDrag, subscribeSplitDrag } from '@/lib/split-drag';

const MODAL_SELECTOR =
    '[aria-modal="true"], [role="alertdialog"], [data-slot$="-overlay"]';
const FLOATING_SELECTOR =
    '[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"], [role="listbox"], [data-sonner-toast]';
const SAMPLE_COLUMNS = [0.01, 0.25, 0.5, 0.75, 0.99];
const SAMPLE_ROWS = [0.01, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 0.99];
const RECHECK_MILLISECONDS = 500;

let commands: Promise<unknown> = Promise.resolve();

function send(command: () => Promise<unknown>) {
    commands = commands
        .then(command)
        .catch((caught) => toast.error(errorText(caught)));
}

function isDrawn(node: Element) {
    return node.getClientRects().length > 0;
}

function isCovered(element: HTMLElement, box: DOMRect) {
    if (
        document.body.style.pointerEvents === 'none' ||
        [...document.querySelectorAll(MODAL_SELECTOR)].some(isDrawn)
    ) {
        return true;
    }

    const isOverlapping = [
        ...document.querySelectorAll(FLOATING_SELECTOR),
    ].some((node) => {
        const other = node.getBoundingClientRect();

        return (
            !element.contains(node) &&
            other.width > 0 &&
            other.height > 0 &&
            other.left < box.right &&
            other.right > box.left &&
            other.top < box.bottom &&
            other.bottom > box.top
        );
    });

    return (
        isOverlapping ||
        SAMPLE_COLUMNS.some((column) =>
            SAMPLE_ROWS.some((row) => {
                const hit = document.elementFromPoint(
                    box.left + box.width * column,
                    box.top + box.height * row,
                );

                return hit !== null && !element.contains(hit);
            }),
        )
    );
}

export function useNativeWebview(
    placeholder: RefObject<HTMLElement | null>,
    url: string,
    isActive: boolean,
    attempt: number,
) {
    const [covered, setCovered] = useState(false);
    const latestUrl = useRef(url);

    useEffect(() => {
        latestUrl.current = url;
    }, [url]);

    useEffect(() => {
        const element = placeholder.current;

        if (!isActive || element === null) {
            send(ide.browserHide);

            return;
        }

        let frame: number | undefined;
        let sent = '';
        const update = () => {
            frame = undefined;

            const box = element.getBoundingClientRect();
            const isHidden = getSplitDrag() !== null || isCovered(element, box);
            const bounds =
                isHidden || box.width < 1 || box.height < 1
                    ? null
                    : {
                          x: box.left,
                          y: box.top,
                          width: box.width,
                          height: box.height,
                      };
            const next = JSON.stringify(bounds);

            setCovered(isHidden);

            if (next === sent) {
                return;
            }

            sent = next;
            send(
                bounds === null
                    ? ide.browserHide
                    : () => ide.browserShow(latestUrl.current, bounds),
            );
        };
        const schedule = () => {
            frame ??= requestAnimationFrame(update);
        };
        const mutations = new MutationObserver(schedule);
        const sizes = new ResizeObserver(schedule);
        const unsubscribe = subscribeSplitDrag(schedule);
        const timer = window.setInterval(schedule, RECHECK_MILLISECONDS);

        mutations.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['style', 'class', 'data-state', 'hidden'],
        });
        sizes.observe(element);
        sizes.observe(document.body);
        window.addEventListener('resize', schedule);
        document.addEventListener('transitionend', schedule, true);
        document.addEventListener('animationend', schedule, true);
        schedule();

        return () => {
            cancelAnimationFrame(frame ?? 0);
            window.clearInterval(timer);
            mutations.disconnect();
            sizes.disconnect();
            unsubscribe();
            window.removeEventListener('resize', schedule);
            document.removeEventListener('transitionend', schedule, true);
            document.removeEventListener('animationend', schedule, true);
            send(ide.browserHide);
        };
    }, [placeholder, isActive, attempt]);

    return isActive && covered;
}
