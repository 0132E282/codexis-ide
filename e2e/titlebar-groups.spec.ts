import { expect, test } from '@playwright/test';

import {
    commandCalls,
    dragTo,
    openApp,
    openChat,
    openPlusMenu,
    shot,
    sidebarChat,
    strip,
    stripTab,
} from './titlebar-fixture';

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
