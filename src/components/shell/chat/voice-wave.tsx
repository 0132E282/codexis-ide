import { Square, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { voiceLevel } from '@/lib/voice-level';

const DOTS = 420;
const SAMPLES = 24;
const WAVES = [
    { cycles: 2.5, speed: 320, scale: 1, alpha: 0.7 },
    { cycles: 3.5, speed: -420, scale: 0.7, alpha: 0.4 },
    { cycles: 5, speed: 520, scale: 0.45, alpha: 0.25 },
];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SPHERE = Array.from({ length: DOTS }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / DOTS;
    const ring = Math.sqrt(1 - y * y);

    return {
        x: Math.cos(index * GOLDEN_ANGLE) * ring,
        y,
        z: Math.sin(index * GOLDEN_ANGLE) * ring,
        band: Math.min(SAMPLES - 1, Math.floor(Math.abs(y) * SAMPLES)),
    };
});

const primaryColor = (canvas: HTMLCanvasElement) =>
    getComputedStyle(canvas).getPropertyValue('--primary').trim() || '#2f6fed';

function startDrawing(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');

    if (context === null) {
        return () => undefined;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0;
    let height = 0;
    let frame = 0;
    let ticks = 0;
    let last = 0;
    let color = primaryColor(canvas);
    let levels = Array.from({ length: SAMPLES }, () => 0);
    let loudness = 0;

    const measure = () => {
        const ratio = window.devicePixelRatio || 1;

        width = canvas.clientWidth;
        height = canvas.clientHeight;
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const render = (now: number, animate: boolean) => {
        const samples = animate
            ? voiceLevel.readBands(now, SAMPLES)
            : Array.from({ length: SAMPLES }, () => 0);

        levels = levels.map(
            (previous, index) =>
                previous + ((samples[index] ?? 0) - previous) * 0.3,
        );
        loudness = levels.reduce((total, level) => total + level, 0) / SAMPLES;

        const middle = height / 2;
        const radius = (height / 2) * 0.58;
        const reach = height * 0.38 * (0.22 + 0.78 * loudness);
        const turn = now / 2600;
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);

        context.clearRect(0, 0, width, height);
        context.strokeStyle = color;
        context.lineWidth = 1.5;

        for (const wave of WAVES) {
            context.globalAlpha = wave.alpha;
            context.beginPath();

            for (let x = 0; x <= width; x += 3) {
                const along = x / Math.max(1, width);
                const envelope = Math.sin(Math.PI * along) ** 2;
                const phase =
                    along * wave.cycles * Math.PI * 2 - now / wave.speed;

                context.lineTo(
                    x,
                    middle + Math.sin(phase) * envelope * reach * wave.scale,
                );
            }

            context.stroke();
        }

        context.fillStyle = color;
        context.shadowColor = color;

        for (let ring = 0; ring < 3; ring++) {
            context.globalAlpha = 0.04 + loudness * 0.04;
            context.beginPath();
            context.arc(
                width / 2,
                middle,
                radius * (0.7 + ring * 0.25 + loudness * 0.3),
                0,
                Math.PI * 2,
            );
            context.fill();
        }

        context.shadowBlur = 6;

        for (const dot of SPHERE) {
            const level = levels[dot.band] ?? 0;
            const ripple = Math.sin(now / 160 + dot.x * 5 + dot.y * 7);
            const swell = 1 + loudness * 0.22 + level * (0.12 + 0.1 * ripple);
            const x = dot.x * cos + dot.z * sin;
            const depth = (dot.z * cos - dot.x * sin + 1) / 2;
            const scale = radius * swell * (0.82 + 0.18 * depth);

            context.globalAlpha = 0.15 + 0.85 * depth;
            context.beginPath();
            context.arc(
                width / 2 + x * scale,
                middle + dot.y * scale,
                0.5 + depth * 0.9 + level * 0.7,
                0,
                Math.PI * 2,
            );
            context.fill();
        }

        context.shadowBlur = 0;
    };
    const draw = (now: number) => {
        const quiet = !voiceLevel.isSpeaking() && !voiceLevel.isListening();

        if (quiet && now - last < 60) {
            frame = requestAnimationFrame(draw);

            return;
        }

        last = now;

        if (ticks++ % 120 === 0) {
            color = primaryColor(canvas);
        }

        render(now, true);
        frame = requestAnimationFrame(draw);
    };
    const run = () => {
        cancelAnimationFrame(frame);

        if (reduced.matches) {
            render(0, false);
        } else if (!document.hidden) {
            frame = requestAnimationFrame(draw);
        }
    };
    const observer = new ResizeObserver(() => {
        measure();
        run();
    });

    measure();
    observer.observe(canvas);
    document.addEventListener('visibilitychange', run);
    reduced.addEventListener('change', run);
    run();

    return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        document.removeEventListener('visibilitychange', run);
        reduced.removeEventListener('change', run);
    };
}

export function VoicePopup({
    label,
    failed,
    reading,
    onStopReading,
    onClose,
}: {
    label: string;
    failed: boolean;
    reading: boolean;
    onStopReading: () => void;
    onClose: () => void;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const element = canvas.current;

        return element === null ? undefined : startDrawing(element);
    }, [failed]);

    return (
        <div
            data-testid="voice-popup"
            role="status"
            className="mb-2 animate-in duration-150 fade-in slide-in-from-bottom-1 motion-reduce:animate-none"
        >
            {!failed && (
                <canvas
                    ref={canvas}
                    aria-hidden="true"
                    className="mx-auto block h-52 w-full max-w-xl"
                />
            )}
            <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted-foreground">
                {!failed && (
                    <span
                        aria-hidden="true"
                        className="size-2 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none"
                    />
                )}
                <span
                    className={cn(
                        'min-w-0 truncate',
                        failed && 'text-amber-500',
                    )}
                >
                    {label}
                </span>
                {reading && (
                    <button
                        type="button"
                        onClick={onStopReading}
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted"
                    >
                        <Square aria-hidden="true" className="size-3" />
                        {t('composer.stop_reading')}
                    </button>
                )}
                <button
                    type="button"
                    aria-label={t('voice_transcript.close')}
                    title={t('voice_transcript.close')}
                    onClick={onClose}
                    className="rounded p-0.5 hover:bg-muted"
                >
                    <X aria-hidden="true" className="size-3.5" />
                </button>
            </div>
        </div>
    );
}
