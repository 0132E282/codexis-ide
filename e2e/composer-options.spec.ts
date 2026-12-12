import { expect, test, type Page } from '@playwright/test';
import { openChat } from './chat-activity-fixture';

declare global {
    interface Window {
        composerRequests: Record<string, unknown>[];
        attachmentRequests: number;
    }
}

async function prepareOptions(
    page: Page,
    cli: 'claude' | 'codex',
    width: number,
) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChat(page, cli, { prompt: null });
    await page.evaluate(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.composerRequests = [];
        window.attachmentRequests = 0;
        window.__TAURI_INTERNALS__.invoke = async (
            command: string,
            args: Record<string, unknown> = {},
        ) => {
            if (command === 'agent_send') {
                window.composerRequests.push({ ...args });
            }

            if (command === 'plugin:dialog|open') {
                window.attachmentRequests += 1;

                return ['/fixture/quota/notes.txt'];
            }

            return invoke(command, args);
        };
    });
    await page.setViewportSize({ width, height: 900 });
}

async function finishTurn(page: Page) {
    await page.evaluate(() => window.emitActivityEvent('done', ''));
    await expect(
        page.getByRole('button', { name: 'Dừng', exact: true }),
    ).toHaveCount(0);
}

for (const width of [1440, 560]) {
    test(`keeps Codex mode and Worktree independent at ${width}px`, async ({
        page,
    }, testInfo) => {
        await prepareOptions(page, 'codex', width);
        const composer = page.getByTestId('chat-composer');
        const mode = composer.getByRole('button', {
            name: 'Chọn chế độ',
            exact: true,
        });
        const add = composer.getByRole('button', { name: 'Thêm', exact: true });
        await expect(
            composer.getByRole('button', { name: 'Worktree', exact: true }),
        ).toHaveCount(0);
        await mode.click();
        const worktree = page.getByRole('menuitemcheckbox', {
            name: 'Worktree',
            exact: true,
        });
        await expect(worktree).toHaveAttribute('aria-checked', 'false');
        await page.getByRole('menuitemradio', { name: /^Chỉ đọc/ }).click();
        await expect(mode).toContainText('Chỉ đọc');
        await mode.click();
        await worktree.click();
        await expect(worktree).toHaveAttribute('aria-checked', 'true');
        await expect(
            page.getByRole('menuitemradio', { name: /^Chỉ đọc/ }),
        ).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('menu').press('3');
        await expect(mode).toContainText('Ghi trong workspace');
        await mode.click();
        await expect(worktree).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('menuitemradio', { name: /^Chỉ đọc/ }).click();

        await add.click();
        await expect(
            page.getByRole('menuitemcheckbox', {
                name: 'Agent team',
                exact: true,
            }),
        ).toHaveCount(0);
        await page
            .getByRole('menuitem', { name: 'Thêm tệp', exact: true })
            .click();
        await expect
            .poll(() => page.evaluate(() => window.attachmentRequests))
            .toBe(1);
        const message = composer.getByPlaceholder('Nhắn tin cho trợ lý AI');
        await expect(message).toHaveValue('@/fixture/quota/notes.txt ');
        await message.fill(
            `${await message.inputValue()}\nReview without changing mode`,
        );
        await composer
            .getByRole('button', { name: 'Gửi', exact: true })
            .click();
        await expect
            .poll(() => page.evaluate(() => window.composerRequests))
            .toEqual([
                expect.objectContaining({
                    cli: 'codex',
                    mode: 'read-only',
                    agentTeam: false,
                    worktree: 'c1',
                    prompt: expect.stringContaining(
                        '@/fixture/quota/notes.txt',
                    ),
                }),
            ]);
        await expect(
            page.locator('[data-chat-scroll]').getByText('notes.txt', {
                exact: true,
            }),
        ).toBeVisible();
        await expect(mode).toBeDisabled();
        await expect(add).toBeDisabled();
        await finishTurn(page);
        await mode.click();
        await expect(worktree).toHaveAttribute('aria-checked', 'true');
        await expect(
            page.getByRole('menuitemradio', { name: /^Chỉ đọc/ }),
        ).toHaveAttribute('aria-checked', 'true');
        await page.screenshot({
            path: testInfo.outputPath('mode-and-worktree.png'),
        });
    });

    test(`keeps Claude Agent team in the plus menu at ${width}px`, async ({
        page,
    }, testInfo) => {
        await prepareOptions(page, 'claude', width);
        const composer = page.getByTestId('chat-composer');
        const mode = composer.getByRole('button', {
            name: 'Chọn chế độ',
            exact: true,
        });
        const add = composer.getByRole('button', { name: 'Thêm', exact: true });
        await expect(
            composer.getByRole('button', { name: 'Agent team', exact: true }),
        ).toHaveCount(0);
        await mode.click();
        await expect(
            page.getByRole('menuitemcheckbox', {
                name: 'Agent team',
                exact: true,
            }),
        ).toHaveCount(0);
        await page.getByRole('menuitemradio', { name: /^Plan/ }).click();
        await add.click();
        const agentTeam = page.getByRole('menuitemcheckbox', {
            name: 'Agent team',
            exact: true,
        });
        await expect(agentTeam).toHaveAttribute('aria-checked', 'false');
        await agentTeam.click();
        await expect(agentTeam).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('menu').press('Escape');
        await add.click();
        await expect(agentTeam).toHaveAttribute('aria-checked', 'true');
        await page.screenshot({
            path: testInfo.outputPath('agent-team-plus-menu.png'),
        });
        await page.getByRole('menu').press('Escape');
        await mode.click();
        await page
            .getByRole('menuitemcheckbox', { name: 'Worktree', exact: true })
            .click();
        await expect(
            page.getByRole('menuitemradio', { name: /^Plan/ }),
        ).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('menu').press('Escape');
        await composer
            .getByPlaceholder('Nhắn tin cho trợ lý AI')
            .fill('Plan with agent team');
        await composer
            .getByRole('button', { name: 'Gửi', exact: true })
            .click();
        await expect
            .poll(() => page.evaluate(() => window.composerRequests))
            .toEqual([
                expect.objectContaining({
                    cli: 'claude',
                    mode: 'plan',
                    agentTeam: true,
                    worktree: 'c1',
                }),
            ]);
        await expect(add).toBeDisabled();
        await expect(mode).toBeDisabled();
        await finishTurn(page);
        await add.click();
        await expect(agentTeam).toHaveAttribute('aria-checked', 'true');
        await agentTeam.click();
        await expect(agentTeam).toHaveAttribute('aria-checked', 'false');
        await page.getByRole('menu').press('Escape');
        await expect(mode).toContainText('Plan');
        await composer
            .getByPlaceholder('Nhắn tin cho trợ lý AI')
            .fill('Plan without agent team');
        await composer
            .getByRole('button', { name: 'Gửi', exact: true })
            .click();
        await expect
            .poll(() => page.evaluate(() => window.composerRequests))
            .toEqual([
                expect.objectContaining({
                    mode: 'plan',
                    agentTeam: true,
                    worktree: 'c1',
                }),
                expect.objectContaining({
                    mode: 'plan',
                    agentTeam: false,
                    worktree: 'c1',
                }),
            ]);
    });
}

test('still confirms dangerous mode changes in the combined menu', async ({
    page,
}) => {
    await prepareOptions(page, 'codex', 1440);
    const mode = page.getByRole('button', { name: 'Chọn chế độ', exact: true });
    await expect(mode).toContainText('Mặc định của CLI');
    await mode.click();
    await page.getByRole('menuitemradio', { name: /^Bỏ qua quyền/ }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toBeVisible();
    await confirmation
        .getByRole('button', { name: 'Hủy', exact: true })
        .click();
    await expect(mode).toContainText('Mặc định của CLI');
    expect(await page.evaluate(() => window.composerRequests.length)).toBe(0);
});
