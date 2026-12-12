import { expect, test, type Page } from '@playwright/test';
import { openChat } from './chat-activity-fixture';
import type { Step } from '../src/lib/ide';

const IMAGE_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAoAAAAGQAQMAAAAEPUNmAAAABlBMVEUoVX1GfaAfblNPAAAAiElEQVR4nO3MsQAAAAACsCTzV0micwNYehahUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUCoVCoVAoFAqFQqFQKBQKhUKhUCgUPgyz24NosoUaKwAAAABJRU5ErkJggg==';

declare global {
    interface Window {
        imagePreviewReads: { command: string; path: string; root: unknown }[];
    }
}

async function installImageReader(page: Page) {
    await page.addInitScript((encoded) => {
        window.imagePreviewReads = [];
        let bridge = window.__TAURI_INTERNALS__;
        const wrap = (next: typeof bridge) => {
            const invoke = next.invoke;
            next.invoke = async (command, args = {}) => {
                if (
                    [
                        'chat_image_read',
                        'workspace_read',
                        'local_head',
                    ].includes(command)
                ) {
                    const path = String(args.path);
                    window.imagePreviewReads.push({
                        command,
                        path,
                        root: args.root,
                    });
                    if (command === 'chat_image_read') {
                        if (
                            path.includes('missing') ||
                            path.includes('deleted')
                        )
                            throw new Error('File not found');
                        if (path.includes('invalid'))
                            return new Uint8Array([1, 2, 3]).buffer;
                        return Uint8Array.from(atob(encoded), (character) =>
                            character.charCodeAt(0),
                        ).buffer;
                    }
                }
                return invoke(command, args);
            };
            return next;
        };
        Object.defineProperty(window, '__TAURI_INTERNALS__', {
            configurable: true,
            get: () => bridge,
            set: (next: typeof bridge) => {
                bridge = wrap(next);
            },
        });
        if (bridge) bridge = wrap(bridge);
    }, IMAGE_BASE64);
}

test('previews restored changed raster files using their project root', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await installImageReader(page);
    const steps: Step[] = [
        {
            kind: 'tool',
            id: 'image-write',
            name: 'Edit',
            description: '',
            input: '/fixture/quota/design.png',
            output: 'Applied',
            status: 'ok',
        },
    ];
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'image-history',
                cli: 'codex',
                prompt: 'Create a design image',
                answer: 'Saved design.png',
                error: null,
                steps: JSON.stringify(steps),
            },
        ],
    });
    await expect(
        page.getByText('/fixture/quota/design.png', { exact: true }).first(),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/chat-image-previews/current.png',
    });
    const image = page.getByRole('img', { name: '/fixture/quota/design.png' });
    await expect(image).toBeVisible();
    await expect
        .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(640);
    await expect
        .poll(() => page.evaluate(() => window.imagePreviewReads))
        .toEqual([
            {
                command: 'chat_image_read',
                path: '/fixture/quota/design.png',
                root: '/fixture/quota',
            },
        ]);
    const trigger = image.locator('..');
    await image.click();
    const popup = page.getByRole('dialog');
    await expect(popup).toBeVisible();
    await expect(
        popup.getByRole('img', {
            name: '/fixture/quota/design.png',
            exact: true,
        }),
    ).toBeVisible();
    const bounds = await popup.boundingBox();
    expect(
        bounds !== null &&
            bounds.x >= 0 &&
            bounds.y >= 0 &&
            bounds.x + bounds.width <= 1100 &&
            bounds.y + bounds.height <= 900,
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect
        .poll(() => page.evaluate(() => window.imagePreviewReads.length))
        .toBe(1);
    await page.screenshot({
        path: '.agents/storage/chat-image-previews/result.png',
    });
    await page.setViewportSize({ width: 700, height: 900 });
    expect(
        await image.evaluate(
            (element) =>
                element.getBoundingClientRect().right <= window.innerWidth,
        ),
    ).toBe(true);
    await page.screenshot({
        path: '.agents/storage/chat-image-previews/narrow.png',
    });
});

test('skips deleted and unsupported images and keeps missing or invalid paths readable', async ({
    page,
}) => {
    await installImageReader(page);
    await openChat(page, 'codex');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    await page.evaluate(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (command, args) =>
            command === 'local_changes'
                ? {
                      git: true,
                      files: [
                          {
                              path: 'deleted.png',
                              status: 'D',
                              added: 0,
                              removed: 0,
                          },
                      ],
                  }
                : invoke(command, args);
        for (const path of [
            'valid.png',
            'missing.png',
            'invalid.png',
            'notes.txt',
            'graphic.svg',
        ]) {
            window.emitActivityEvent(
                'tool',
                JSON.stringify({
                    id: path,
                    name: 'Edit',
                    description: '',
                    input: '/fixture/quota/' + path,
                }),
            );
            window.emitActivityEvent(
                'toolresult',
                JSON.stringify({ id: path, output: 'Applied', error: false }),
            );
        }
        window.emitActivityEvent('done', '');
    });
    const image = page.getByRole('img', { name: '/fixture/quota/valid.png' });
    await expect(image).toBeVisible();
    await expect
        .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(640);
    await expect(
        page.getByRole('img', { name: '/fixture/quota/invalid.png' }),
    ).toHaveCount(0);
    await expect(
        page.getByText('/fixture/quota/missing.png', { exact: true }).first(),
    ).toBeVisible();
    await expect(
        page.getByText('/fixture/quota/invalid.png', { exact: true }).first(),
    ).toBeVisible();
    const reads = await page.evaluate(() => window.imagePreviewReads);
    expect(reads.map((read) => read.path).sort()).toEqual([
        '/fixture/quota/invalid.png',
        '/fixture/quota/missing.png',
        '/fixture/quota/valid.png',
    ]);
    expect(
        reads.every(
            (read) =>
                read.command === 'chat_image_read' &&
                read.root === '/fixture/quota',
        ),
    ).toBe(true);
    await page.screenshot({
        path: '.agents/storage/chat-image-previews/fallbacks.png',
    });
});

test('shows live tool images while raw details stay collapsed', async ({
    page,
}) => {
    await installImageReader(page);
    await openChat(page, 'codex');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    await page.evaluate((encoded) => {
        window.emitActivityEvent(
            'tool',
            JSON.stringify({
                id: 'view',
                name: 'view_image',
                description: '',
                input: '/tmp/result.png',
            }),
        );
        window.emitActivityEvent(
            'toolresult',
            JSON.stringify({
                id: 'view',
                output: 'Preview generated',
                error: false,
                images: ['data:image/png;base64,' + encoded],
            }),
        );
    }, IMAGE_BASE64);
    const tool = page.locator('[data-chat-scroll] ol > li').first();
    const details = tool.getByRole('button').first();
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    const image = tool.getByRole('img', { name: 'view_image' });
    await expect(image).toBeVisible();
    await expect
        .poll(() =>
            image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(640);
    await details.click();
    await expect(
        tool.getByText('Preview generated', { exact: true }),
    ).toBeVisible();
    await details.click();
    await expect(image).toBeVisible();
    await page.evaluate(() => window.emitActivityEvent('done', ''));
    await expect(image).toBeVisible();
    expect(await page.evaluate(() => window.imagePreviewReads.length)).toBe(0);
    await page.screenshot({
        path: '.agents/storage/chat-image-previews/tool-image.png',
    });
});
