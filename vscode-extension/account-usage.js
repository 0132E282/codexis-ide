import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { spawn } from 'node:child_process';
import { findCli, captureCli, searchPath } from './chat-cli.js';
import { isRecord } from './chat-event-utils.js';

export async function readAccountUsage(provider) {
    try {
        const executable = findCli(provider);
        if (provider === 'claude') {
            const [statusOutput, usageOutput] = await Promise.all([
                captureCli(executable, ['auth', 'status'], {
                    cwd: os.tmpdir(),
                }),
                captureCli(executable, ['-p', '/usage'], {
                    cwd: os.tmpdir(),
                }),
            ]);
            const status = JSON.parse(statusOutput);
            return {
                email:
                    status.loggedIn === true && typeof status.email === 'string'
                        ? status.email
                        : '',
                limits: parseClaudeLimits(usageOutput),
            };
        }

        const isLoggedIn = await captureCli(executable, ['login', 'status'], {
            cwd: os.tmpdir(),
        }).then(
            () => true,
            () => false,
        );
        if (!isLoggedIn) return { email: '', limits: [] };
        const [email, limits] = await Promise.all([
            readCodexEmail(),
            readCodexLimits(executable),
        ]);
        return { email, limits };
    } catch {
        return { email: '', limits: [] };
    }
}

export function parseClaudeLimits(output) {
    return output.split(/\r?\n/).flatMap((line) => {
        const separator = line.indexOf(': ');
        if (separator < 0) return [];
        const label = line.slice(0, separator).trim();
        if (!label.startsWith('Current ')) return [];
        const rest = line.slice(separator + 2);
        const match = rest.match(/^(\d{1,3})% used(?:.*?resets\s+(.+))?$/);
        if (!match) return [];
        const percent = Number(match[1]);
        if (percent < 0 || percent > 100) return [];
        return [
            {
                label,
                percent,
                resets: match[2]?.trim() ?? '',
            },
        ];
    });
}

export async function readCodexEmail() {
    const codexHome = process.env.CODEX_HOME
        ? path.resolve(process.env.CODEX_HOME)
        : path.join(os.homedir(), '.codex');
    try {
        const authText = await fs.promises.readFile(
            path.join(codexHome, 'auth.json'),
            'utf8',
        );
        const auth = JSON.parse(authText);
        const token = auth?.tokens?.id_token;
        if (typeof token !== 'string') return '';
        const payload = token.split('.')[1];
        if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return '';
        const decoded = Buffer.from(payload, 'base64url').toString('utf8');
        const claims = JSON.parse(decoded);
        return typeof claims.email === 'string' ? claims.email : '';
    } catch {
        return '';
    }
}

export async function readCodexLimits(executable) {
    const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
        cwd: os.tmpdir(),
        env: { ...process.env, PATH: searchPath() },
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    let stdoutBuffer = '';
    let nextId = 0;
    const responses = new Map();
    const waiters = new Map();
    let processFailed = false;
    child.on('error', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.on('close', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.stdin.on('error', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? '';
        for (const line of lines) {
            try {
                const message = JSON.parse(line);
                if (typeof message.id === 'number') {
                    const waiter = waiters.get(message.id);
                    if (waiter) {
                        waiters.delete(message.id);
                        waiter.resolve(
                            message.error ? undefined : message.result,
                        );
                    } else {
                        responses.set(
                            message.id,
                            message.error ? undefined : message.result,
                        );
                    }
                }
            } catch {
                // Ignore non-JSON server notifications; only structured responses are used.
            }
        }
    });

    const readResponse = (id) => {
        if (responses.has(id)) return Promise.resolve(responses.get(id));
        if (processFailed) return Promise.resolve(undefined);
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                waiters.delete(id);
                resolve(undefined);
            }, 10_000);
            waiters.set(id, {
                resolve: (result) => {
                    clearTimeout(timer);
                    resolve(result);
                },
            });
        });
    };

    try {
        const initializeId = ++nextId;
        child.stdin.write(
            `${JSON.stringify({
                id: initializeId,
                method: 'initialize',
                params: {
                    clientInfo: { name: 'codexis-vscode', version: '0.1.0' },
                },
            })}\n`,
        );
        if (!(await readResponse(initializeId))) return [];
        const usageId = ++nextId;
        child.stdin.write(`${JSON.stringify({ method: 'initialized' })}\n`);
        child.stdin.write(
            `${JSON.stringify({
                id: usageId,
                method: 'account/rateLimits/read',
                params: {},
            })}\n`,
        );
        const result = await readResponse(usageId);
        return parseCodexLimits(result);
    } catch {
        return [];
    } finally {
        child.kill();
    }
}

export function parseCodexLimits(result) {
    const rateLimits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
    if (!isRecord(rateLimits)) return [];
    return ['primary', 'secondary'].flatMap((key) => {
        const window = rateLimits[key];
        if (!isRecord(window) || typeof window.usedPercent !== 'number') {
            return [];
        }
        const percent = Math.round(window.usedPercent);
        if (!Number.isFinite(percent)) return [];
        const duration = window.windowDurationMins;
        const label =
            typeof duration !== 'number'
                ? key === 'primary'
                    ? 'Primary limit'
                    : 'Secondary limit'
                : duration <= 300
                  ? 'Session (5hr)'
                  : duration >= 1440
                    ? 'Weekly (7 day)'
                    : `${duration}-minute limit`;
        return [
            {
                label,
                percent: Math.max(0, Math.min(100, percent)),
                resets:
                    typeof window.resetsAt === 'number'
                        ? new Date(window.resetsAt * 1000).toLocaleString()
                        : '',
            },
        ];
    });
}
