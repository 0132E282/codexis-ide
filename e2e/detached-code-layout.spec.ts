import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// * The titlebar strip: chat, terminal and file tabs of the open project, the "+" menu, the right pane, and tabs dragged into the split. The backend is stubbed; its events (terminal output, the agent's file edits) are sent through the stub's own listener table.

declare global {
    interface Window {
        __emit: (event: string, payload: unknown) => void;
        __calls: { command: string; args: Record<string, unknown> }[];
    }
}

/** `hasBeta`: a second project, Beta, with one chat (21), for a split across projects. */
async function openApp(page: Page, width = 1600, hasBeta = false) {
    await page.addInitScript((withBeta: boolean) => {
        localStorage.setItem('codexis.onboarding.completed', 'true');
        localStorage.setItem('codexis.language', 'vi');

        const alpha = '/fixture/alpha';
        const beta = '/fixture/beta';
        const betaConversations = [{ id: 21, title: 'Beta latest' }];
        const conversations = [1, 2, 3].map((id) => ({
            id,
            title: `Chat ${id}`,
        }));
        const callbacks = new Map<number, (message: unknown) => void>();
        const listeners = new Map<string, number[]>();
        let callbackId = 0;

        window.__calls = [];
        window.__emit = (event, payload) =>
            (listeners.get(event) ?? []).forEach((handler) =>
                callbacks.get(handler)?.({ event, id: handler, payload }),
            );
        window.__TAURI_INTERNALS__ = {
            metadata: {
                currentWindow: { label: 'main' },
                currentWebview: { label: 'main' },
            },
            transformCallback: (callback: (message: unknown) => void) => {
                callbackId += 1;
                callbacks.set(callbackId, callback);

                return callbackId;
            },
            unregisterCallback: () => undefined,
            convertFileSrc: (path: string) => path,
            invoke: async (
                command: string,
                args: Record<string, unknown> = {},
            ) => {
                window.__calls.push({ command, args });

                switch (command) {
                    case 'auth_status':
                        return [
                            {
                                provider: 'claude',
                                installed: true,
                                loggedIn: true,
                                account: null,
                                details: [],
                            },
                        ];
                    case 'settings_get':
                        return {
                            language: 'vi',
                            appearance: 'dark',
                            terminalFontSize: 12,
                        };
                    case 'workspace_info':
                        return { name: 'alpha', root: alpha };
                    case 'projects_list':
                        return {
                            projects: [
                                {
                                    id: 'alpha',
                                    name: 'Alpha',
                                    folders: [alpha],
                                    env: [],
                                },
                                ...(withBeta
                                    ? [
                                          {
                                              id: 'beta',
                                              name: 'Beta',
                                              folders: [beta],
                                              env: [],
                                          },
                                      ]
                                    : []),
                            ],
                            selected: 'alpha',
                        };
                    case 'projects_select':
                        return { name: 'alpha', root: alpha };
                    case 'project_code_window_open':
                        return Array.isArray(args.roots) &&
                            args.roots.length > 1
                            ? args.roots.join('\n')
                            : (args.root ?? alpha);
                    case 'terminal_window_root':
                        return localStorage.getItem('test.code.multiroot') ===
                            'yes'
                            ? `${alpha}\n${beta}`
                            : alpha;
                    case 'chat_list':
                        return (
                            args.root === beta
                                ? betaConversations
                                : conversations
                        ).map((conversation) => ({
                            ...conversation,
                            updatedAt: 1_700_000_000,
                            turns: 1,
                        }));
                    case 'chat_load':
                        return {
                            workspace: args.root ?? alpha,
                            conversation: args.conversation ?? 1,
                            turns: [],
                            sessions: {},
                        };
                    case 'chat_new':
                        return 77;
                    case 'chat_grid_get':
                        return (
                            JSON.parse(
                                localStorage.getItem('codexis.test-grid') ??
                                    '[]',
                            ) as {
                                root: string;
                                conversation: number;
                                tile: unknown;
                            }[]
                        ).map((pick) => ({
                            workspace: pick.root,
                            conversation: pick.conversation,
                            title:
                                betaConversations.find(
                                    (chat) => chat.id === pick.conversation,
                                )?.title ?? `Chat ${pick.conversation}`,
                            tile: pick.tile,
                        }));
                    case 'chat_grid_save':
                        localStorage.setItem(
                            'codexis.test-grid',
                            JSON.stringify(args.picks),
                        );

                        return null;
                    case 'window_is_fullscreen':
                        return false;
                    case 'workspace_tree':
                        return {
                            paths: [
                                'README.md',
                                'src/app.ts',
                                'src/lib/util.ts',
                            ],
                            truncated: false,
                        };
                    case 'local_changes':
                        return {
                            git: true,
                            files: [
                                {
                                    path: 'src/app.ts',
                                    status: 'M',
                                    added: 33,
                                    removed: 2,
                                },
                            ],
                        };
                    case 'local_branches':
                        return {
                            git: true,
                            current: 'main',
                            branches: ['main'],
                            worktrees: [],
                        };
                    case 'workspace_list_directory':
                        return String(args.path) === 'src'
                            ? ['src/app.ts', 'src/lib/']
                            : ['src/lib/util.ts'];
                    case 'background_list':
                        return { tasks: [] };
                    case 'workspace_read':
                        return { content: 'export {};\n', hash: 'x' };
                    case 'agent_models':
                    case 'git_log':
                    case 'git_outgoing':
                    case 'plan_records_list':
                        return [];
                    case 'plan_docs_list':
                        return {
                            root: alpha,
                            plans: [],
                            skipped: 0,
                            truncated: false,
                        };
                        return [];
                    case 'plugin:event|listen': {
                        const event = String(args.event);

                        listeners.set(event, [
                            ...(listeners.get(event) ?? []),
                            Number(args.handler),
                        ]);

                        return Number(args.handler);
                    }
                    default:
                        return null;
                }
            },
        };
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
            unregisterListener: () => undefined,
        };
    }, hasBeta);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
}

