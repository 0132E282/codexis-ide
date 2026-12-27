import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// * The titlebar strip: chat, terminal and file tabs of the open project, the "+" menu, the right pane, and tabs dragged into the split. The backend is stubbed; its events (terminal output, the agent's file edits) are sent through the stub's own listener table.
const EVIDENCE = '.agents/storage/titlebar-tabs';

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
                    case 'profiles_list':
                        return [
                            {
                                id: 0,
                                cli: 'claude',
                                name: 'Current',
                                active: true,
                            },
                            {
                                id: 1,
                                cli: 'claude',
                                name: 'Full',
                                active: false,
                            },
                            {
                                id: 2,
                                cli: 'claude',
                                name: 'Available',
                                active: false,
                            },
                            {
                                id: 3,
                                cli: 'claude',
                                name: 'Unknown',
                                active: false,
                            },
                        ];
                    case 'auth_status_profile':
                        return {
                            provider: 'claude',
                            installed: true,
                            loggedIn: true,
                            account: null,
                            details: [],
                        };
                    case 'claude_usage_profile':
                        return args.profile === 3
                            ? null
                            : [
                                  {
                                      label: 'week',
                                      percent: args.profile === 1 ? 100 : 30,
                                      resets: null,
                                  },
                              ];
                    case 'profile_select':
                        return [];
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
                    case 'workspace_read':
                        return { content: 'export {};\n', hash: 'x' };
                    case 'agent_models':
                    case 'git_outgoing':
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

const strip = (page: Page) =>
    page.getByRole('tablist', { name: 'Thẻ đang mở' });
const stripTab = (page: Page, name: string | RegExp) =>
    strip(page).getByRole('tab', { name, exact: true });
const tabNames = (page: Page) =>
    strip(page)
        .getByRole('tab')
        .evaluateAll((tabs) =>
            tabs.map((tab) => tab.getAttribute('aria-label')),
        );
const sidebarChat = (page: Page, title: string) =>
    page
        .locator('aside[aria-label="Thanh bên"]')
        .getByRole('button', { name: title, exact: true });
const commandCalls = (page: Page, command: string) =>
    page.evaluate(
        (name) =>
            window.__calls
                .filter((call) => call.command === name)
                .map((call) => call.args),
        command,
    );

async function openChat(page: Page, title: string) {
    await sidebarChat(page, title).click();
    await expect(sidebarChat(page, title)).toHaveAttribute(
        'aria-current',
        'true',
    );
}

async function openPlusMenu(page: Page) {
    await page.getByTestId('titlebar-new-tab').click();
    await expect(page.getByRole('menu')).toBeVisible();
}

async function newTerminal(page: Page) {
    await openPlusMenu(page);
    await page.getByRole('menuitem', { name: /^Terminal/ }).click();
}

/** Presses `source`, moves over a point of `target` (shares of its size) and lets go. */
async function dragTo(
    page: Page,
    source: Locator,
    target: Locator,
    x: number,
    y: number,
    alt = false,
) {
    const from = await source.boundingBox();
    const bounds = await target.boundingBox();

    if (from === null || bounds === null) {
        throw new Error('drag source or drop target is not on screen');
    }

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();

    if (alt) {
        await page.keyboard.down('Alt');
    }

    await page.mouse.move(
        bounds.x + bounds.width * x,
        bounds.y + bounds.height * y,
        { steps: 10 },
    );
    await page.mouse.up();

    if (alt) {
        await page.keyboard.up('Alt');
    }
}

const shot = (page: Page, project: string, name: string) =>
    page.screenshot({ path: `${EVIDENCE}/${project}-${name}.png` });

test('the open chat is a tab, and "+" makes chats and terminals with its menu of panels', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    // * The chat opened from the sidebar is the active tab: "<project> – <AI>", with its title and model in the tooltip.
    const chatTab = stripTab(page, 'Alpha – Claude');

    await expect(chatTab).toHaveAttribute('aria-selected', 'true');
    await expect(chatTab).toHaveAttribute('title', /Chat 1/);
    await shot(page, testInfo.project.name, 'chat-tab');

    // * The menu: Terminal and Chat with their keys (as the platform writes them), then only panels the app has.
    await openPlusMenu(page);

    const menu = page.getByRole('menu');

    await expect(
        menu.getByRole('menuitem', { name: /^Terminal/ }),
    ).toContainText(/⌘T|Ctrl\+T/);
    await expect(menu.getByRole('menuitem', { name: /^Chat/ })).toContainText(
        /⌘⇧J|Ctrl\+Shift\+J/,
    );
    await expect(menu).toContainText('Mở ở khung phải');

    for (const name of [
        'Thay đổi',
        'Tệp',
        'Kế hoạch',
        'Việc chạy nền',
        'Lịch sử',
        'Pull Requests',
        'Dữ liệu',
        'Hỏi nhanh',
        'Kết nối điện thoại',
    ]) {
        await expect(
            menu.getByRole('menuitem', { name: new RegExp(`^${name}`) }),
        ).toBeVisible();
    }

    for (const missing of ['Browser', 'Pages', 'Show Scripts Bar']) {
        await expect(menu.getByText(missing)).toHaveCount(0);
    }

    await shot(page, testInfo.project.name, 'plus-menu');

    // * "Chat" opens a new chat; its tab replaces nothing and takes the fallback title.
    await menu.getByRole('menuitem', { name: /^Chat/ }).click();
    await expect(stripTab(page, /^Alpha – Claude/)).toHaveCount(2);

    // * The old header buttons are gone: no Terminal or Files toggle, no panels menu.
    const header = page.getByTestId('titlebar-workspace-slot');

    await expect(header.getByRole('button', { name: 'Terminal' })).toHaveCount(
        0,
    );
    await expect(header.getByRole('button', { name: 'Các ngăn' })).toHaveCount(
        0,
    );
});

