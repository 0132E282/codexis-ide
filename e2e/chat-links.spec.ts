import { expect, test } from '@playwright/test';
import { openChat } from './chat-activity-fixture';

const IMAGE_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAoAAAAGQAQMAAAAEPUNmAAAABlBMVEUoVX1GfaAfblNPAAAAiElEQVR4nO3MsQAAAAACsCTzV0micwNYehahUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUPgyz24NosoUaKwAAAABJRU5ErkJggg==';

test('opens a generated image link directly in one popup and restores focus', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'links',
                cli: 'codex',
                prompt: 'Show the mockup',
                answer: 'Xem ảnh [ở đây](/Users/fixture/.codex/generated_images/mockup.png).',
                error: null,
            },
        ],
    });
    await page.evaluate((encoded) => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) =>
            command === 'chat_image_read'
                ? Uint8Array.from(atob(encoded), (character) =>
                      character.charCodeAt(0),
                  ).buffer
                : invoke(command, args);
    }, IMAGE_BASE64);
    await page.screenshot({ path: '.agents/storage/chat-links/current.png' });
    const link = page.getByRole('link', { name: 'ở đây', exact: true });
    await expect(link).toHaveAttribute(
        'href',
        '/Users/fixture/.codex/generated_images/mockup.png',
    );
    await link.click();
    const popup = page.getByRole('dialog');
    await expect(popup).toHaveCount(1);
    await expect(popup).toBeVisible();
    const image = popup.getByRole('img', {
        name: '/Users/fixture/.codex/generated_images/mockup.png',
        exact: true,
    });
    await expect
        .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(640);
    await page.screenshot({
        path: '.agents/storage/chat-links/image-popup.png',
    });
    await page.setViewportSize({ width: 560, height: 700 });
    await expect
        .poll(async () => {
            const bounds = await popup.boundingBox();
            return (
                bounds !== null &&
                bounds.x >= 0 &&
                bounds.y >= 0 &&
                bounds.x + bounds.width <= 560 &&
                bounds.y + bounds.height <= 700
            );
        })
        .toBe(true);
    await page.screenshot({
        path: '.agents/storage/chat-links/narrow-popup.png',
    });
    await page.setViewportSize({ width: 390, height: 360 });
    await expect
        .poll(async () => {
            const dialogBounds = await popup.boundingBox();
            const imageBounds = await image.boundingBox();
            return (
                dialogBounds !== null &&
                imageBounds !== null &&
                imageBounds.x >= dialogBounds.x &&
                imageBounds.y >= dialogBounds.y &&
                imageBounds.x + imageBounds.width <=
                    dialogBounds.x + dialogBounds.width &&
                imageBounds.y + imageBounds.height <=
                    dialogBounds.y + dialogBounds.height
            );
        })
        .toBe(true);
    await page.screenshot({
        path: '.agents/storage/chat-links/short-popup.png',
        animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(link).toBeFocused();
});

const openHistory = async (
    page: import('@playwright/test').Page,
    answer: string,
) => {
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'link-history',
                cli: 'codex',
                prompt: 'Open files',
                answer,
                error: null,
            },
        ],
    });
};

declare global {
    interface Window {
        chatLinkReads: { command: string; path: string; root: unknown }[];
    }
}

async function installReaders(page: import('@playwright/test').Page) {
    await page.evaluate((encoded) => {
        window.chatLinkReads = [];
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
            if (command === 'workspace_list_directory') return [];
            if (command === 'chat_image_read' || command === 'workspace_read') {
                const path = String(args.path);
                window.chatLinkReads.push({ command, path, root: args.root });
                if (path.includes('missing')) throw new Error('File not found');
                if (command === 'workspace_read')
                    return {
                        content: '# Fixture document\n\nStored local content.',
                        hash: 'fixture',
                    };
                return Uint8Array.from(atob(encoded), (character) =>
                    character.charCodeAt(0),
                ).buffer;
            }
            return invoke(command, args);
        };
    }, IMAGE_BASE64);
}

test('decodes local file URI and percent paths exactly once and uses the chat root', async ({
    page,
}) => {
    await openHistory(
        page,
        '[encoded](file:///fixture/quota/design%20one.png) [percent](images/rate%2520.png) [literal](images/percent%25.png) [missing](images/missing.png)',
    );
    await installReaders(page);
    expect(await page.evaluate(() => window.chatLinkReads.length)).toBe(0);
    const targets = [
        ['encoded', '/fixture/quota/design one.png'],
        ['percent', 'images/rate%20.png'],
        ['literal', 'images/percent%.png'],
    ];
    for (const [label, path] of targets) {
        await page.getByRole('link', { name: label, exact: true }).click();
        const popup = page.getByRole('dialog');
        await expect(popup).toHaveCount(1);
        await expect
            .poll(() =>
                popup
                    .getByRole('img', { name: path, exact: true })
                    .evaluate(
                        (element: HTMLImageElement) => element.naturalWidth,
                    ),
            )
            .toBe(640);
        await popup.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(popup).toHaveCount(0);
    }
    expect(await page.evaluate(() => window.chatLinkReads)).toEqual(
        targets.map(([, path]) => ({
            command: 'chat_image_read',
            path,
            root: '/fixture/quota',
        })),
    );
    const missing = page.getByRole('link', { name: 'missing', exact: true });
    await missing.click();
    const popup = page.getByRole('dialog');
    await expect(popup.getByRole('alert')).toContainText('images/missing.png');
    await page.screenshot({
        path: '.agents/storage/chat-links/missing-popup.png',
    });
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(missing).toBeFocused();
});

test('opens project documents in the existing viewer and keeps external and unsafe links distinct', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openHistory(
        page,
        '[document](docs/readme.md) [web](https://example.com/page) [mail](mailto:dev@example.com) [unsafe](javascript:alert%281%29) [encodedunsafe](%20javascript:alert%281%29) [encodedremote](%20//example.com/image.png) [data](data:text/html;base64,eA==) [remote](file://otherhost/a.png) [malformed](bad%ZZ.png) [fragment](#details)',
    );
    await installReaders(page);
    for (const name of ['web', 'mail']) {
        await expect(
            page.getByRole('link', { name, exact: true }),
        ).toHaveAttribute('target', '_blank');
        await expect(
            page.getByRole('link', { name, exact: true }),
        ).toHaveAttribute('rel', 'noreferrer noopener');
    }
    for (const name of [
        'unsafe',
        'encodedunsafe',
        'encodedremote',
        'data',
        'remote',
        'malformed',
    ]) {
        await expect(page.getByText(name, { exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name, exact: true })).toHaveCount(
            0,
        );
    }
    await expect(
        page.getByRole('link', { name: 'fragment', exact: true }),
    ).toHaveAttribute('href', '#details');
    const document = page.getByRole('link', { name: 'document', exact: true });
    await document.click();
    const popup = page.getByRole('dialog');
    await expect(
        popup.getByText('Stored local content.', { exact: true }),
    ).toBeVisible();
    expect(
        await page.evaluate(() =>
            window.chatLinkReads.some(
                (read) =>
                    read.command === 'workspace_read' &&
                    read.path === 'docs/readme.md' &&
                    read.root === '/fixture/quota',
            ),
        ),
    ).toBe(true);
    await page.screenshot({
        path: '.agents/storage/chat-links/document-popup.png',
    });
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(document).toBeFocused();
});
