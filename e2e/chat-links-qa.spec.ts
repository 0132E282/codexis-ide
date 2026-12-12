import { expect, test, type Page } from '@playwright/test';
import { openChat } from './chat-activity-fixture';

const EVIDENCE = '.agents/storage/chat-links/qa';
const IMAGE_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAoAAAAGQAQMAAAAEPUNmAAAABlBMVEUoVX1GfaAfblNPAAAAiElEQVR4nO3MsQAAAAACsCTzV0micwNYehahUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUPgyz24NosoUaKwAAAABJRU5ErkJggg==';

async function openAnswer(page: Page, answer: string) {
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'qa-links',
                cli: 'codex',
                prompt: 'Open linked result',
                answer,
                error: null,
            },
        ],
    });
}

test('TC-LINK-QA-001 external links open a new page without leaving chat', async ({
    page,
    context,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await context.route('https://example.test/qa-link', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<title>QA destination</title><p>Controlled destination</p>',
        }),
    );
    await openAnswer(
        page,
        '[external](https://example.test/qa-link) [unsupported](ftp://example.test/file) [encoded](javascript%3Aalert%281%29)',
    );
    const chatUrl = page.url();
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-001-before.png`,
        animations: 'disabled',
    });
    for (const name of ['unsupported', 'encoded']) {
        await expect(page.getByRole('link', { name, exact: true })).toHaveCount(
            0,
        );
        await page.getByText(name, { exact: true }).click();
        expect(page.url()).toBe(chatUrl);
        await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    const opened = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'external', exact: true }).click();
    const destination = await opened;
    await expect(destination.getByText('Controlled destination')).toBeVisible();
    expect(page.url()).toBe(chatUrl);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await destination.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-001-after.png`,
        animations: 'disabled',
    });
    await destination.close();
});

test('TC-LINK-QA-002 long image title and raster stay inside mobile and short popup', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const path = `/fixture/quota/${'nested-design-folder/'.repeat(9)}mockup.png`;
    await openAnswer(page, `[preview](${path})`);
    await page.evaluate((encoded) => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) =>
            command === 'chat_image_read'
                ? Uint8Array.from(atob(encoded), (character) =>
                      character.charCodeAt(0),
                  ).buffer
                : invoke(command, args);
    }, IMAGE_BASE64);
    await page.setViewportSize({ width: 390, height: 844 });
    const chatUrl = page.url();
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-002-before.png`,
        animations: 'disabled',
    });
    await page.getByRole('link', { name: 'preview', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const image = dialog.getByRole('img', { name: path, exact: true });
    await expect
        .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(640);
    for (const height of [844, 360]) {
        await page.setViewportSize({ width: 390, height });
        await expect
            .poll(() =>
                dialog.evaluate((element) => {
                    const outer = element.getBoundingClientRect();
                    const title = element.querySelector('h2')!;
                    const image = element.querySelector('img')!;
                    return [
                        outer,
                        title.getBoundingClientRect(),
                        image.getBoundingClientRect(),
                    ].every(
                        (bounds) =>
                            bounds.width > 0 &&
                            bounds.height > 0 &&
                            bounds.left >= 0 &&
                            bounds.top >= 0 &&
                            bounds.right <= window.innerWidth &&
                            bounds.bottom <= window.innerHeight &&
                            bounds.left >= outer.left &&
                            bounds.right <= outer.right &&
                            bounds.top >= outer.top &&
                            bounds.bottom <= outer.bottom,
                    );
                }),
            )
            .toBe(true);
        await page.screenshot({
            path: `${EVIDENCE}/TC-LINK-QA-002-after-${height}.png`,
            animations: 'disabled',
        });
    }
    expect(page.url()).toBe(chatUrl);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'preview' })).toBeFocused();
});

test('TC-LINK-QA-003 invalid raster bytes and denied document remain closable', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAnswer(
        page,
        '[invalid](images/invalid.png) [denied](../outside/readme.md)',
    );
    await page.evaluate(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) => {
            if (command === 'chat_image_read')
                return new Uint8Array([1, 2, 3]).buffer;
            if (command === 'workspace_read')
                throw new Error('workspace.outside_root');
            if (command === 'workspace_list_directory') return [];
            return invoke(command, args);
        };
    });
    const chatUrl = page.url();
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-003-before.png`,
        animations: 'disabled',
    });
    await page.getByRole('link', { name: 'invalid', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText('images/invalid.png');
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-003-invalid.png`,
        animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('link', { name: 'denied', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Có lỗi xảy ra.');
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-003-after.png`,
        animations: 'disabled',
    });
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'denied' })).toBeFocused();
    expect(page.url()).toBe(chatUrl);
});

test('TC-LINK-QA-004 encoded leading whitespace cannot activate a dangerous scheme', async ({
    page,
}) => {
    await openAnswer(
        page,
        '[space](%20javascript:alert%281%29) [control](%09javascript:alert%281%29)',
    );
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-004-before.png`,
        animations: 'disabled',
    });
    for (const name of ['space', 'control']) {
        await expect(page.getByText(name, { exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name, exact: true })).toHaveCount(
            0,
        );
    }
    await page.screenshot({
        path: `${EVIDENCE}/TC-LINK-QA-004-after.png`,
        animations: 'disabled',
    });
});
