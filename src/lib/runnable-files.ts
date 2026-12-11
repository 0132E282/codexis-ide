import type { ChangedFile } from '@/lib/ide';
import {
    type ProjectFileReader,
    type ProjectFiles,
    type RunnableCommand,
    NODE_LOCKFILES,
    parseJson,
    RULES,
    textOf,
} from './runnable-rules';

/** How the project runs its Node tools: the `packageManager` of `package.json`, else its lockfile, else `npx`. */
export async function findNodeRunner(
    files: ProjectFiles,
    readFile: ProjectFileReader,
): Promise<string> {
    const manager = parseJson(textOf(files, 'package.json')).packageManager;

    if (typeof manager === 'string') {
        const name = manager.split('@')[0];
        const lockfile = NODE_LOCKFILES.find(([path]) => path.startsWith(name));

        if (lockfile !== undefined) {
            return lockfile[1];
        }

        if (name === 'npm') {
            return 'npx';
        }
    }

    for (const [path, runner] of NODE_LOCKFILES) {
        if ((await readFile(path)) !== undefined) {
            return runner;
        }
    }

    return 'npx';
}

/**
 * The commands the changed files ask for, once each (several migrations share one migrate command, each seeder has its own).
 * The tool is told by the project's own files (`artisan`, `package.json`, `go.mod`...), read through `readFile` only when a changed path could belong to a tool.
 * Deleted files ask for nothing; `stripPrefix` takes off the part of a path before the project folder (a worktree copy).
 */
export async function findRunnableCommands(
    changedFiles: ChangedFile[],
    stripPrefix: RegExp,
    readFile: ProjectFileReader,
): Promise<RunnableCommand[]> {
    const paths = changedFiles
        .filter((file) => file.status !== 'D')
        .map((file) => file.path.replace(stripPrefix, ''));
    const candidateRules = RULES.filter((rule) =>
        paths.some((path) => rule.path.test(path)),
    );

    if (candidateRules.length === 0) {
        return [];
    }

    const markers = [
        ...new Set(candidateRules.flatMap((rule) => rule.markers)),
    ];
    const files: ProjectFiles = new Map(
        await Promise.all(
            markers.map(async (path) => [path, await readFile(path)] as const),
        ),
    );
    const usedRules = candidateRules.filter((rule) => rule.isUsed(files));
    const nodeRunner = usedRules.some((rule) => rule.isNodeTool)
        ? await findNodeRunner(files, readFile)
        : 'npx';
    const commands = new Map<string, RunnableCommand>();

    for (const path of paths) {
        for (const rule of usedRules) {
            const match = rule.path.exec(path);

            if (match === null) {
                continue;
            }

            const runnable = rule.command(match, { files, nodeRunner });

            if (runnable !== null && !commands.has(runnable.command)) {
                commands.set(runnable.command, runnable);
            }

            break;
        }
    }

    return [...commands.values()];
}

export type { ProjectFileReader, RunnableCommand } from './runnable-rules';