test('a terminal tab keeps its shell across tab switches, reorders and closes', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await newTerminal(page);

    const terminalTab = stripTab(page, 'Terminal 1');

    await expect(terminalTab).toHaveAttribute('aria-selected', 'true');
    await expect(terminalTab).toHaveAttribute('title', /\/fixture\/alpha/);
    await expect(page.getByTestId('terminal-tab-view')).toBeVisible();
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(1);

    const [{ id }] = await commandCalls(page, 'terminal_open');
    const output = page.getByTestId('terminal-tab-view').locator('.xterm-rows');

    await page.evaluate(
        (session) =>
            window.__emit('terminal-data', {
                id: session,
                data: 'hello-from-pty\r\n',
            }),
        id,
    );
    await expect(output).toContainText('hello-from-pty');

    // * Away to the chat and back: the same xterm, the same shell (never opened again, never closed).
    await stripTab(page, 'Alpha – Claude').click();
    await expect(page.getByTestId('terminal-tab-view')).toHaveCount(0);
    await page.evaluate(
        (session) =>
            window.__emit('terminal-data', {
                id: session,
                data: 'while-hidden\r\n',
            }),
        id,
    );
    await terminalTab.click();
    await expect(output).toContainText('hello-from-pty');
    await expect(output).toContainText('while-hidden');
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(1);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
    await shot(page, testInfo.project.name, 'terminal-tab');

    // * Cmd/Ctrl+T makes another terminal tab.
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    expect(await tabNames(page)).toEqual([
        'Alpha – Claude',
        'Terminal 1',
        'Terminal 2',
    ]);

    // * Dragged along the strip, a tab moves before another one.
    await dragTo(
        page,
        stripTab(page, 'Terminal 2'),
        stripTab(page, 'Alpha – Claude'),
        0.1,
        0.5,
    );
    await expect
        .poll(() => tabNames(page))
        .toEqual(['Terminal 2', 'Alpha – Claude', 'Terminal 1']);

    // * Arrow keys move along the tabs; Enter opens the focused one.
    await stripTab(page, 'Terminal 2').focus();
    await page.keyboard.press('ArrowRight');
    await expect(stripTab(page, 'Alpha – Claude')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(stripTab(page, 'Alpha – Claude')).toHaveAttribute(
        'aria-selected',
        'true',
    );

    // * Closing a terminal tab asks first, then ends its shell.
    await terminalTab.getByRole('button', { name: 'Đóng Terminal 1' }).click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(terminalTab).toHaveCount(0);
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_close')).length)
        .toBe(1);
});

test('subagent activity stays visible beside the conversation', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Kiểm tra dự án');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate((run) => {
        window.__emit('agent-event', {
            runId: run,
            kind: 'subagent',
            text: JSON.stringify({
                id: 'agent-1',
                label: 'coder: kiểm tra dự án',
            }),
        });
        window.__emit('agent-event', {
            runId: run,
            kind: 'tool',
            text: JSON.stringify({
                id: 'tool-1',
                parent: 'agent-1',
                name: 'Read',
                description: 'Đọc README',
                input: 'README.md',
            }),
        });
    }, runId);
    const panel = page.getByRole('complementary', {
        name: 'Sub-agent',
        exact: true,
    });
    await expect(panel).toContainText('coder: kiểm tra dự án');
    await expect(panel).toContainText('Đọc README');
    await panel.getByRole('button', { name: /coder: kiểm tra dự án/ }).click();
    await expect(panel).toContainText('Đọc README');
    await panel
        .getByRole('button', { name: 'Quay lại danh sách sub-agent' })
        .click();
    await panel.getByRole('button', { name: 'Thu gọn bảng sub-agent' }).click();
    await expect(panel).toBeHidden();
    await page.getByRole('button', { name: 'Hiện bảng sub-agent' }).click();
    await expect(panel).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/subagent-activity/desktop-after.png',
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeVisible();
    const panelBounds = await panel.boundingBox();
    if (panelBounds === null) throw new Error('Subagent panel has no bounds');
    expect(panelBounds.x).toBeGreaterThanOrEqual(0);
    expect(panelBounds.x + panelBounds.width).toBeLessThanOrEqual(390);
    await page.screenshot({
        path: '.agents/storage/subagent-activity/mobile-after.png',
    });
    await page.evaluate(
        (run) =>
            window.__emit('agent-event', {
                runId: run,
                kind: 'subagentdone',
                text: 'agent-1',
            }),
        runId,
    );
    await expect(panel).toContainText('Xong');
});

