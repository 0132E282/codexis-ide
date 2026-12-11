import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import process from 'node:process';
import { execFile } from 'node:child_process';
import {
    EXTRA_BIN_DIRS,
    CODEX_FALLBACK_MODELS,
    CLAUDE_FALLBACK_MODELS,
} from './shared.js';
import { isRecord } from './chat-event-utils.js';
import { isValidSessionId, isModel } from './chat-event-utils.js';

export function turnArguments(provider, sessionId, mode, model) {
    if (provider === 'codex') {
        const args = ['exec'];
        if (model) {
            args.push('-m', model);
        }
        if (mode === 'auto') {
            args.push('--approve-for-me');
        } else if (mode === 'read-only') {
            args.push('--sandbox', 'read-only');
        } else {
            args.push('--dangerously-bypass-approvals-and-sandbox');
        }
        if (isValidSessionId(sessionId)) {
            args.push('resume', sessionId);
        }
        args.push('--json', '--skip-git-repo-check', '-');
        return args;
    }

    const args = [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--strict-mcp-config',
        ...(mode === 'skip-permissions'
            ? ['--dangerously-skip-permissions']
            : ['--permission-mode', mode === 'read-only' ? 'plan' : 'auto']),
        '--append-system-prompt',
        mode === 'read-only'
            ? 'Answer questions about the current workspace. Do not modify files; use read-only tools and provide plans or explanations.'
            : 'You are a coding assistant working in the selected workspace. Follow the person’s request and report what you changed.',
    ];
    if (isValidSessionId(sessionId)) {
        args.push('--resume', sessionId);
    }
    if (model) {
        args.push('--model', model);
    }
    return args;
}

export async function loadModels(provider) {
    const executable = findCli(provider);
    if (provider === 'codex') {
        const codexHome =
            process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
        try {
            const cache = JSON.parse(
                await fs.promises.readFile(
                    path.join(codexHome, 'models_cache.json'),
                    'utf8',
                ),
            );
            if (!Array.isArray(cache.models)) {
                return fallbackModels(provider);
            }
            const models = cache.models
                .filter(isCodingModel)
                .filter((model) => isModel(model.slug))
                .map((model) => ({
                    value: model.slug,
                    label:
                        typeof model.display_name === 'string'
                            ? model.display_name
                            : model.slug,
                    priority: Number.isFinite(model.priority)
                        ? model.priority
                        : Number.MAX_SAFE_INTEGER,
                }))
                .sort((first, second) => first.priority - second.priority)
                .map(({ value, label }) => ({ value, label }));
            return models.length > 0 ? models : fallbackModels(provider);
        } catch {
            return fallbackModels(provider);
        }
    }

    try {
        const output = await captureCli(executable, ['-p', '/model'], {
            cwd: os.tmpdir(),
        });
        const available = output.split('Available:')[1]?.split(/\r?\n/, 1)[0];
        const models = (available ?? '')
            .split(',')
            .map((alias) => alias.trim())
            .filter((alias) => isModel(alias) && !alias.startsWith('or '))
            .map((alias) => ({
                value: alias,
                label: claudeModelLabel(alias),
            }));
        return models.length > 0 ? models : fallbackModels(provider);
    } catch {
        return fallbackModels(provider);
    }
}

export function isCodingModel(model) {
    if (!isRecord(model)) {
        return false;
    }
    const listed =
        typeof model.visibility !== 'string' || model.visibility === 'list';
    const supported = model.supported_in_api !== false;
    const modalities = Array.isArray(model.input_modalities)
        ? model.input_modalities
        : ['text'];
    const hasText = modalities.includes('text');
    const hasShell =
        typeof model.shell_type !== 'string' || model.shell_type !== 'disabled';
    return listed && supported && hasText && hasShell;
}

export function fallbackModels(provider) {
    return provider === 'codex'
        ? CODEX_FALLBACK_MODELS
        : CLAUDE_FALLBACK_MODELS;
}

export function claudeModelLabel(alias) {
    const versions = {
        fable: '5.1',
        opus: '5.5',
        sonnet: '5.5',
        haiku: '5.5',
    };
    const [name, window] = alias.split('[');
    const title = name.charAt(0).toUpperCase() + name.slice(1);
    const label = versions[name] ? `${title} ${versions[name]}` : title;
    return window
        ? `${label} (${window.replace(/\]$/, '').toUpperCase()})`
        : label;
}

export function captureCli(executable, args, options) {
    return new Promise((resolve, reject) => {
        execFile(
            executable,
            args,
            {
                cwd: options.cwd,
                env: { ...process.env, PATH: searchPath() },
                shell: false,
                timeout: 15_000,
                maxBuffer: 1_000_000,
                encoding: 'utf8',
            },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                resolve(stdout);
            },
        );
    });
}

