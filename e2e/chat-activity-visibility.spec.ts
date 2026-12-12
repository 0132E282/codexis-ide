import { expect, test } from '@playwright/test';
import { openChat } from './chat-activity-fixture';

test('live activity keeps the turn running and shows real command progress', async ({
    page,
}) => {
    await page.clock.install();
    await openChat(page, 'codex');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    const activity = page.getByTestId('turn-activity');
    const composer = page.getByTestId('chat-composer');
    const stop = composer.getByRole('button', { name: 'Dừng', exact: true });
    const send = composer.getByRole('button', { name: 'Gửi', exact: true });
    await expect(activity).toBeVisible();
    await expect(stop).toHaveCount(1);
    await expect(stop).toBeEnabled();
    await expect(send).toHaveCount(0);
    for (const kind of ['activity', 'plan', 'unknown-future-event']) {
        await page.evaluate((kind) => window.emitActivityEvent(kind, ''), kind);
        await expect(activity).toBeVisible();
    }
    await page.evaluate(() =>
        window.emitActivityEvent(
            'tool',
            JSON.stringify({
                id: 'cmd1',
                name: 'Bash',
                description: '',
                input: 'rg TODO src',
            }),
        ),
    );
    await expect(activity).toContainText('Đang chạy lệnh');
    await expect(activity).toContainText('rg TODO src');
    await expect(
        page.getByRole('button', { name: 'Dừng', exact: true }),
    ).toBeVisible();
    await page.screenshot({
        path: '.agents/storage/agent-activity-visibility/result.png',
    });
    await page.clock.fastForward(16_000);
    await expect(activity).toContainText('Chưa có cập nhật mới trong 16 giây');
    await expect(activity).toContainText('0:16');
    await page.evaluate(() =>
        window.emitActivityEvent(
            'toolresult',
            JSON.stringify({
                id: 'cmd1',
                output: 'src/app.tsx: TODO',
                error: true,
            }),
        ),
    );
    await expect(activity).toContainText('Đang chờ hoạt động tiếp theo');
    await expect(
        page.getByText('src/app.tsx: TODO', { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.emitActivityEvent('done', ''));
    await expect(activity).toHaveCount(0);
    await expect(stop).toHaveCount(0);
    await expect(send).toHaveCount(1);
    await expect(send).toBeVisible();
    await expect(
        page.getByText('src/app.tsx: TODO', { exact: true }),
    ).toBeVisible();
});
