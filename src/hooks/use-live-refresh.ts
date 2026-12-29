import { useEffect, useRef, useState } from 'react';
import { ide, onWorkspaceChanged } from '@/lib/ide';

const WATCHED_POLL_MILLISECONDS = 30_000;

/** * Runs `refresh` when the folder `root` changes on disk, when the window comes back, and on a timer: a slow one while the folder is watched, `unwatchedPollMilliseconds` when it cannot be. Runs never overlap. */
export function useLiveRefresh({
    root,
    refresh,
    unwatchedPollMilliseconds,
}: {
    root: string | null;
    refresh: () => Promise<unknown>;
    unwatchedPollMilliseconds: number;
}) {
    const refreshRef = useRef(refresh);
    const [watchedRoot, setWatchedRoot] = useState<string | null>(null);

    useEffect(() => {
        refreshRef.current = refresh;
    });

    useEffect(() => {
        if (root === null) {
            return;
        }

        let isStopped = false;
        let isRunning = false;
        let isPending = false;

        const run = () => {
            if (isStopped || document.hidden) {
                return;
            }

            if (isRunning) {
                isPending = true;

                return;
            }

            isRunning = true;
            void refreshRef
                .current()
                .catch((error) => console.warn('live refresh failed', error))
                .finally(() => {
                    isRunning = false;

                    if (isPending) {
                        isPending = false;
                        run();
                    }
                });
        };

        const isWatching = watchedRoot === root;
        const timer = window.setInterval(
            run,
            isWatching ? WATCHED_POLL_MILLISECONDS : unwatchedPollMilliseconds,
        );

        document.addEventListener('visibilitychange', run);
        window.addEventListener('focus', run);

        const listening = isWatching
            ? onWorkspaceChanged((changedRoot) => {
                  if (changedRoot === root) {
                      run();
                  }
              })
            : null;

        // * A change made before the listener was ready is picked up here.
        void listening?.then(run).catch(() => setWatchedRoot(null));

        return () => {
            isStopped = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', run);
            window.removeEventListener('focus', run);
            void listening?.then((stop) => stop()).catch(() => undefined);
        };
    }, [root, watchedRoot, unwatchedPollMilliseconds]);

    useEffect(() => {
        if (root === null) {
            return;
        }

        let isStopped = false;
        const watching = Promise.resolve().then(() => ide.watchWorkspace(root));

        watching
            .then(() => {
                if (!isStopped) {
                    setWatchedRoot(root);
                }
            })
            .catch((error) =>
                console.warn('folder watching unavailable, polling', error),
            );

        return () => {
            isStopped = true;
            setWatchedRoot(null);
            void watching
                .then(() => ide.unwatchWorkspace(root))
                .catch(() => undefined);
        };
    }, [root]);
}
