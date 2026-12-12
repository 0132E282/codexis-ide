import { Brain, ChevronDown } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import type { CodexReasoningEffort } from '@/lib/ide';
import { t } from '@/lib/i18n';

const REASONING_EFFORTS: CodexReasoningEffort[] = [
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
];

export function ReasoningEffortMenu({
    busy,
    value,
    onChange,
}: {
    busy: boolean;
    value: CodexReasoningEffort;
    onChange: (effort: CodexReasoningEffort) => void;
}) {
    const effortLabel = t(`reasoning_effort.${value}`);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={t('reasoning_effort.choose')}
                    title={t('reasoning_effort.choose')}
                    className="gap-1.5 text-muted-foreground"
                >
                    <Brain aria-hidden="true" />
                    <span>
                        {t('reasoning_effort.current', { level: effortLabel })}
                    </span>
                    <ChevronDown aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end">
                <DropdownMenuLabel>
                    {t('reasoning_effort.label')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                    value={value}
                    onValueChange={(nextValue) => {
                        const effort = REASONING_EFFORTS.find(
                            (choice) => choice === nextValue,
                        );
                        if (effort) {
                            onChange(effort);
                        }
                    }}
                >
                    {REASONING_EFFORTS.map((effort) => (
                        <DropdownMenuRadioItem key={effort} value={effort}>
                            {t(`reasoning_effort.${effort}`)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
