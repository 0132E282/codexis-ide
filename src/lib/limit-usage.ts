import type { LimitUsage } from '@/lib/ide-auth';
import { getLanguage, t } from '@/lib/i18n';

const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
];

const HALF_YEAR_MILLISECONDS = 183 * 24 * 60 * 60 * 1000;
// * Codex reports its resets as ISO 8601 times ("2026-12-05T09:00:00Z").
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** When a reset happens: an ISO time as it is, or "Nov 5 at 12:30am (Asia/Saigon)" read as local time, in the coming half year; null when it cannot be read. */
export const resetTime = (
    resets: string,
    now: Date = new Date(),
): Date | null => {
    if (ISO_TIME.test(resets)) {
        const timestamp = Date.parse(resets);

        return Number.isNaN(timestamp) ? null : new Date(timestamp);
    }

    const match = /^(\w{3}) (\d{1,2}) at (\d{1,2})(?::(\d{2}))?(am|pm)/i.exec(
        resets,
    );
    const month = match === null ? -1 : MONTHS.indexOf(match[1]);

    if (match === null || month < 0) {
        return null;
    }

    const hour = (Number(match[3]) % 12) + (/pm/i.test(match[5]) ? 12 : 0);
    const minute = Number(match[4] ?? '0');
    const day = Number(match[2]);
    const build = (year: number): Date =>
        new Date(year, month, day, hour, minute);
    const target = build(now.getFullYear());

    return now.getTime() - target.getTime() > HALF_YEAR_MILLISECONDS
        ? build(now.getFullYear() + 1)
        : target;
};

/** The printed text without its time zone note, for a reset that cannot be read. */
const rawReset = (resets: string): string => resets.replace(/\s*\(.*\)$/, '');

const isSameDay = (left: Date, right: Date) =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();

/** Short reset moment in local time: "17:00" today, else "06/12 09:00" (vi) or "Dec 6, 09:00" (en); the printed text when it cannot be read. */
export const formatResetShort = (
    resets: string,
    now: Date = new Date(),
): string => {
    const target = resetTime(resets, now);

    if (target === null) {
        return rawReset(resets);
    }

    const language = getLanguage();
    const time = new Intl.DateTimeFormat(language, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(target);

    if (isSameDay(target, now)) {
        return time;
    }

    if (language === 'vi') {
        const day = String(target.getDate()).padStart(2, '0');
        const month = String(target.getMonth() + 1).padStart(2, '0');

        return `${day}/${month} ${time}`;
    }

    const date = new Intl.DateTimeFormat(language, {
        month: 'short',
        day: 'numeric',
    }).format(target);

    return `${date}, ${time}`;
};

/** Full reset moment in local time, e.g. "09:00 thứ Bảy, 06/12/2026"; the printed text when it cannot be read. */
export const formatReset = (resets: string): string => {
    const target = resetTime(resets);

    if (target === null) {
        return rawReset(resets);
    }

    const language = getLanguage();
    const time = new Intl.DateTimeFormat(language, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(target);
    const date = new Intl.DateTimeFormat(language, {
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).format(target);

    return `${time} ${date}`;
};

// * Tooltip text: when the limit resets.
export const formatResetTitle = (resets: string): string =>
    t('common.resets_time', { time: formatReset(resets) });

/** How close a limit is to being used up: room left, getting close, nearly used up. */
export const limitLevel = (percent: number): 'normal' | 'warning' | 'danger' =>
    percent >= 80 ? 'danger' : percent >= 50 ? 'warning' : 'normal';

// * Green while there is room, yellow when the limit gets close, red when it is nearly used up.
export const limitColor = (percent: number): string =>
    ({
        danger: 'bg-red-500',
        warning: 'bg-yellow-500',
        normal: 'bg-green-500',
    })[limitLevel(percent)];

/** The names the backend gives the session, weekly and monthly windows. */
export const SESSION_LABEL = 'Current session';
export const WEEK_LABEL = 'Current week (all models)';

const MONTH_LABEL = 'Current month (all models)';

export const LIMIT_LABELS: Record<string, string> = {
    [SESSION_LABEL]: 'limit_usage.session',
    [WEEK_LABEL]: 'limit_usage.week',
    [MONTH_LABEL]: 'limit_usage.month',
};

/** Prefer the all-models quota, otherwise show the most used model. */
const selectWindow = (
    limits: LimitUsage[],
    period: 'Current week' | 'Current month',
    allModels: string,
): LimitUsage | null => {
    let highest: LimitUsage | null = null;

    for (const limit of limits) {
        if (limit.label === allModels) return limit;

        if (
            limit.label.startsWith(period) &&
            (highest === null || limit.percent > highest.percent)
        ) {
            highest = limit;
        }
    }

    return highest;
};

export const limitWindows = (limits: LimitUsage[] | null | undefined) => {
    const all = limits ?? [];

    return {
        session: all.find((limit) => limit.label === SESSION_LABEL) ?? null,
        week: selectWindow(all, 'Current week', WEEK_LABEL),
        month: selectWindow(all, 'Current month', MONTH_LABEL),
    };
};

/** The limit's name as the user reads it: the CLI prints it in English ("Current week (Fable)"), so the known ones are translated. */
export const limitLabel = (label: string): string => {
    const key = LIMIT_LABELS[label];

    if (key !== undefined) {
        return t(key);
    }

    const monthlyModel = /^Current month \((.+)\)$/.exec(label)?.[1];

    if (monthlyModel) {
        return t('limit_usage.month_model', { model: monthlyModel });
    }

    const model = /^Current week \((.+)\)$/.exec(label)?.[1];

    return model === undefined ? label : t('limit_usage.week_model', { model });
};
