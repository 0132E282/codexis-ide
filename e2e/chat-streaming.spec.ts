import { expect, test, type Page } from '@playwright/test';
import { openChat } from './chat-activity-fixture';

const CHUNK = 'The assistant explains the current build step. '
    .repeat(24)
    .trim();
const DELTA = ' Additional detail arrives from the same stream.'.repeat(12);

async function emit(page: Page, kind: string, text = '') {
    await page.evaluate(
        ({ kind, text }) => window.emitActivityEvent(kind, text),
        { kind, text },
    );
}

async function readAnswer(page: Page) {
    return (
        await page.locator('[data-chat-scroll] .pm-markdown').allTextContents()
    ).join('');
}

async function startPausedChat(page: Page) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await openChat(page, 'codex');
    await expect
        .poll(() => page.evaluate(() => window.quotaAttempts.length))
        .toBe(1);
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(now + 1000));
}

for (const completion of ['done', 'result']) {
    test(`streams chunks and deltas without dumping or replaying on ${completion}`, async ({
        page,
    }, testInfo) => {
        await startPausedChat(page);
        await emit(page, 'text', CHUNK);
        await page.clock.runFor(32);
        let previous = await readAnswer(page);
        expect(previous.length).toBeGreaterThan(0);
        expect(previous.length).toBeLessThan(CHUNK.length);
        expect(CHUNK.startsWith(previous)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('partial.png') });

        for (let frame = 0; frame < 3; frame += 1) {
            await page.clock.runFor(64);
            const next = await readAnswer(page);
            expect(next.length).toBeGreaterThan(previous.length);
            expect(CHUNK.startsWith(next)).toBe(true);
            previous = next;
        }

        await emit(page, 'delta', DELTA);
        await page.clock.runFor(32);
        const beforeCompletion = await readAnswer(page);
        const answer = CHUNK + DELTA;
        expect(beforeCompletion.length).toBeGreaterThan(previous.length);
        expect(beforeCompletion.length).toBeLessThan(answer.length);
        expect(answer.startsWith(beforeCompletion)).toBe(true);

        await emit(page, completion);
        await expect(page.getByTestId('turn-activity')).toHaveCount(0);
        expect(await readAnswer(page)).toBe(beforeCompletion);
        await page.clock.runFor(6000);
        await expect.poll(() => readAnswer(page)).toBe(answer);
        await page.clock.runFor(1000);
        expect(await readAnswer(page)).toBe(answer);
        await expect(
            page.locator('[data-chat-scroll] .pm-markdown'),
        ).toHaveCount(1);
        await page.screenshot({ path: testInfo.outputPath('completed.png') });
    });
}

test('keeps text and tool steps in their original streaming order', async ({
    page,
}) => {
    await startPausedChat(page);
    const introduction = 'Before the tool runs. '.repeat(32).trim();
    const conclusion = 'After the tool finishes. '.repeat(32).trim();
    await page.evaluate(
        ({ introduction, conclusion }) => {
            window.emitActivityEvent('text', introduction);
            window.emitActivityEvent(
                'tool',
                JSON.stringify({
                    id: 'stream-order',
                    name: 'Bash',
                    description: '',
                    input: 'stream-order-check',
                }),
            );
            window.emitActivityEvent('text', conclusion);
        },
        { introduction, conclusion },
    );
    const tool = page.locator('[data-chat-scroll] ol button').filter({
        hasText: 'stream-order-check',
    });
    await page.clock.runFor(32);
    const partial = await readAnswer(page);
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(introduction.length);
    expect(introduction.startsWith(partial)).toBe(true);
    await expect(tool).toHaveCount(0);

    await page.clock.runFor(640);
    await expect(tool).toHaveCount(1);
    const texts = await page
        .locator('[data-chat-scroll] .pm-markdown')
        .allTextContents();
    expect(texts[0]).toBe(introduction);
    expect(texts[1].length).toBeGreaterThan(0);
    expect(texts[1].length).toBeLessThan(conclusion.length);
    expect(conclusion.startsWith(texts[1])).toBe(true);
    const ordered = await page
        .locator('[data-chat-scroll] ol > li')
        .allTextContents();
    expect(ordered).toHaveLength(3);
    expect(ordered[0]).toBe(introduction);
    expect(ordered[1]).toContain('stream-order-check');
    expect(ordered[2]).toBe(texts[1]);

    await emit(page, 'done');
    expect(await readAnswer(page)).toBe(texts.join(''));
    await page.clock.runFor(6000);
    await expect.poll(() => readAnswer(page)).toBe(introduction + conclusion);
    await expect(tool).toHaveCount(1);
});

test('shows restored conversation history immediately', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await openChat(page, 'codex', {
        prompt: null,
        turns: [
            {
                id: 'restored-turn',
                cli: 'codex',
                prompt: 'Saved request',
                answer: CHUNK,
                error: null,
                steps: JSON.stringify([{ kind: 'text', text: CHUNK }]),
            },
        ],
    });
    await expect.poll(() => readAnswer(page)).toBe(CHUNK);
    await expect(page.getByTestId('turn-activity')).toHaveCount(0);
});

test('follows streaming growth at the bottom and preserves manual scroll-up', async ({
    page,
}, testInfo) => {
    await startPausedChat(page);
    const answer =
        'A long streamed response keeps growing while it is revealed. '
            .repeat(140)
            .trim();
    const addition =
        ' More streamed detail continues below the visible content.'.repeat(80);
    const scroll = page.locator('[data-chat-scroll]');
    const followBottom = async () => {
        await expect
            .poll(async () => {
                await page.clock.runFor(32);

                return scroll.evaluate(
                    (element) =>
                        element.scrollHeight -
                        element.scrollTop -
                        element.clientHeight,
                );
            })
            .toBeLessThan(80);
    };
    await emit(page, 'text', answer);
    await page.clock.runFor(512);
    const partial = await readAnswer(page);
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(answer.length);
    await expect
        .poll(() =>
            scroll.evaluate(
                (element) => element.scrollHeight > element.clientHeight,
            ),
        )
        .toBe(true);
    await followBottom();
    await page.clock.runFor(6000);
    await expect.poll(() => readAnswer(page)).toBe(answer);
    await followBottom();
    await page.screenshot({
        path: testInfo.outputPath('following-bottom.png'),
    });

    await scroll.evaluate((element) => {
        element.scrollTop = 0;
        element.dispatchEvent(new Event('scroll'));
    });
    await emit(page, 'delta', addition);
    await page.clock.runFor(512);
    const appended = await readAnswer(page);
    expect(appended.length).toBeGreaterThan(answer.length);
    expect(appended.length).toBeLessThan(answer.length + addition.length);
    expect(await scroll.evaluate((element) => element.scrollTop)).toBe(0);
    await emit(page, 'done');
    await page.clock.runFor(6000);
    await expect.poll(() => readAnswer(page)).toBe(answer + addition);
    expect(await scroll.evaluate((element) => element.scrollTop)).toBe(0);
    await page.screenshot({
        path: testInfo.outputPath('manual-scroll-preserved.png'),
    });
});

test('shows streamed text immediately when reduced motion is enabled', async ({
    page,
}) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await openChat(page, 'codex');
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(now + 1000));
    await emit(page, 'text', CHUNK);
    await expect.poll(() => readAnswer(page)).toBe(CHUNK);
    await emit(page, 'delta', DELTA);
    await expect.poll(() => readAnswer(page)).toBe(CHUNK + DELTA);
    await emit(page, 'done');
    expect(await readAnswer(page)).toBe(CHUNK + DELTA);
});
