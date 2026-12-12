import { expect, test } from '@playwright/test';
import { openChat } from './chat-activity-fixture';
import type { Step } from '../src/lib/ide';

const steps: Step[] = [
    { kind: 'text', text: 'Inspecting the project and preparing the changes.' },
    ...[
        ['Bash', 'pwd', 'ok'],
        ['exec_command', 'python3 -c "print(42)"', 'ok'],
        ['Read', '/workspace/.agents/skills/coding-frontend/SKILL.md', 'ok'],
        ['mcp__playwright__browser_navigate', 'https://example.com', 'ok'],
        ['Edit', '/workspace/src/app.tsx', 'error'],
        ['Grep', 'TODO', 'ok'],
        ['Read', '/workspace/README.md', 'ok'],
        ['custom_tool', '', 'ok'],
    ].map(([name, input, status], index): Step => ({
        kind: 'tool',
        id: String(index),
        name,
        input,
        description: '',
        output: status === 'error' ? 'Permission denied' : 'Completed',
        status: status as 'ok' | 'error',
    })),
];

test('shows compact semantic tool rows without a timeline and preserves details', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'activity-icons',
                cli: 'codex',
                prompt: 'Inspect tool activity',
                answer: '',
                error: null,
                steps: JSON.stringify(steps),
            },
        ],
    });
    const timeline = page.locator('[data-chat-scroll] ol').first();
    await expect(timeline.locator(':scope > li')).toHaveCount(9);
    const icons = [
        'terminal',
        'code-xml',
        'sparkles',
        'globe',
        'file-pen-line',
        'search',
        'file-text',
        'wrench',
    ];
    const rows = timeline.locator(':scope > li');
    await expect(rows.first().locator('svg')).toHaveCount(0);
    expect(
        await timeline.evaluate(
            (element) => getComputedStyle(element, '::before').content,
        ),
    ).toBe('none');
    expect(
        await timeline.evaluate(
            (element) => getComputedStyle(element).paddingLeft,
        ),
    ).toBe('0px');
    for (const [index, icon] of icons.entries()) {
        await expect(
            rows.nth(index + 1).locator(`button > .lucide-${icon}`),
        ).toHaveCount(1);
    }
    await expect(rows.nth(1).getByRole('button')).toHaveClass(
        /text-muted-foreground/,
    );
    await expect(rows.nth(1).getByRole('button')).toContainText('Đã chạy pwd');
    await expect(rows.nth(3).getByRole('button')).toContainText(
        'Đã dùng skill coding-frontend',
    );
    await expect(rows.nth(4).getByRole('button')).toContainText(
        'Đã mở https://example.com',
    );
    await expect(rows.nth(5).getByRole('button')).toContainText('Lỗi');
    await expect(rows.nth(5).getByRole('button')).toHaveAttribute(
        'aria-expanded',
        'true',
    );
    await expect(
        rows.nth(5).getByText('Permission denied', { exact: true }),
    ).toBeVisible();
    expect(
        await rows
            .nth(1)
            .getByRole('button')
            .evaluate((element) =>
                element.lastElementChild?.classList.contains(
                    'lucide-chevron-right',
                ),
            ),
    ).toBe(true);
    const command = rows.nth(2).getByRole('button');
    await command.click();
    await expect(command).toHaveAttribute('aria-expanded', 'true');
    await expect(
        rows.nth(2).getByText('Completed', { exact: true }),
    ).toBeVisible();
    await command.press('Enter');
    await expect(command).toHaveAttribute('aria-expanded', 'false');
    await command.blur();
    await page.screenshot({
        path: '.agents/storage/chat-activity-layout/result.png',
    });
    await page.setViewportSize({ width: 700, height: 900 });
    for (const button of await rows.getByRole('button').all()) {
        expect(
            await button.evaluate(
                (element) => element.scrollWidth <= element.clientWidth,
            ),
        ).toBe(true);
    }
    await page.screenshot({
        path: '.agents/storage/chat-activity-layout/narrow.png',
    });
});

test('keeps the active tool icon while its status changes', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openChat(page, 'codex');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    await page.evaluate(() =>
        window.emitActivityEvent(
            'tool',
            JSON.stringify({
                id: 'python-live',
                name: 'Bash',
                input: 'python3 -c "print(42)"',
                description: '',
            }),
        ),
    );
    const icon = page.locator(
        '[data-chat-scroll] ol > li button > .lucide-code-xml',
    );
    await expect(icon).toHaveCount(1);
    await expect(icon).toHaveClass(/animate-pulse/);
    expect(
        await icon.evaluate(
            (element) => getComputedStyle(element).animationName,
        ),
    ).toBe('none');
    await page.evaluate(() =>
        window.emitActivityEvent(
            'toolresult',
            JSON.stringify({
                id: 'python-live',
                output: '42',
                error: false,
            }),
        ),
    );
    await expect(icon).not.toHaveClass(/animate-pulse/);
    await expect(icon.locator('..')).toContainText('Đã chạy mã python3');
    await page.evaluate(() => window.emitActivityEvent('done', ''));
    await expect(icon).toHaveCount(1);
    await page.screenshot({
        path: '.agents/storage/chat-activity-layout/status.png',
    });
});

test('expands image-only results and preserves diff previews', async ({
    page,
}) => {
    const previewSteps: Step[] = [
        {
            kind: 'tool',
            id: 'image',
            name: 'view_image',
            description: '',
            input: '',
            output: null,
            status: 'ok',
            images: [
                'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ9kAAAAASUVORK5CYII=',
            ],
        },
        {
            kind: 'tool',
            id: 'diff',
            name: 'Edit',
            description: 'Update greeting',
            input: '/workspace/greeting.txt',
            output: 'Updated',
            status: 'ok',
            change: { before: 'Old greeting\n', after: 'New greeting\n' },
        },
    ];
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'previews',
                cli: 'codex',
                prompt: 'Show previews',
                answer: '',
                error: null,
                steps: JSON.stringify(previewSteps),
            },
        ],
    });
    const imageRow = page.locator('[data-chat-scroll] ol > li').first();
    const imageToggle = imageRow.getByRole('button').first();
    await expect(imageToggle.locator('.lucide-image')).toHaveCount(1);
    await expect(imageToggle).toBeEnabled();
    await expect(imageRow.getByRole('img')).toBeVisible();
    await imageToggle.click();
    await expect(imageToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(
        imageRow.getByRole('img', { name: 'view_image' }),
    ).toBeVisible();
    await expect(
        imageRow.getByText('view_image', { exact: true }),
    ).toBeVisible();
    await imageToggle.click();
    await expect(imageRow.getByRole('img')).toBeVisible();
    const diffRow = page.locator('[data-chat-scroll] ol > li').nth(1);
    await diffRow.getByRole('button', { name: /Update greeting/ }).click();
    await expect(
        diffRow.getByText('Old greeting', { exact: false }),
    ).toBeVisible();
    await expect(
        diffRow.getByText('New greeting', { exact: false }),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/chat-activity-layout/previews.png',
    });
});