test('reveals streamed text progressively', async ({ page }) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Test streaming');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    const response = `${'Streamed response '.repeat(100)}FINALMARKER`;
    await page.evaluate(
        ({ run, text }) => {
            window.__emit('agent-event', { runId: run, kind: 'delta', text });
        },
        { run: runId, text: response },
    );
    await expect(
        page.getByText('Streamed response', { exact: false }).first(),
    ).toBeVisible();
    await expect(page.getByText('FINALMARKER', { exact: false })).toHaveCount(
        0,
    );
    await expect(
        page.getByText('FINALMARKER', { exact: false }).first(),
    ).toBeVisible();
});

test('a file the agent changes gets an auto tab, and a file tab drags into the right half', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    // * A turn starts, and the agent edits a file: its tab shows, italic (a preview), with the dot.
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');

    await composer.fill('sửa app.ts');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);

    const [{ runId }] = await commandCalls(page, 'agent_send');

    await page.evaluate(
        (run) =>
            window.__emit('agent-event', {
                runId: run,
                kind: 'tool',
                text: JSON.stringify({
                    id: 'edit-1',
                    name: 'Edit',
                    description: '',
                    input: '/fixture/alpha/src/app.ts',
                    before: 'a',
                    after: 'b',
                }),
            }),
        runId,
    );

    const fileTab = stripTab(page, 'app.ts');

    await expect(fileTab).toBeVisible();
    await expect(fileTab.getByTestId('titlebar-tab-modified')).toBeVisible();
    await expect(fileTab.locator('span.italic')).toHaveText('app.ts');
    // * Git sees it modified: the name is coloured and marked M; the titlebar counts the lines added.
    await expect(fileTab.getByTestId('titlebar-tab-git')).toHaveText('M');
    await expect(page.getByTestId('titlebar-git-changes')).toHaveText('+33');
    await shot(page, testInfo.project.name, 'auto-file-tab');

    // * Clicking it opens the file in the editor; the path shows under the strip.
    await fileTab.click();
    await expect(fileTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('file-breadcrumb')).toContainText('src');
    await expect(page.getByTestId('file-breadcrumb')).toContainText('app.ts');
    await expect(fileTab.getByTestId('titlebar-tab-modified')).toHaveCount(0);
    await shot(page, testInfo.project.name, 'file-tab-breadcrumb');

    // * Back to the chat, then the file tab dropped on the right edge: chat | file.
    await stripTab(page, 'Alpha – Claude').click();
    await dragTo(
        page,
        fileTab,
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

    const filePane = page.getByTestId('chat-split-pane').filter({
        has: page.getByTestId('file-tab-view'),
    });

    await expect(filePane).toHaveAttribute('data-tile', '3,0,3,2');
    await expect(filePane.getByTestId('file-tab-view')).toHaveAttribute(
        'data-path',
        'src/app.ts',
    );
    await shot(page, testInfo.project.name, 'file-tab-split');
});