const commandCalls = (page: Page, command: string) =>
    page.evaluate(
        (name) =>
            window.__calls
                .filter((call) => call.command === name)
                .map((call) => call.args),
        command,
    );

test('single project code window keeps the editor usable at desktop and narrow widths without a terminal', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await page.setViewportSize({ width: 1230, height: 900 });
    await page.goto('/?view=code');
    const projects = page.getByRole('tablist', { name: 'Dự án' });
    await expect(projects.getByRole('tab', { name: 'alpha' })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    const tree = page.getByRole('complementary', { name: /Cây thư mục/ });
    const editor = page.getByRole('region', { name: 'Nội dung tệp' });
    await expect(tree).toBeVisible();
    await expect(editor.getByText('Tệp đang mở sẽ hiện ở đây')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Bảng dưới' })).toHaveCount(
        0,
    );
    const treeBox = await tree.boundingBox();
    const editorBox = await editor.boundingBox();
    expect(treeBox!.width).toBeGreaterThanOrEqual(250);
    expect(treeBox!.width).toBeLessThanOrEqual(260);
    expect(editorBox!.width).toBeGreaterThan(700);
    expect(editorBox!.height).toBeGreaterThan(800);
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(0);
    await page.screenshot({
        path: '.agents/storage/detached-code-ui/after.png',
    });
    await tree.getByText('README.md').first().click();
    await expect(editor.getByRole('tab', { name: /README\.md/ })).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/detached-code-ui/after-open.png',
    });
    await expect(
        page.getByRole('button', { name: 'Terminal', exact: true }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 700, height: 800 });
    await expect(tree).toBeVisible();
    await expect(editor).toBeVisible();
    const narrowTree = await tree.boundingBox();
    const narrowEditor = await editor.boundingBox();
    expect(narrowTree!.width).toBeLessThanOrEqual(260);
    expect(narrowEditor!.width).toBeGreaterThan(300);
    await page.screenshot({
        path: '.agents/storage/detached-code-ui/after-narrow.png',
    });
    const fileViews = page.getByRole('tablist', { name: 'Chế độ xem tệp' });
    await fileViews.getByRole('tab', { name: /^Thay đổi/ }).click();
    await expect(
        page
            .getByRole('navigation', { name: 'Thay đổi', exact: true })
            .getByText('src/app.ts'),
    ).toBeVisible();
    await expect(editor.getByRole('tab', { name: /README\.md/ })).toBeVisible();
    await fileViews.getByRole('tab', { name: 'Cây tệp' }).click();
    await page.setViewportSize({ width: 560, height: 700 });
    await expect(tree).toBeVisible();
    await expect(editor).toBeVisible();
    const smallestEditor = await editor.boundingBox();
    expect(smallestEditor!.width).toBeGreaterThan(250);
    await page.screenshot({
        path: '.agents/storage/detached-code-ui/after-minimum.png',
    });
});

test('project tabs switch by keyboard without starting terminal sessions', async ({
    page,
}) => {
    await openApp(page, 1230, true);
    await page.evaluate(() =>
        localStorage.setItem('test.code.multiroot', 'yes'),
    );
    await page.goto('/?view=code');
    const tabs = page.getByRole('tablist', { name: 'Dự án' });
    const alpha = tabs.getByRole('tab', { name: 'alpha' });
    const beta = tabs.getByRole('tab', { name: 'beta' });
    await expect(alpha).toHaveAttribute('aria-selected', 'true');
    await expect(beta).toHaveAttribute('aria-selected', 'false');
    await alpha.focus();
    await page.keyboard.press('ArrowRight');
    await expect(beta).toBeFocused();
    await expect(beta).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(alpha).toBeFocused();
    await expect(alpha).toHaveAttribute('aria-selected', 'true');
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(0);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});