export async function ensureWorktree(folder, storageRoot) {
    const projectRoot = await fs.promises.realpath(folder.uri.fsPath);
    const topOutput = await runGit(projectRoot, [
        'rev-parse',
        '--show-toplevel',
    ]);
    const repositoryRoot = await fs.promises.realpath(topOutput);
    const relativePath = path.relative(repositoryRoot, projectRoot);
    if (
        relativePath === '..' ||
        relativePath.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativePath)
    ) {
        throw new Error('Workspace nằm ngoài thư mục Git gốc.');
    }

    const name = `c${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`;
    const branch = `codexis/${name}`;
    const base = path.join(
        storageRoot,
        'worktrees',
        crypto
            .createHash('sha256')
            .update(repositoryRoot)
            .digest('hex')
            .slice(0, 12),
    );
    const target = path.join(base, name);
    if (!fs.existsSync(path.join(target, '.git'))) {
        await fs.promises.mkdir(base, { recursive: true });
        try {
            await runGit(repositoryRoot, [
                'worktree',
                'add',
                '-b',
                branch,
                target,
            ]);
        } catch {
            await runGit(repositoryRoot, ['worktree', 'add', target, branch]);
        }
    }
    const folderPath = await fs.promises.realpath(target);
    const basePath = await fs.promises.realpath(base);
    const fromBase = path.relative(basePath, folderPath);
    if (
        fromBase.startsWith(`..${path.sep}`) ||
        fromBase === '..' ||
        path.isAbsolute(fromBase)
    ) {
        throw new Error(
            'Đường dẫn Worktree không nằm trong vùng lưu trữ của extension.',
        );
    }
    return { folderPath, relativePath };
}

export function runGit(cwd, args) {
    return new Promise((resolve, reject) => {
        execFile(
            'git',
            args,
            {
                cwd,
                env: { ...process.env, PATH: searchPath() },
                shell: false,
                timeout: 30_000,
                maxBuffer: 1_000_000,
                encoding: 'utf8',
            },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                resolve(stdout.trim());
            },
        );
    });
}

export function findCli(provider) {
    const executable = provider === 'codex' ? 'codex' : 'claude';
    const directories = searchPath().split(path.delimiter).filter(Boolean);
    for (const directory of directories) {
        const candidate = path.join(directory, executable);
        try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return candidate;
        } catch {
            // Continue to the next known command directory.
        }
    }
    throw new Error(
        `Không tìm thấy CLI ${executable}. Hãy cài CLI và đảm bảo VS Code có thể truy cập nó qua PATH.`,
    );
}

export function findCodexisIde() {
    const candidates = [];
    if (process.platform === 'darwin') {
        candidates.push(
            '/Applications/Codexis IDE.app/Contents/MacOS/codexis-ide',
            path.join(
                os.homedir(),
                'Applications',
                'Codexis IDE.app',
                'Contents',
                'MacOS',
                'codexis-ide',
            ),
        );
    } else if (process.platform === 'win32') {
        const installDirectories = [
            process.env.LOCALAPPDATA,
            process.env.ProgramFiles,
            process.env['ProgramFiles(x86)'],
        ].filter(Boolean);
        for (const directory of installDirectories) {
            candidates.push(
                path.join(directory, 'Codexis IDE', 'Codexis IDE.exe'),
                path.join(directory, 'Codexis IDE', 'codexis-ide.exe'),
            );
        }
    }

    const executableName =
        process.platform === 'win32' ? 'codexis-ide.exe' : 'codexis-ide';
    for (const directory of searchPath()
        .split(path.delimiter)
        .filter(Boolean)) {
        candidates.push(path.join(directory, executableName));
    }

    for (const candidate of candidates) {
        try {
            fs.accessSync(
                candidate,
                process.platform === 'win32'
                    ? fs.constants.F_OK
                    : fs.constants.X_OK,
            );
            if (fs.statSync(candidate).isFile()) {
                return candidate;
            }
        } catch {
            // Continue through the conventional install paths and PATH.
        }
    }
    return undefined;
}

export function signalChild(run, signal) {
    if (process.platform !== 'win32' && typeof run.child.pid === 'number') {
        try {
            process.kill(-run.child.pid, signal);
            return;
        } catch {
            // Fall back to the direct child if its process group is unavailable.
        }
    }
    run.child.kill(signal);
}

export function searchPath() {
    const home = os.homedir();
    const directories = [
        ...(process.env.PATH ?? '').split(path.delimiter),
        ...EXTRA_BIN_DIRS,
        path.join(home, '.local', 'bin'),
    ].filter(Boolean);
    return [...new Set(directories)].join(path.delimiter);
}
