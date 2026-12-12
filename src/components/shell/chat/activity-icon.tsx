import {
    CodeXml,
    FilePenLine,
    FileText,
    Globe,
    Image,
    Search,
    Sparkles,
    Terminal,
    Wrench,
} from 'lucide-react';
import type { Step } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

type ToolStep = Extract<Step, { kind: 'tool' }>;

const TOOL_ICONS = {
    skill: Sparkles,
    code: CodeXml,
    browser: Globe,
    search: Search,
    edit: FilePenLine,
    read: FileText,
    terminal: Terminal,
    tool: Wrench,
    image: Image,
} as const;

const STATUS_CLASSES = {
    running: 'text-primary',
    ok: 'text-chart-2',
    error: 'text-destructive',
} as const;

function getToolKind(step: ToolStep): keyof typeof TOOL_ICONS {
    const name = step.name.toLowerCase();
    const isShell =
        /bash|exec_command|command_execution|run_shell_command/.test(name);

    if (/view_image|imagegen|image_gen|screenshot/.test(name)) return 'image';

    if (
        /(?:^|[_.:])skill(?:$|[_.:])/.test(name) ||
        ((isShell || /read/.test(name)) &&
            /(?:^|[/\\])SKILL\.md\b/i.test(step.input))
    ) {
        return 'skill';
    }
    if (
        /python|code_interpreter/.test(name) ||
        (isShell && /(?:^|[\s/"'])python(?:\d+(?:\.\d+)?)?\b/.test(step.input))
    ) {
        return 'code';
    }
    if (/browser|playwright|puppeteer|web|fetch/.test(name)) return 'browser';
    if (/search|grep|glob|find_files/.test(name)) return 'search';
    if (/edit|write|patch/.test(name)) return 'edit';
    if (/read|view_file|open_file/.test(name)) return 'read';
    if (isShell || /terminal/.test(name)) return 'terminal';

    return 'tool';
}

export function isSkillInvocation(step: ToolStep): boolean {
    return getToolKind(step) === 'skill';
}

export function getActivitySummary(step: ToolStep): string {
    if (step.description.trim() !== '') return step.description;
    const kind = getToolKind(step);
    if (kind === 'tool')
        return [step.name, step.input].filter(Boolean).join(' · ');
    const target =
        kind === 'skill'
            ? (step.input.match(/(?:^|[/\\])([^/\\]+)[/\\]SKILL\.md\b/i)?.[1] ??
              step.input)
            : step.input;
    return t(`tool_activity.${kind}${step.status === 'ok' ? '_done' : ''}`, {
        target,
    }).trim();
}

export function ActivityIcon({ step }: { step: ToolStep }) {
    const Icon = TOOL_ICONS[getToolKind(step)];
    return (
        <Icon
            aria-hidden="true"
            className={cn(
                'size-3.5 shrink-0',
                STATUS_CLASSES[step.status],
                step.status === 'running' &&
                    'animate-pulse motion-reduce:animate-none',
            )}
        />
    );
}