test('tabs picked with Cmd/Ctrl-click drag in together, up to the free panes', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    for (let count = 1; count <= 4; count += 1) {
        await page.keyboard.press('ControlOrMeta+t');
        await expect(stripTab(page, `Terminal ${count}`)).toBeVisible();
    }

    await stripTab(page, 'Alpha – Claude').click();
    await stripTab(page, 'Terminal 1').click({ modifiers: ['ControlOrMeta'] });
    await stripTab(page, 'Terminal 2').click({ modifiers: ['ControlOrMeta'] });
    await expect(strip(page)).toHaveAttribute('aria-multiselectable', 'true');
    // * Picking does not open them.
    await expect(stripTab(page, 'Alpha – Claude')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(3);
    await expect(
        page.getByTestId('chat-split-pane').getByTestId('terminal-tab-view'),
    ).toHaveCount(2);
    await shot(page, testInfo.project.name, 'multi-select-split');

    // * Two more added to the even split of three (Option/Alt): one fits, the other is refused with a toast.
    await stripTab(page, 'Terminal 3').click({ modifiers: ['ControlOrMeta'] });
    await stripTab(page, 'Terminal 4').click({ modifiers: ['ControlOrMeta'] });
    await dragTo(
        page,
        stripTab(page, 'Terminal 3'),
        page.getByTestId('chat-split-pane').first(),
        0.5,
        0.5,
        true,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(4);
    await expect(page.getByText('Chỉ mở được 1 thẻ')).toBeVisible();
});

test('terminal tabs group on their own: one dropped on another, then onto the group, keeping their shells', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await page.keyboard.press('ControlOrMeta+t');
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect
        .poll(async () => (await commandCalls(page, 'terminal_open')).length)
        .toBe(2);

    // * Terminal 1 let go on the middle of Terminal 2: a group of the two terminals, no chat in it.
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Terminal 2'),
        0.5,
        0.5,
    );

    const groupTab = page.getByTestId('titlebar-group-tab');
    const panes = page.getByTestId('chat-split-pane');

    await expect(panes).toHaveCount(2);
    await expect(panes.getByTestId('terminal-tab-view')).toHaveCount(2);
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await expect(groupTab).toHaveAttribute('aria-selected', 'true');
    await expect(groupTab).toContainText('Terminal 2');
    await expect(groupTab).toContainText('Terminal 1');
    await expect(stripTab(page, 'Terminal 1')).toHaveCount(0);
    await expect(stripTab(page, 'Terminal 2')).toHaveCount(0);
    await expect(stripTab(page, 'Alpha – Claude')).toBeVisible();
    await shot(page, testInfo.project.name, 'terminal-group');

    // * A third terminal dropped on the group joins it.
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 3')).toBeVisible();
    await dragTo(page, stripTab(page, 'Terminal 3'), groupTab, 0.5, 0.5);
    await expect(panes).toHaveCount(3);
    await expect(groupTab).toHaveAttribute('data-count', '3');

    // * The chat tab dropped on the group joins the terminals.
    await dragTo(page, stripTab(page, 'Alpha – Claude'), groupTab, 0.5, 0.5);
    await expect(panes).toHaveCount(4);
    await expect(groupTab).toHaveAttribute('data-count', '4');

    // * Grouped and ungrouped, every terminal keeps its shell: none opened again, none closed.
    await groupTab.getByTestId('titlebar-group-members').click();
    await page.getByRole('button', { name: 'Bỏ Terminal 1 khỏi nhóm' }).click();
    await expect(groupTab).toHaveAttribute('data-count', '3');
    await page.keyboard.press('Escape');
    await stripTab(page, 'Terminal 1').click();
    await expect(
        page
            .getByTestId('single-chat-drop-area')
            .getByTestId('terminal-tab-view'),
    ).toBeVisible();
    await groupTab.getByRole('button', { name: 'Bỏ chia màn hình' }).click();
    await expect(groupTab).toHaveCount(0);
    expect(await commandCalls(page, 'terminal_open')).toHaveLength(3);
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('a terminal tab let go on a chat tab groups them, on a shown terminal names its pane, and tabs over the limit are refused', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();

    // * The middle of a chat tab: chat and terminal form a group.
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Alpha – Claude'),
        0.5,
        0.5,
    );

    const groupTab = page.getByTestId('titlebar-group-tab');
    const panes = page.getByTestId('chat-split-pane');

    await expect(panes).toHaveCount(2);
    await expect(panes.getByTestId('terminal-tab-view')).toHaveCount(1);
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await shot(page, testInfo.project.name, 'terminal-chat-group');
    await groupTab.getByRole('button', { name: 'Bỏ chia màn hình' }).click();
    await expect(groupTab).toHaveCount(0);

    // * A terminal shown alone, split from its right edge: its pane is named as its tab, not by its key.
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 2')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(panes).toHaveCount(2);
    await expect(page.getByTestId('chat-split')).toContainText('Terminal 2');
    await expect(page.getByTestId('chat-split')).not.toContainText('terminal:');
    await groupTab.getByRole('button', { name: 'Bỏ chia màn hình' }).click();
    await expect(groupTab).toHaveCount(0);

    // * Four tabs picked together let go on a fifth: four panes at most, the rest refused as a drop into the split is.
    for (let count = 3; count <= 5; count += 1) {
        await page.keyboard.press('ControlOrMeta+t');
        await expect(stripTab(page, `Terminal ${count}`)).toBeVisible();
    }

    for (const name of [
        'Terminal 1',
        'Terminal 2',
        'Terminal 3',
        'Terminal 4',
    ]) {
        await stripTab(page, name).click({ modifiers: ['ControlOrMeta'] });
    }

    await dragTo(
        page,
        stripTab(page, 'Terminal 1'),
        stripTab(page, 'Terminal 5'),
        0.5,
        0.5,
    );
    await expect(panes).toHaveCount(4);
    await expect(groupTab).toHaveAttribute('data-count', '4');
    await expect(page.getByText('Chỉ mở được 3 thẻ')).toBeVisible();
    expect(await commandCalls(page, 'terminal_close')).toHaveLength(0);
});

