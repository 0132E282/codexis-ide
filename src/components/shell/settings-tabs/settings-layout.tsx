import { ChevronDown, Minus, Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function SettingsCard({
    children,
    className,
    divided = true,
}: {
    children: ReactNode;
    className?: string;
    divided?: boolean;
}) {
    return (
        <div
            className={cn(
                'rounded-lg border bg-card text-card-foreground',
                divided && 'divide-y divide-border',
                className,
            )}
        >
            {children}
        </div>
    );
}

export function SettingsHeading({
    id,
    children,
}: {
    id?: string;
    children: ReactNode;
}) {
    return (
        <h3
            id={id}
            className="mt-4 text-xl font-semibold tracking-tight first:mt-0"
        >
            {children}
        </h3>
    );
}

export function SettingsRow({
    label,
    hint,
    htmlFor,
    children,
    below,
}: {
    label: string;
    hint?: ReactNode;
    htmlFor?: string;
    children: ReactNode;
    below?: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="min-w-0 flex-1">
                    {htmlFor === undefined ? (
                        <p className="text-sm font-semibold">{label}</p>
                    ) : (
                        <Label
                            htmlFor={htmlFor}
                            className="text-sm font-semibold"
                        >
                            {label}
                        </Label>
                    )}
                    {hint !== undefined && (
                        <p className="mt-1 text-sm text-muted-foreground">
                            {hint}
                        </p>
                    )}
                </div>
                <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-[45%] sm:max-w-md sm:justify-end">
                    {children}
                </div>
            </div>
            {below}
        </div>
    );
}

export function IconSelect({
    id,
    icon: Icon,
    value,
    onChange,
    children,
    className,
}: {
    id: string;
    icon?: LucideIcon;
    value: string;
    onChange: (value: string) => void;
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn('relative w-full', className)}>
            {Icon !== undefined && (
                <Icon
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
            )}
            <select
                id={id}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className={cn(
                    'h-9 w-full appearance-none rounded-sm border border-input bg-card pr-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30',
                    Icon === undefined ? 'pl-3' : 'pl-9',
                )}
            >
                {children}
            </select>
            <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
        </div>
    );
}

const parseNumber = (text: string) => Number(text.trim().replace(',', '.'));

const roundTo = (value: number, step: number) => {
    const decimals = (String(step).split('.')[1] ?? '').length;

    return Number((Math.round(value / step) * step).toFixed(decimals));
};

export function NumberStepper({
    id,
    value,
    min,
    max,
    step,
    decimals = 0,
    unit,
    onChange,
}: {
    id: string;
    value: number;
    min: number;
    max: number;
    step: number;
    decimals?: number;
    unit?: string;
    onChange: (value: number) => void;
}) {
    const commit = (next: number) => {
        if (Number.isFinite(next)) {
            onChange(Math.min(max, Math.max(min, roundTo(next, step))));
        }
    };

    return (
        <div className="flex h-9 w-full items-stretch overflow-hidden rounded-sm border border-input bg-card focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
            <div className="relative flex min-w-0 flex-1 items-center">
                <input
                    // * Re-mounted per value so a typed draft is replaced by the clamped result.
                    key={value}
                    id={id}
                    // * Not type="number": the browser would show a locale decimal comma.
                    type="text"
                    inputMode="decimal"
                    role="spinbutton"
                    aria-valuemin={min}
                    aria-valuemax={max}
                    aria-valuenow={value}
                    defaultValue={value.toFixed(decimals)}
                    onBlur={(event) => commit(parseNumber(event.target.value))}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            commit(parseNumber(event.currentTarget.value));
                        } else if (event.key === 'ArrowUp') {
                            event.preventDefault();
                            commit(value + step);
                        } else if (event.key === 'ArrowDown') {
                            event.preventDefault();
                            commit(value - step);
                        }
                    }}
                    className="h-full w-full min-w-0 bg-transparent px-3 text-sm outline-none"
                />
                {unit !== undefined && (
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2 text-sm text-muted-foreground"
                    >
                        {unit}
                    </span>
                )}
            </div>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-full rounded-none border-l"
                aria-label={t('settings_layout.decrease')}
                disabled={value <= min}
                onClick={() => commit(value - step)}
            >
                <Minus aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-full rounded-none border-l"
                aria-label={t('settings_layout.increase')}
                disabled={value >= max}
                onClick={() => commit(value + step)}
            >
                <Plus aria-hidden="true" />
            </Button>
        </div>
    );
}
