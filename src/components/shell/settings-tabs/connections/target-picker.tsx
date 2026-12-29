import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { ConnectionTarget } from '@/lib/ide-connections';

export const TARGET_NAMES: Record<ConnectionTarget, string> = {
    claude: 'Claude',
    codex: 'Codex',
    ollama: 'Ollama',
};

export function CheckList<T extends string>({
    idPrefix,
    legend,
    options,
    selected,
    name,
    disabled,
    onChange,
}: {
    idPrefix: string;
    legend: string;
    options: T[];
    selected: T[];
    name: (option: T) => string;
    disabled?: boolean;
    onChange: (selected: T[]) => void;
}) {
    return (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <legend className="mb-1 text-xs text-muted-foreground">
                {legend}
            </legend>
            {options.map((option) => (
                <div key={option} className="flex items-center gap-2">
                    <Checkbox
                        id={`${idPrefix}-${option}`}
                        checked={selected.includes(option)}
                        disabled={disabled}
                        onCheckedChange={(checked) =>
                            onChange(
                                options.filter((candidate) =>
                                    candidate === option
                                        ? checked === true
                                        : selected.includes(candidate),
                                ),
                            )
                        }
                    />
                    <Label htmlFor={`${idPrefix}-${option}`}>
                        {name(option)}
                    </Label>
                </div>
            ))}
        </fieldset>
    );
}
