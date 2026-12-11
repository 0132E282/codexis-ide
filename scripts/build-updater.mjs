import { error, log } from 'node:console';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = join(projectRoot, 'src-tauri', 'tauri.conf.json');
const signingKeyPath = join(homedir(), '.tauri', 'codexis-ide-updater.key');
const requestedVersionText = process.argv[2];
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parseVersion(version) {
    const match = versionPattern.exec(version);
    return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
    for (let index = 0; index < left.length; index += 1) {
        if (left[index] !== right[index]) {
            return left[index] - right[index];
        }
    }

    return 0;
}

function readInstalledAppVersion() {
    const appPath = '/Applications/Codexis IDE.app';
    const appStats = lstatIfExists(appPath);

    if (!appStats) {
        return null;
    }

    try {
        return execFileSync(
            '/usr/libexec/PlistBuddy',
            [
                '-c',
                'Print :CFBundleShortVersionString',
                join(appPath, 'Contents', 'Info.plist'),
            ],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        ).trim();
    } catch {
        throw new Error(
            `Could not read the installed app version from ${appPath}.`,
        );
    }
}

function selectBuildVersion(
    configuredVersionText,
    installedVersionText,
    requestedVersionText,
) {
    const configuredVersion = parseVersion(configuredVersionText);
    const installedVersion =
        installedVersionText === null
            ? null
            : parseVersion(installedVersionText);

    if (!configuredVersion) {
        throw new Error(
            `Configured app version is invalid: ${configuredVersionText}.`,
        );
    }
    if (installedVersionText !== null && !installedVersion) {
        throw new Error(
            `Installed app version is invalid: ${installedVersionText}.`,
        );
    }

    const baselineVersion =
        installedVersion &&
        compareVersions(installedVersion, configuredVersion) > 0
            ? installedVersion
            : configuredVersion;
    const defaultVersion = `${baselineVersion[0]}.${baselineVersion[1]}.${baselineVersion[2] + 1}`;
    const versionText = requestedVersionText ?? defaultVersion;
    const requestedVersion = parseVersion(versionText);

    if (!requestedVersion) {
        throw new Error('Version must use the X.Y.Z format.');
    }
    if (
        compareVersions(requestedVersion, configuredVersion) <= 0 ||
        (installedVersion &&
            compareVersions(requestedVersion, installedVersion) <= 0)
    ) {
        const baselineLabels = [`configured ${configuredVersionText}`];
        if (installedVersionText !== null) {
            baselineLabels.push(`installed ${installedVersionText}`);
        }
        throw new Error(
            `Version ${versionText} must be higher than ${baselineLabels.join(' and ')}.`,
        );
    }

    return versionText;
}

function isPathWithin(parentPath, candidatePath) {
    const relativePath = relative(parentPath, candidatePath);
    return (
        relativePath !== '..' &&
        !relativePath.startsWith(`..${sep}`) &&
        !isAbsolute(relativePath)
    );
}

function lstatIfExists(path) {
    try {
        return lstatSync(path);
    } catch (caught) {
        if (caught?.code === 'ENOENT') {
            return undefined;
        }

        throw caught;
    }
}

function removePreviousUpdaterArtifacts() {
    const targetDirectory = resolve(projectRoot, 'src-tauri', 'target');
    const releaseDirectory = resolve(targetDirectory, 'release');
    const bundleDirectory = resolve(releaseDirectory, 'bundle');
    const macosDirectory = resolve(bundleDirectory, 'macos');

    if (
        !isPathWithin(targetDirectory, releaseDirectory) ||
        !isPathWithin(releaseDirectory, bundleDirectory) ||
        !isPathWithin(bundleDirectory, macosDirectory)
    ) {
        throw new Error(
            'Updater output directory is outside the build target.',
        );
    }

    for (const directory of [
        targetDirectory,
        releaseDirectory,
        bundleDirectory,
        macosDirectory,
    ]) {
        const stats = lstatIfExists(directory);

        if (!stats) {
            return;
        }
        if (stats.isSymbolicLink() || !stats.isDirectory()) {
            throw new Error(`Unsafe updater output directory: ${directory}.`);
        }
    }

    const outputs = [
        { name: 'Codexis IDE.app', isDirectory: true },
        { name: 'Codexis IDE.app.tar.gz', isDirectory: false },
        { name: 'Codexis IDE.app.tar.gz.sig', isDirectory: false },
    ];
    const staleOutputs = [];

    for (const output of outputs) {
        const outputPath = resolve(macosDirectory, output.name);
        if (!isPathWithin(macosDirectory, outputPath)) {
            throw new Error(`Unsafe updater output path: ${outputPath}.`);
        }

        const stats = lstatIfExists(outputPath);
        if (!stats) {
            continue;
        }
        if (
            stats.isSymbolicLink() ||
            (output.isDirectory ? !stats.isDirectory() : !stats.isFile())
        ) {
            throw new Error(`Unexpected updater output type: ${outputPath}.`);
        }

        staleOutputs.push(outputPath);
    }

    for (const outputPath of staleOutputs) {
        rmSync(outputPath, { recursive: true, force: true });
    }
}

if (process.platform !== 'darwin') {
    error('Local updater builds are supported only on macOS.');
    process.exitCode = 1;
} else {
    const tauriConfig = JSON.parse(readFileSync(configPath, 'utf8'));
    let versionText;

    try {
        versionText = selectBuildVersion(
            tauriConfig.version,
            readInstalledAppVersion(),
            requestedVersionText,
        );
    } catch (caught) {
        error(
            `Could not select updater version: ${caught instanceof Error ? caught.message : String(caught)}`,
        );
        process.exitCode = 1;
    }

    if (versionText !== undefined) {
        let signingKey;

        try {
            signingKey = readFileSync(signingKeyPath, 'utf8').trimEnd();
        } catch {
            error(`Updater signing key not found at ${signingKeyPath}.`);
            process.exitCode = 1;
        }

        if (signingKey !== undefined) {
            if (!signingKey) {
                error(`Updater signing key is empty: ${signingKeyPath}.`);
                process.exitCode = 1;
            } else {
                let canBuild = true;

                try {
                    removePreviousUpdaterArtifacts();
                } catch (caught) {
                    error(
                        `Could not clear previous updater artifacts: ${caught instanceof Error ? caught.message : String(caught)}`,
                    );
                    canBuild = false;
                    process.exitCode = 1;
                }

                if (canBuild) {
                    const result = spawnSync(
                        'pnpm',
                        [
                            'tauri',
                            'build',
                            '--config',
                            JSON.stringify({
                                version: versionText,
                                bundle: { targets: ['app'] },
                            }),
                        ],
                        {
                            cwd: projectRoot,
                            env: {
                                ...process.env,
                                TAURI_SIGNING_PRIVATE_KEY: signingKey,
                                TAURI_SIGNING_PRIVATE_KEY_PASSWORD:
                                    process.env
                                        .TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??
                                    '',
                            },
                            stdio: 'inherit',
                        },
                    );

                    if (result.error) {
                        error(
                            `Could not start the updater build: ${result.error.message}`,
                        );
                        process.exitCode = 1;
                    } else if (result.status !== 0) {
                        process.exitCode = result.status ?? 1;
                    } else {
                        log(
                            `Signed updater artifacts are in ${join(projectRoot, 'src-tauri', 'target', 'release', 'bundle', 'macos')}.`,
                        );
                    }
                }
            }
        }
    }
}