test('an overflowing strip scrolls, fades and lists the hidden tabs', async ({
    page,
}, testInfo) => {
    await openApp(page, 1000);
    await openChat(page, 'Chat 1');

    for (let count = 0; count < 9; count += 1) {
        await page.keyboard.press('ControlOrMeta+t');
    }

    await expect(stripTab(page, 'Terminal 9')).toHaveAttribute(
        'aria-selected',
        'true',
    );

    const hidden = page.getByTestId('titlebar-hidden-tabs');

    await expect(hidden).toBeVisible();
    await expect
        .poll(() =>
            strip(page).evaluate(
                (element) => element.scrollWidth > element.clientWidth,
            ),
        )
        .toBe(true);
    await expect(strip(page).locator('..')).toHaveClass(/mask-image/);
    await shot(page, testInfo.project.name, 'overflow');
    await hidden.click();
    await page.getByRole('menuitem', { name: 'Alpha – Claude' }).click();
    await expect(stripTab(page, 'Alpha – Claude')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await expect(stripTab(page, 'Alpha – Claude')).toBeInViewport();
    // * The empty titlebar room is still the window's drag region.
    await expect(
        page
            .getByTestId('app-titlebar')
            .locator('> span[data-tauri-drag-region]')
            .first(),
    ).toBeAttached();
});

test('the right pane hosts panels as tabs with its own "+"', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await openPlusMenu(page);
    await page.getByTestId('titlebar-panel-plans').click();

    const pane = page.getByTestId('right-pane');

    await expect(pane).toBeVisible();
    await expect(pane.getByRole('tab', { name: /Kế hoạch/ })).toHaveAttribute(
        'aria-selected',
        'true',
    );

    await pane.getByRole('button', { name: 'Thêm ngăn' }).click();
    await page.getByRole('menuitem', { name: 'Việc chạy nền' }).click();
    await expect(
        pane.getByRole('tab', { name: /Việc chạy nền/ }),
    ).toHaveAttribute('aria-selected', 'true');
    await shot(page, testInfo.project.name, 'right-pane');

    await pane.getByRole('button', { name: 'Đóng Việc chạy nền' }).click();
    await expect(pane.getByRole('tab', { name: /Kế hoạch/ })).toHaveAttribute(
        'aria-selected',
        'true',
    );
    await pane.getByRole('button', { name: 'Đóng Kế hoạch' }).click();
    await expect(pane).toHaveCount(0);
});

test('a recent session of the start screen drags into the split zones and still opens on click', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await page.getByRole('button', { name: 'Trang chủ' }).click();

    const home = page.getByTestId('home-drop-area');
    const recent = page
        .getByTestId('home-recent-session')
        .filter({ hasText: 'Chat 2' });

    await expect(home).toBeVisible();
    await dragTo(page, recent, home, 0.95, 0.5);
    // * Nothing was on the start screen: the session opens on its own.
    await expect(sidebarChat(page, 'Chat 2')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(
        strip(page).getByRole('tab', { selected: true }),
    ).toHaveAttribute('title', /Chat 2/);
    await shot(page, testInfo.project.name, 'recent-session-drop');

    await page.getByRole('button', { name: 'Trang chủ' }).click();
    await page
        .getByTestId('home-recent-session')
        .filter({ hasText: 'Chat 3' })
        .click();
    await expect(sidebarChat(page, 'Chat 3')).toHaveAttribute(
        'aria-current',
        'true',
    );
});

/** Conversation (or pane id) → tile of every pane of the split, shown or not. */
const layoutOf = (page: Page) =>
    page
        .getByTestId('chat-split-pane')
        .evaluateAll((panes) =>
            Object.fromEntries(
                panes.map((pane) => [
                    pane.getAttribute('data-conversation'),
                    pane.getAttribute('data-tile'),
                ]),
            ),
        );

