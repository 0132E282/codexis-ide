import { expect, test } from '@playwright/test';

import {
    dragAndDrop,
    dragOver,
    drop,
    EVIDENCE,
    evidence,
    layoutOf,
    openApp,
    openChat,
    openChatOne,
    previewLabel,
    sidebarChat,
    splitPanes,
} from './chat-drag-fixture';

test('the tab strip sits in the titlebar and the tree has no sidebar toggle', async ({
    page,
}, testInfo) => {
    const pageErrors: string[] = [];

    page.on('pageerror', (error) =>
        pageErrors.push(error.stack ?? error.message),
    );
    await openApp(page);
    await openChatOne(page);

    const titlebar = page.getByTestId('app-titlebar');
    const chatTab = titlebar.getByRole('tab', { name: 'Alpha – Claude' });

    // * The open chat is a tab of the strip, in place of the old project name.
    await expect(chatTab).toHaveAttribute('aria-selected', 'true');
    await expect(chatTab).toHaveAttribute('title', /Chat 1/);
    await expect(titlebar.getByTestId('workspace-project-header')).toHaveCount(
        0,
    );

    // * "Tệp" of the "+" menu shows the files beside the chat.
    await titlebar.getByRole('button', { name: 'Thẻ mới' }).click();
    await page.getByTestId('titlebar-panel-files').click();

    // * The branch and the folder sit in the file tree's toolbar, next to its tools; the sidebar toggle is only in the titlebar.
    const treeToolbar = page.getByRole('toolbar', {
        name: 'Công cụ cây thư mục',
    });

    await expect(treeToolbar.getByTestId('tree-project-path')).toHaveText(
        '/fixture/alpha',
    );
    await expect(treeToolbar.getByTestId('tree-project-path')).toHaveAttribute(
        'title',
        '/fixture/alpha',
    );
    await expect(
        treeToolbar.getByRole('button', { name: /thanh bên/ }),
    ).toHaveCount(0);
    await expect(
        titlebar.getByRole('button', { name: /thanh bên/ }),
    ).toHaveCount(1);
    // * The branch switcher still opens, now from the tree's toolbar.
    await treeToolbar
        .getByRole('button', { name: 'Nhánh và worktree' })
        .click();
    await expect(page.getByRole('dialog')).toContainText('main');
    await page.keyboard.press('Escape');
    await page.screenshot({
        path: `${EVIDENCE}/${testInfo.project.name}-titlebar-tab-strip.png`,
    });

    // * Narrow: the folder gives way first, the branch stays.
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.waitForTimeout(300);
    expect(pageErrors).toEqual([]);
    await expect(
        treeToolbar.getByRole('button', { name: 'Nhánh và worktree' }),
    ).toBeVisible();
    await expect(chatTab).toBeVisible();
});

test('the open project dropped on its only chat splits off a new chat', async ({
    page,
}) => {
    await openApp(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    await sidebar.getByText('Beta', { exact: true }).click();
    await openChat(page, 'Beta latest');
    // * Its latest chat is the one on screen, so the project brings a new chat (the stub answers 77).
    await dragAndDrop(
        page,
        sidebar.getByText('Beta', { exact: true }),
        page.getByTestId('single-chat-drop-area'),
        0.92,
        0.5,
    );
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 21: '0,0,3,2', 77: '3,0,3,2' });
});

test('a project dropped on the start screen opens its latest chat', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Trang chủ' }).click();

    const home = page.getByTestId('home-drop-area');

    await expect(home).toBeVisible();

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');
    const point = await dragOver(
        page,
        sidebar.getByText('Beta', { exact: true }),
        home,
        0.5,
        0.5,
    );

    await expect(previewLabel(page)).toHaveText('Thả để mở');
    await evidence(page, testInfo.project.name, 'preview-home-drop');
    await drop(page, point);
    await expect(sidebarChat(page, 'Beta latest')).toHaveAttribute(
        'aria-current',
        'true',
    );
    await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
});

test('the empty start screen opens a dropped project alone at any edge, corner or center', async ({
    page,
}, testInfo) => {
    await openApp(page);
    // * A chat is open first, so a hidden chat waits behind the start screen: it must not be split with the drop.
    await openChatOne(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    for (const [name, x, y] of [
        ['right-edge', 0.95, 0.5],
        ['corner', 0.95, 0.95],
        ['center', 0.5, 0.5],
    ] as const) {
        await page.getByRole('button', { name: 'Trang chủ' }).click();

        const home = page.getByTestId('home-drop-area');

        await expect(home).toBeVisible();

        const point = await dragOver(
            page,
            sidebar.getByText('Beta', { exact: true }),
            home,
            x,
            y,
        );

        await expect(previewLabel(page)).toHaveText('Thả để mở');
        await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
            'data-tile',
            '0,0,6,2',
        );
        await evidence(page, testInfo.project.name, `home-drop-${name}`);
        await drop(page, point);
        await expect(sidebarChat(page, 'Beta latest')).toHaveAttribute(
            'aria-current',
            'true',
        );
        await expect(page.getByTestId('single-chat-drop-area')).toBeVisible();
        await expect(page.getByTestId('chat-split')).toBeHidden();
        await expect(splitPanes(page)).toHaveCount(0);
    }
});

test('a new empty chat is a pane: a project on its right edge splits it, the chat kept on the left', async ({
    page,
}, testInfo) => {
    await openApp(page);
    await openChatOne(page);

    const sidebar = page.locator('aside[aria-label="Thanh bên"]');

    // * "Cuộc trò chuyện mới": nothing said yet, but it is open (with its tab) and splits like any chat.
    await sidebar.getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();

    const single = page.getByTestId('single-chat-drop-area');
    const point = await dragOver(
        page,
        sidebar.getByText('Beta', { exact: true }),
        single,
        0.92,
        0.5,
    );

    await expect(previewLabel(page)).toHaveText('Nửa phải');
    await expect(page.getByTestId('split-drop-preview')).toHaveAttribute(
        'data-tile',
        '3,0,3,2',
    );
    await evidence(page, testInfo.project.name, 'new-chat-split-preview');
    await drop(page, point);
    // * The new chat is saved (the stub answers 77) and stays on the left; Beta brings its latest chat.
    await expect
        .poll(() => layoutOf(page))
        .toEqual({ 77: '0,0,3,2', 21: '3,0,3,2' });
    await evidence(page, testInfo.project.name, 'new-chat-split');
});
