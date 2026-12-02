import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { t } from '@/lib/i18n';

const HEADER_HEIGHT = 49;
const POPUP_GAP = 8;
const DRAG_IGNORED = 'button, a, input, [role=menuitem]';

export function RailPopup({
    children,
    onClose,
}: {
    children: ReactNode;
    onClose: () => void;
}) {
    const popup = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState<number | null>(null);

    const [edgeGap, setEdgeGap] = useState(0);

    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const drag = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        origin: { x: number; y: number };
        rect: DOMRect;
    } | null>(null);

    const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        const target = event.target;

        if (
            !(target instanceof Element) ||
            (event.pointerType === 'mouse' && event.button !== 0) ||
            target.closest('[data-rail-drag]') === null ||
            target.closest(DRAG_IGNORED) !== null
        ) {
            return;
        }

        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origin: offset,
            rect: event.currentTarget.getBoundingClientRect(),
        };
        setIsDragging(true);
    };

    const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        const current = drag.current;

        if (current === null || current.pointerId !== event.pointerId) {
            return;
        }

        const { rect } = current;
        const moveX = Math.min(
            Math.max(event.clientX - current.startX, -rect.left),
            window.innerWidth - rect.right,
        );
        const moveY = Math.min(
            Math.max(event.clientY - current.startY, -rect.top),
            window.innerHeight - rect.bottom,
        );
        setOffset({ x: current.origin.x + moveX, y: current.origin.y + moveY });
    };

    const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (drag.current?.pointerId !== event.pointerId) {
            return;
        }

        drag.current = null;
        setIsDragging(false);
    };

    useLayoutEffect(() => {
        const measure = () => {
            const anchor = popup.current?.offsetParent;
            const anchorRect = anchor?.getBoundingClientRect();
            const top = anchorRect?.top ?? 0;
            const sectionElement = anchor?.closest('section');
            const section = sectionElement?.getBoundingClientRect();
            const area = section?.top ?? 0;
            const headerHeight =
                sectionElement?.querySelector(':scope > header') === null
                    ? 0
                    : HEADER_HEIGHT;
            setEdgeGap(
                Math.max(0, (section?.right ?? 0) - (anchorRect?.right ?? 0)),
            );
            setHeight(
                Math.max(
                    160,
                    Math.min(
                        top - area - headerHeight - POPUP_GAP,
                        top - POPUP_GAP,
                    ),
                ),
            );
        };

        measure();
        window.addEventListener('resize', measure);

        const section = popup.current?.offsetParent?.closest('section');
        const observer = new ResizeObserver(measure);

        if (section instanceof Element) {
            observer.observe(section);
        }

        return () => {
            window.removeEventListener('resize', measure);
            observer.disconnect();
        };
    }, []);

    useEffect(() => {
        const keepInside = () => {
            const rect = popup.current?.getBoundingClientRect();

            if (rect === undefined) {
                return;
            }

            const shiftX =
                Math.max(0, -rect.left) -
                Math.max(0, rect.right - window.innerWidth);
            const shiftY =
                Math.max(0, -rect.top) -
                Math.max(0, rect.bottom - window.innerHeight);

            if (shiftX !== 0 || shiftY !== 0) {
                setOffset((previous) => ({
                    x: previous.x + shiftX,
                    y: previous.y + shiftY,
                }));
            }
        };

        window.addEventListener('resize', keepInside);

        return () => window.removeEventListener('resize', keepInside);
    }, []);

    useEffect(() => {
        const closeOutside = (event: PointerEvent) => {
            const target = event.target;

            if (
                !(target instanceof Element) ||
                popup.current?.contains(target) ||
                target.closest(
                    '[data-rail-toggle], [data-radix-popper-content-wrapper], [role="dialog"], [role="menu"]',
                ) !== null
            ) {
                return;
            }

            onClose();
        };

        document.addEventListener('pointerdown', closeOutside);

        return () => document.removeEventListener('pointerdown', closeOutside);
    }, [onClose]);

    useEffect(() => {
        const previous = document.activeElement;
        popup.current?.focus();

        return () => {
            if (previous instanceof HTMLElement && previous.isConnected) {
                previous.focus();
            }
        };
    }, []);

    return (
        <div
            ref={popup}
            role="dialog"
            aria-label={t('session_rail.title')}
            tabIndex={-1}
            style={{
                height: height ?? undefined,
                right: -edgeGap,
                transform: `translate(${offset.x}px, ${offset.y}px)`,
            }}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={(event) => {
                // * Pointer capture makes the popup the event target, so hit-test the point instead.
                const target = document.elementFromPoint(
                    event.clientX,
                    event.clientY,
                );

                if (
                    target !== null &&
                    target.closest('[data-rail-drag]') !== null &&
                    target.closest(DRAG_IGNORED) === null
                ) {
                    setOffset({ x: 0, y: 0 });
                }
            }}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    onClose();
                }
            }}
            className={`absolute bottom-full z-40 mb-2 flex w-[min(22.5rem,calc(100vw-2rem))] origin-bottom-right animate-in flex-col overflow-hidden duration-150 ease-out fade-in-0 zoom-in-95 motion-reduce:animate-none rounded-l-xl border border-r-0 bg-background shadow-xl outline-none [&_[data-rail-drag]]:touch-none ${isDragging ? 'cursor-grabbing select-none [&_[data-rail-drag]]:cursor-grabbing' : '[&_[data-rail-drag]]:cursor-grab'}`}
        >
            {children}
        </div>
    );
}