test('a split is one group of the strip that stays, comes back as it was, takes tabs and dissolves', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    // * Two chats of one project split: their tabs sit together in one group, not as separate tabs.
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

    // * One compact tab: layout, icons, "Alpha ×2", one ×; the members are not tabs of their own.
    const groupTab = page.getByTestId('titlebar-group-tab');

    await expect(groupTab).toHaveAttribute('data-count', '2');
    await expect(groupTab).toHaveAttribute('aria-selected', 'true');
    await expect(groupTab).toContainText('Alpha ×2');
    await expect(groupTab).toHaveAttribute('title', /Nửa trái/);
    await expect(groupTab).toHaveAttribute('title', /Nửa phải/);
    await expect(groupTab.getByRole('button', { name: /Đóng/ })).toHaveCount(0);
    expect(
        await strip(page)
            .getByRole('tab')
            .evaluateAll((tabs) =>
                tabs.map((tab) => tab.getAttribute('title')),
            ),
    ).not.toContainEqual(expect.stringMatching(/Cuộc trò chuyện: Chat [12]/));
    expect(
        (await groupTab.boundingBox())?.width ?? Infinity,
    ).toBeLessThanOrEqual(220);
    await shot(page, testInfo.project.name, 'group-shown');

    const layout = await layoutOf(page);

    // * Away to another chat: the group stays in the strip, not selected.
    await openChat(page, 'Chat 3');
    await expect(page.getByTestId('chat-split')).toBeHidden();
    await expect(groupTab).toHaveAttribute('aria-selected', 'false');
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await shot(page, testInfo.project.name, 'group-kept');

    // * Back by the group: the same tiles.
    await groupTab.click();
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect.poll(() => layoutOf(page)).toEqual(layout);
    await expect(groupTab).toHaveAttribute('aria-selected', 'true');

    // * A terminal tab dropped on the group joins the split.
    await page.keyboard.press('ControlOrMeta+t');
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();
    await dragTo(page, stripTab(page, 'Terminal 1'), groupTab, 0.5, 0.5);
    await expect(page.getByTestId('chat-split')).toBeVisible();
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(3);
    await expect(groupTab).toHaveAttribute('data-count', '3');
    await expect(stripTab(page, 'Terminal 1')).toHaveCount(0);

    // * The members are listed from the group's chevron; Enter on the shown group opens the same list.
    await groupTab.getByTestId('titlebar-group-members').click();
    await expect(page.getByTestId('titlebar-group-member')).toHaveCount(3);
    await shot(page, testInfo.project.name, 'group-members');
    // * × of a member takes it out of the group: it is a tab of its own again.
    await page.getByRole('button', { name: 'Bỏ Terminal 1 khỏi nhóm' }).click();
    await expect(groupTab).toHaveAttribute('data-count', '2');
    await expect(stripTab(page, 'Terminal 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await groupTab.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('titlebar-group-member')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await shot(page, testInfo.project.name, 'group-compact');

    // * The group's × ends the split; the chats stay in the sidebar and come back as plain tabs.
    await groupTab.getByRole('button', { name: 'Bỏ chia màn hình' }).click();
    await expect(groupTab).toHaveCount(0);
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(0);
    await expect(sidebarChat(page, 'Chat 2')).toBeVisible();
    await expect(
        strip(page).locator('[role="tab"][title*="Chat 2"]'),
    ).toHaveCount(1);
});

test('the code side is closed until asked for, in the single chat and in the split, and the choice is kept', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChat(page, 'Chat 1');

    const tree = page.getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    const openFiles = async () => {
        await openPlusMenu(page);
        await page.getByTestId('titlebar-panel-files').click();
    };

    // * A chat opens on its own, full width: no tree.
    await expect(tree).toBeHidden();
    await openFiles();
    await expect(tree).toBeVisible();

    // * Another chat and back: the files stay as the person left them.
    await openChat(page, 'Chat 2');
    await expect(tree).toBeVisible();
    await openChat(page, 'Chat 1');
    await expect(tree).toBeVisible();
    await openFiles();
    await expect(tree).toBeHidden();

    // * A split opens with no tree either; "Tệp" shows it, and the group keeps that.
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

    const splitTree = page
        .getByTestId('chat-grid')
        .getByRole('toolbar', { name: 'Công cụ cây thư mục' });

    await expect(splitTree).toBeHidden();
    // * Every pane header names its project first.
    await expect(
        page.getByTestId('chat-split-pane-title').first(),
    ).toContainText('Alpha');
    await shot(page, testInfo.project.name, 'split-no-tree');
    await openFiles();
    await expect(splitTree).toBeVisible();
    await openChat(page, 'Chat 3');
    await page.getByTestId('titlebar-group-tab').click();
    await expect(splitTree).toBeVisible();
});

/** Picks one item of the "+" menu's "Mở ở khung phải" section. */
async function pickPanel(page: Page, id: string) {
    await openPlusMenu(page);
    await page.getByTestId(`titlebar-panel-${id}`).click();
    await expect(page.getByRole('menu')).toBeHidden();
}

test('the group shows the file tree of the selected chat only', async ({
    page,
}) => {
    await openApp(page, 1600, true);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        page
            .locator('aside[aria-label="Thanh bên"]')
            .getByRole('button', { name: /^Beta/ }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);
    await pickPanel(page, 'files');
    const trees = page
        .getByTestId('chat-grid')
        .getByRole('toolbar', { name: 'Công cụ cây thư mục' });
    await expect(trees).toHaveCount(1);
    await page.getByTestId('chat-split-pane').first().click();
    await expect(trees).toHaveCount(1);
    await expect(
        page.locator('[data-project-root="/fixture/alpha"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-project-root="/fixture/beta"]'),
    ).toBeHidden();
    await page.getByTestId('chat-split-pane').last().click();
    await expect(trees).toHaveCount(1);
    await expect(
        page.locator('[data-project-root="/fixture/beta"]'),
    ).toBeVisible();
    await expect(
        page.locator('[data-project-root="/fixture/alpha"]'),
    ).toBeHidden();
    await page.screenshot({
        path: '.agents/storage/selected-chat-tree/after.png',
    });
});

const RIGHT_PANE_CHOICES: [string, RegExp][] = [
    ['plans', /Kế hoạch/],
    ['background', /Việc chạy nền/],
    ['history', /Lịch sử/],
    ['pull_requests', /Pull Requests/],
    ['data', /Dữ liệu/],
];

