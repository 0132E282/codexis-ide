import { expect, test } from '@playwright/test';

import {
    commandCalls,
    dragTo,
    newTerminal,
    openApp,
    openChat,
    openPlusMenu,
    shot,
    strip,
    stripTab,
    tabNames,
} from './titlebar-fixture';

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
