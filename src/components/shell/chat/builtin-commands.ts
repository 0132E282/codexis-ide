import type { ToolEntry } from '@/lib/ide-tools';
import { t } from '@/lib/i18n';

export const BUILTIN_COMMANDS = [
    'clear',
    'compact',
    'stop',
    'cost',
    'context',
] as const;

export type BuiltinCommand = (typeof BUILTIN_COMMANDS)[number];

export const OPEN_USAGE_EVENT = 'open-usage-page';

export function builtinCommandOf(message: string): BuiltinCommand | null {
    const name = /^\/(\S+)$/.exec(message.trim())?.[1].toLowerCase();

    return BUILTIN_COMMANDS.find((command) => command === name) ?? null;
}

export function builtinEntries(): ToolEntry[] {
    return BUILTIN_COMMANDS.map((name) => ({
        name,
        description: t(`builtin_commands.${name}`),
        model: null,
        tools: null,
        scope: 'machine',
        path: '',
        relativePath: null,
    }));
}
