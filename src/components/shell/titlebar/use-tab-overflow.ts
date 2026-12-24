import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

export function useTabOverflow(
    scroller: RefObject<HTMLDivElement | null>,
    tabKeys: string,
) {
    const [edges, setEdges] = useState({ start: false, end: false });
    const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);

    useLayoutEffect(() => {
        const element = scroller.current;

        if (element === null) {
            return;
        }

        const measure = () => {
            const bounds = element.getBoundingClientRect();
            const start = element.scrollLeft > 1;
            const end =
                element.scrollLeft + element.clientWidth <
                element.scrollWidth - 1;

            setEdges((current) =>
                current.start === start && current.end === end
                    ? current
                    : { start, end },
            );

            const hidden = [
                ...element.querySelectorAll<HTMLElement>('[data-tab-key]'),
            ]
                .filter((node) => {
                    const box = node.getBoundingClientRect();

                    return (
                        box.left < bounds.left - 1 ||
                        box.right > bounds.right + 1
                    );
                })
                .map((node) => node.dataset.tabKey ?? '');

            setHiddenKeys((current) =>
                current.join('\n') === hidden.join('\n') ? current : hidden,
            );
        };

        measure();
        element.addEventListener('scroll', measure, { passive: true });

        const observer = new ResizeObserver(measure);

        observer.observe(element);

        return () => {
            element.removeEventListener('scroll', measure);
            observer.disconnect();
        };
    }, [scroller, tabKeys]);

    return { edges, hiddenKeys };
}