for (const mode of ['single', 'grid', 'grid of two projects'] as const) {
    test(`every "Mở ở khung phải" item opens its panel (${mode})`, async ({
        page,
    }) => {
        await openApp(page, 1600, mode === 'grid of two projects');
        await openChat(page, 'Chat 1');

        if (mode !== 'single') {
            await dragTo(
                page,
                mode === 'grid'
                    ? sidebarChat(page, 'Chat 2')
                    : page
                          .locator('aside[aria-label="Thanh bên"]')
                          .getByRole('button', { name: /^Beta/ }),
                page.getByTestId('single-chat-drop-area'),
                0.92,
                0.5,
            );
            await expect(page.getByTestId('chat-split-pane')).toHaveCount(2);

            if (mode === 'grid of two projects') {
                await expect(
                    page.getByTestId('chat-split-pane-title').last(),
                ).toContainText('Beta');
            }
        }

        const scope =
            mode !== 'single'
                ? page.getByTestId('chat-grid')
                : page.getByTestId('single-chat-drop-area');
        const tree = scope.getByRole('toolbar', {
            name: 'Công cụ cây thư mục',
        });

        // * Tệp: the file tree beside the chat.
        await expect(tree).toBeHidden();
        await pickPanel(page, 'files');
        await expect(tree).toBeVisible();

        // * Thay đổi: the Changes view of the project.
        await pickPanel(page, 'changes');
        await expect(
            scope.getByRole('group', { name: 'Lọc tệp theo trạng thái' }),
        ).toBeVisible();

        // * The panels of the right pane: each is added as a tab and shown.
        const pane = page.getByTestId('right-pane');

        for (const [id, name] of RIGHT_PANE_CHOICES) {
            await pickPanel(page, id);
            await expect(pane).toBeVisible();
            expect((await pane.boundingBox())?.width ?? 0).toBeGreaterThan(100);
            await expect(pane.getByRole('tab', { name })).toHaveAttribute(
                'aria-selected',
                'true',
            );
        }

        // * Kết nối điện thoại: the phone dialog.
        await pickPanel(page, 'mobile');
        await expect(
            page.getByRole('dialog', { name: 'Kết nối điện thoại' }),
            // * The dialog is a lazy chunk: its first load can take longer under parallel runs.
        ).toBeVisible({ timeout: 15_000 });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();

        // * Hỏi nhanh: the side chat (it lives beside the single chat's files).
        await pickPanel(page, 'side_chat');
        await expect(
            page.getByRole('complementary', { name: 'Hỏi nhanh' }),
        ).toBeVisible();
    });
}

test('Ctrl+C stops the active chat while preserving text selection', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Kiểm tra dự án');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    await composer.fill('selected text');
    await composer.selectText();
    await composer.press('Control+c');
    expect(await commandCalls(page, 'agent_stop')).toHaveLength(0);
    await composer.press('ArrowRight');
    await composer.press('Control+c');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_stop')).length)
        .toBe(1);
});

test('Ctrl+C stops only the currently focused split conversation', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    await dragTo(
        page,
        sidebarChat(page, 'Chat 2'),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    const composers = page
        .getByTestId('chat-split-pane')
        .getByPlaceholder('Nhắn tin cho trợ lý AI');
    await expect(composers).toHaveCount(2);
    await composers.nth(0).fill('First task');
    await composers.nth(0).press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    await composers.nth(1).fill('Second task');
    await composers.nth(1).press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(2);
    const calls = await commandCalls(page, 'agent_send');
    await composers.nth(1).press('Control+c');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_stop')).length)
        .toBe(1);
    const stopped = await commandCalls(page, 'agent_stop');
    expect(stopped[0].runId).toBe(calls[1].runId);
    expect(stopped[0].runId).not.toBe(calls[0].runId);
});

