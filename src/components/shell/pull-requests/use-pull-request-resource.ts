import { useEffect, useState } from 'react';
import { ideSessionRail } from '@/lib/ide-session-rail';
import type { ResourceRequest } from '@/components/shell/pull-requests/types';

export function usePullRequestResource<Result>(
    root: string | null,
    number: number | null,
    load: (root: string, number: number) => Promise<Result>,
    refreshSequence = 0,
): ResourceRequest<Result> | null {
    const [request, setRequest] = useState<ResourceRequest<Result> | null>(
        null,
    );
    const key = root && number !== null ? `${root}:${number}` : null;

    useEffect(() => {
        let isCurrent = true;
        if (!root || number === null) return;

        const requestKey = `${root}:${number}`;
        void load(root, number)
            .then((result) => {
                if (isCurrent) {
                    setRequest({ key: requestKey, status: 'loaded', result });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setRequest({ key: requestKey, status: 'failed' });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [load, number, refreshSequence, root]);

    return key !== null && request?.key === key ? request : null;
}

export const loadPullRequestFiles = (root: string, number: number) =>
    ideSessionRail.githubPullRequestFiles(root, number);
export const loadPullRequestBody = (root: string, number: number) =>
    ideSessionRail.githubPullRequestBody(root, number);
export const loadPullRequestDiscussion = (root: string, number: number) =>
    ideSessionRail.githubPullRequestDiscussion(root, number);
