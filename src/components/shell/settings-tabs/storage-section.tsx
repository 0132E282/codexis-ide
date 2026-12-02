import {
    SettingsCard,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';

export function StorageSection({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <SettingsCard>
            <SettingsRow
                label={t('storage_section.save_plans')}
                hint={t('storage_section.save_plans_hint')}
                htmlFor="settings-save-plans"
                below={
                    settings.savePlansToProject && (
                        <div className="flex animate-in flex-col gap-2 duration-150 ease-out fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
                            <Label
                                htmlFor="settings-plans-dir"
                                className="text-sm font-medium"
                            >
                                {t('storage_section.plans_dir')}
                            </Label>
                            <Input
                                id="settings-plans-dir"
                                value={settings.plansDir}
                                autoComplete="off"
                                onChange={(event) =>
                                    onChange({
                                        ...settings,
                                        plansDir: event.target.value,
                                    })
                                }
                            />
                        </div>
                    )
                }
            >
                <Switch
                    id="settings-save-plans"
                    checked={settings.savePlansToProject}
                    onCheckedChange={(checked) =>
                        onChange({
                            ...settings,
                            savePlansToProject: checked,
                        })
                    }
                />
            </SettingsRow>
            <SettingsRow
                label={t('storage_section.warnings')}
                hint={t('storage_section.warnings_hint')}
                htmlFor="settings-storage-warnings"
                below={
                    settings.storageWarnings && (
                        <div className="flex animate-in flex-col gap-2 duration-150 ease-out fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
                            <Label
                                htmlFor="settings-storage-multiplier"
                                className="text-sm font-medium"
                            >
                                {t('storage_section.multiplier')}
                            </Label>
                            <Input
                                id="settings-storage-multiplier"
                                type="number"
                                min={0.1}
                                step={0.5}
                                value={settings.storageWarnMultiplier}
                                onChange={(event) =>
                                    onChange({
                                        ...settings,
                                        storageWarnMultiplier:
                                            Number(event.target.value) || 1,
                                    })
                                }
                            />
                            <p className="text-sm text-muted-foreground">
                                {t('storage_section.multiplier_hint')}
                            </p>
                        </div>
                    )
                }
            >
                <Switch
                    id="settings-storage-warnings"
                    checked={settings.storageWarnings}
                    onCheckedChange={(checked) =>
                        onChange({ ...settings, storageWarnings: checked })
                    }
                />
            </SettingsRow>
        </SettingsCard>
    );
}
