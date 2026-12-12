const WORKSPACE_FILES_CHANGED_EVENT = 'workspace-files-changed';

type WorkspaceFilesChangedDetail = { root: string };

export function emitWorkspaceFilesChanged(root: string): void {
    window.dispatchEvent(
        new CustomEvent<WorkspaceFilesChangedDetail>(
            WORKSPACE_FILES_CHANGED_EVENT,
            { detail: { root } },
        ),
    );
}

export function onWorkspaceFilesChanged(
    root: string,
    callback: () => void,
): () => void {
    const listener = (event: Event) => {
        const detail = (event as CustomEvent<WorkspaceFilesChangedDetail>)
            .detail;

        if (detail.root === root) {
            callback();
        }
    };

    window.addEventListener(WORKSPACE_FILES_CHANGED_EVENT, listener);

    return () =>
        window.removeEventListener(WORKSPACE_FILES_CHANGED_EVENT, listener);
}
