type ModelReleaser = (path: string) => boolean;

let releaseModels: ModelReleaser | null = null;

export function registerModelReleaser(releaser: ModelReleaser) {
    releaseModels = releaser;
}

export function releaseClosedModels(closed: Set<string>, openTabs: string[]) {
    for (const path of closed) {
        if (openTabs.includes(path) || (releaseModels?.(path) ?? true)) {
            closed.delete(path);
        }
    }
}