test('reply includes context, allows cancel, and does not cross chats', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Tin gốc');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate(
        (id) =>
            window.__emit('agent-event', {
                runId: id,
                kind: 'result',
                text: '',
            }),
        runId,
    );
    await expect(
        page.getByRole('button', { name: 'Trả lời tin nhắn' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Trả lời tin nhắn' }).click();
    await expect(page.getByText('Trả lời: Tin gốc')).toBeVisible();
    await page.getByRole('button', { name: 'Hủy trả lời' }).click();
    await expect(page.getByText('Trả lời: Tin gốc')).toHaveCount(0);
    await page.getByRole('button', { name: 'Trả lời tin nhắn' }).click();
    await openChat(page, 'Chat 2');
    await expect(page.getByText('Trả lời: Tin gốc')).toHaveCount(0);
    await openChat(page, 'Chat 1');
    await composer.fill('Tiếp tục');
    await composer.press('Enter');
    await expect
        .poll(async () =>
            JSON.stringify((await commandCalls(page, 'agent_send')).at(-1)),
        )
        .toContain('Tiếp tục');
    const sends = await commandCalls(page, 'agent_send');
    expect(JSON.stringify(sends.at(-1))).toContain('Tin gốc');
    await expect
        .poll(async () =>
            JSON.stringify(await commandCalls(page, 'chat_save_turn')),
        )
        .toContain('Tiếp tục');
    const saves = await commandCalls(page, 'chat_save_turn');
    expect(JSON.stringify(saves.at(-1))).not.toContain('Tin gốc');
});

test('places reply controls beside their message text', async ({ page }) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Prompt for alignment');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const prompt = page.getByText('Prompt for alignment', { exact: true });
    const promptReply = page.getByRole('button', { name: 'Trả lời tin nhắn' });
    await expect(promptReply).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Trả lời', exact: true }),
    ).toHaveCount(0);
    const promptBox = await prompt.boundingBox();
    const promptReplyBox = await promptReply.boundingBox();
    expect(promptBox).not.toBeNull();
    expect(promptReplyBox).not.toBeNull();
    expect(promptReplyBox!.x).toBeGreaterThanOrEqual(
        promptBox!.x + promptBox!.width,
    );
    expect(promptReplyBox!.y).toBeLessThan(promptBox!.y + promptBox!.height);

    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate((id) => {
        window.__emit('agent-event', { runId: id, kind: 'delta', text: '   ' });
    }, runId);
    await expect(
        page.getByRole('button', { name: 'Trả lời', exact: true }),
    ).toHaveCount(0);
    await page.evaluate((id) => {
        window.__emit('agent-event', {
            runId: id,
            kind: 'delta',
            text: 'Answer for alignment',
        });
        window.__emit('agent-event', { runId: id, kind: 'result', text: '' });
    }, runId);
    const answer = page.getByText('Answer for alignment');
    const answerReply = page.getByRole('button', {
        name: 'Trả lời',
        exact: true,
    });
    await expect(answerReply).toBeVisible();
    const answerBox = await answer.boundingBox();
    const answerReplyBox = await answerReply.boundingBox();
    expect(answerBox).not.toBeNull();
    expect(answerReplyBox).not.toBeNull();
    expect(answerReplyBox!.x).toBeGreaterThanOrEqual(
        answerBox!.x + answerBox!.width,
    );
    expect(answerReplyBox!.y).toBeLessThan(answerBox!.y + answerBox!.height);
});

test('offers a reply to a normal assistant answer', async ({ page }) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Test answer');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate((id) => {
        window.__emit('agent-event', {
            runId: id,
            kind: 'delta',
            text: 'Normal answer',
        });
        window.__emit('agent-event', { runId: id, kind: 'result', text: '' });
    }, runId);
    await expect(
        page.getByRole('button', { name: 'Trả lời', exact: true }),
    ).toBeVisible();
});

test('does not offer a reply to a duplicated usage limit error', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Test limit');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate((id) => {
        const message =
            "You've hit your weekly limit · resets 1pm (Asia/Saigon)";
        window.__emit('agent-event', {
            runId: id,
            kind: 'delta',
            text: message,
        });
        window.__emit('agent-event', {
            runId: id,
            kind: 'error',
            text: message,
        });
        window.__emit('agent-event', { runId: id, kind: 'result', text: '' });
    }, runId);
    await expect(
        page.getByRole('button', { name: 'Chuyển tài khoản' }),
    ).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Trả lời tin nhắn' }),
    ).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Trả lời', exact: true }),
    ).toHaveCount(0);
});

test('chooses an available account explicitly after a usage limit', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.fill('Test account');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const [{ runId }] = await commandCalls(page, 'agent_send');
    await page.evaluate((id) => {
        window.__emit('agent-event', {
            runId: id,
            kind: 'error',
            text: 'usage limit reached',
        });
        window.__emit('agent-event', { runId: id, kind: 'result', text: '' });
    }, runId);
    await page.getByRole('button', { name: 'Chuyển tài khoản' }).click();
    const picker = page.getByRole('combobox', { name: 'Chuyển tài khoản' });
    await expect(picker).toHaveValue('2');
    await expect(picker.locator('option')).toHaveCount(4);
    expect(await commandCalls(page, 'profile_select')).toHaveLength(0);
    await page.getByRole('button', { name: 'Chuyển tài khoản' }).click();
    await expect
        .poll(async () => (await commandCalls(page, 'profile_select')).length)
        .toBe(1);
    expect((await commandCalls(page, 'profile_select'))[0].id).toBe(2);
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(2);
});

test('submits image paths as markdown and renders attachments', async ({
    page,
}) => {
    await openApp(page);
    await openChat(page, 'Chat 1');
    const composer = page.getByPlaceholder('Nhắn tin cho trợ lý AI');
    await composer.evaluate((element) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '/tmp/screenshot (test).png');
        element.dispatchEvent(
            new ClipboardEvent('paste', {
                bubbles: true,
                cancelable: true,
                clipboardData,
            }),
        );
    });
    await composer.fill('Inspect image');
    await composer.press('Enter');
    await expect
        .poll(async () => (await commandCalls(page, 'agent_send')).length)
        .toBe(1);
    const calls = await commandCalls(page, 'agent_send');
    const payload = JSON.stringify(calls[0]);
    expect(payload).toContain(
        '![screenshot (test).png](/tmp/screenshot%20%28test%29.png)',
    );
    expect(payload).toContain('/tmp/screenshot (test).png');
    expect(payload).not.toContain('data:image');
    await expect(
        page.locator('img[alt="screenshot (test).png"]'),
    ).toBeVisible();
});
