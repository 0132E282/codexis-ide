import { expect, test, type Page } from '@playwright/test';

type Provider = 'claude' | 'codex' | 'antigravity';
type Attempt = {
    cli: Provider;
    profile: number;
    runId: string;
    prompt: string;
};

declare global {
    interface Window {
        quotaAttempts: Attempt[];
        completeQuotaAttempt: (failure: string | null) => void;
    }
}

const PROMPT = 'Review this example';
const LIMIT = 'You have reached your usage limit';

async function openChat(page: Page, defaultCli: Provider) {
    await page.addInitScript((initialCli: Provider) => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        const root = '/fixture/quota';
        const profiles = [
            { cli: 'claude', id: 0, active: true },
            { cli: 'claude', id: 7, active: false },
            { cli: 'codex', id: 0, active: false },
            { cli: 'codex', id: 8, active: true },
            { cli: 'antigravity', id: 0, active: true },
        ].map((profile) => ({ ...profile, name: 'Profile ' + profile.id }));
        const listeners = new Map<number, string>();
        const callbacks = new Map<number, (message: unknown) => void>();
        const auth = (provider: string) => ({
            provider,
            installed: true,
            loggedIn: true,
            account: null,
            details: [],
        });
        let callbackId = 0;
        window.quotaAttempts = [];
        window.completeQuotaAttempt = (failure) => {
            const runId = window.quotaAttempts.at(-1)?.runId;
            const results = failure
                ? [{ kind: 'error', text: failure }]
                : [{ kind: 'text', text: 'Completed successfully' }];
            results.push({ kind: 'done', text: '' });
            for (const payload of results) {
                for (const [id, event] of listeners) {
                    if (event === 'agent-event') {
                        callbacks.get(id)?.({
                            event,
                            id,
                            payload: { ...payload, runId },
                        });
                    }
                }
            }
        };
        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: (callback: (message: unknown) => void) => {
                callbacks.set(++callbackId, callback);
                return callbackId;
            },
            unregisterCallback: (id: number) => callbacks.delete(id),
            convertFileSrc: (path: string) => path,
            invoke: async (
                command: string,
                args: Record<string, unknown> = {},
            ) => {
                switch (command) {
                    case 'plugin:event|listen':
                        listeners.set(Number(args.handler), String(args.event));
                        return args.handler;
                    case 'plugin:event|unlisten':
                        return listeners.delete(Number(args.eventId));
                    case 'auth_status':
                        return ['claude', 'codex', 'antigravity'].map(auth);
                    case 'auth_status_profile':
                        return auth(String(args.provider));
                    case 'settings_get':
                        return {
                            language: 'vi',
                            appearance: 'dark',
                            defaultCli: initialCli,
                        };
                    case 'profiles_list':
                        return profiles;
                    case 'profile_select':
                        for (const profile of profiles.filter(
                            (profile) => profile.cli === args.cli,
                        )) {
                            profile.active = profile.id === args.id;
                        }
                        return profiles;
                    case 'usage_stats_profile':
                        return {
                            cli: args.cli,
                            limitReached: false,
                            limitAt: null,
                        };
                    case 'usage_record':
                        return (
                            args.error === 'You have reached your usage limit'
                        );
                    case 'agent_send':
                        window.quotaAttempts.push({
                            cli: args.cli as Provider,
                            profile: Number(
                                args.profile ??
                                    profiles.find(
                                        (profile) =>
                                            profile.cli === args.cli &&
                                            profile.active,
                                    )?.id,
                            ),
                            runId: String(args.runId),
                            prompt: String(args.prompt),
                        });
                        return null;
                    case 'workspace_info':
                        return { name: 'Quota', root };
                    case 'projects_list':
                        return {
                            projects: [
                                {
                                    id: 'quota',
                                    name: 'Quota',
                                    folders: [root],
                                    env: [],
                                },
                            ],
                            selected: 'quota',
                        };
                    case 'chat_list':
                        return [
                            {
                                id: 1,
                                title: 'Quota test',
                                updatedAt: 1,
                                turns: 0,
                            },
                        ];
                    case 'chat_load':
                        return {
                            workspace: root,
                            conversation: 1,
                            turns: [],
                            sessions: {},
                        };
                    case 'workspace_tree':
                        return { paths: [], truncated: false };
                    case 'background_list':
                        return { tasks: [] };
                    case 'local_changes':
                        return { git: true, files: [] };
                    case 'local_branches':
                        return {
                            git: true,
                            current: 'main',
                            branches: ['main'],
                            worktrees: [],
                        };
                    case 'chat_grid_get':
                    case 'agent_models':
                        return [];
                    default:
                        return null;
                }
            },
        };
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    }, defaultCli);
    await page.goto('/');
    await page.getByRole('button', { name: 'Quota test', exact: true }).click();
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill(PROMPT);
    await composer.press('Enter');
}

const allProfiles = [
    'claude:0',
    'claude:7',
    'codex:8',
    'codex:0',
    'antigravity:0',
];

function attempts(page: Page) {
    return page.evaluate(() =>
        window.quotaAttempts.map(({ cli, profile }) => cli + ':' + profile),
    );
}

for (const initialCli of ['claude', 'codex'] as const) {
    test(`quota failover starting from ${initialCli} uses each eligible profile once`, async ({
        page,
    }) => {
        await openChat(page, initialCli);
        const expected =
            initialCli === 'claude' ? allProfiles : allProfiles.slice(2);
        for (let index = 0; index < expected.length; index++) {
            await expect
                .poll(() => attempts(page))
                .toEqual(expected.slice(0, index + 1));
            const prompt = await page.evaluate(
                () => window.quotaAttempts.at(-1)?.prompt,
            );
            expect(prompt).toContain(PROMPT);
            await page.evaluate(
                (failure) => window.completeQuotaAttempt(failure),
                index === expected.length - 1 ? null : LIMIT,
            );
        }
        await expect(
            page.getByText('Completed successfully', { exact: true }),
        ).toBeVisible();
        expect(await attempts(page)).toEqual(expected);
    });
}

test('ordinary CLI errors leave the current account selected for the next prompt', async ({
    page,
}) => {
    await openChat(page, 'codex');
    await expect.poll(() => attempts(page)).toEqual(['codex:8']);
    await page.evaluate(() =>
        window.completeQuotaAttempt('Workspace is read-only'),
    );
    await expect(
        page.getByText('Workspace is read-only', { exact: false }).first(),
    ).toBeVisible();
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Next prompt');
    await composer.press('Enter');
    await expect.poll(() => attempts(page)).toEqual(['codex:8', 'codex:8']);
    expect(await page.evaluate(() => window.quotaAttempts.at(-1)?.prompt)).toBe(
        'Next prompt',
    );
});
