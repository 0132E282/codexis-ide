import { RotateCcw } from 'lucide-react';
import { SettingsCard } from '@/components/shell/settings-tabs/settings-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';
import {
    DEFAULT_MODEL_PRICES,
    MAX_PRICE_PER_MILLION,
    MODEL_FAMILY_LABELS,
    type ModelPrice,
} from '@/lib/model-pricing';

const COLUMNS: { field: keyof Omit<ModelPrice, 'family'>; label: string }[] = [
    { field: 'input', label: 'model_pricing.input' },
    { field: 'output', label: 'model_pricing.output' },
    { field: 'cacheWrite', label: 'model_pricing.cache_write' },
    { field: 'cacheRead', label: 'model_pricing.cache_read' },
];

/** A typed price kept between 0 and the largest accepted one; an empty or broken field counts as 0. */
const toPrice = (text: string): number => {
    const value = Number(text);

    return Number.isFinite(value)
        ? Math.min(MAX_PRICE_PER_MILLION, Math.max(0, value))
        : 0;
};

/** "Model pricing": the API price per million tokens of each model family, used by the statistics to estimate costs; saved with the other settings. */
export function ModelPricingSection({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    const update = (
        family: string,
        field: keyof Omit<ModelPrice, 'family'>,
        text: string,
    ) =>
        onChange({
            ...settings,
            modelPrices: settings.modelPrices.map((price) =>
                price.family === family
                    ? { ...price, [field]: toPrice(text) }
                    : price,
            ),
        });

    return (
        <SettingsCard divided={false} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="text-sm font-medium">
                        {t('model_pricing.title')}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {t('model_pricing.hint')}
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                        onChange({
                            ...settings,
                            modelPrices: DEFAULT_MODEL_PRICES.map((price) => ({
                                ...price,
                            })),
                        })
                    }
                >
                    <RotateCcw aria-hidden="true" />
                    {t('model_pricing.reset')}
                </Button>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="text-muted-foreground">
                        <tr className="border-b">
                            <th className="py-2 pr-2 font-medium">
                                {t('model_pricing.family')}
                            </th>
                            {COLUMNS.map((column) => (
                                <th
                                    key={column.field}
                                    className="px-1 py-2 text-right font-medium"
                                >
                                    {t(column.label)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {settings.modelPrices.map((price) => {
                            const name =
                                MODEL_FAMILY_LABELS[price.family] ??
                                price.family;

                            return (
                                <tr key={price.family}>
                                    <th
                                        scope="row"
                                        className="py-1 pr-2 font-normal"
                                    >
                                        {name}
                                    </th>
                                    {COLUMNS.map((column) => (
                                        <td
                                            key={column.field}
                                            className="px-1 py-1"
                                        >
                                            <Input
                                                type="number"
                                                inputMode="decimal"
                                                min={0}
                                                max={MAX_PRICE_PER_MILLION}
                                                step="any"
                                                aria-label={`${name} · ${t(column.label)}`}
                                                value={price[column.field]}
                                                onChange={(event) =>
                                                    update(
                                                        price.family,
                                                        column.field,
                                                        event.target.value,
                                                    )
                                                }
                                                className="h-7 text-right text-xs tabular-nums"
                                            />
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </SettingsCard>
    );
}
