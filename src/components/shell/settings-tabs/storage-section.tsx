import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
    NumberStepper,
    SettingsCard,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { t } from '@/lib/i18n';
import { errorText } from '@/lib/ide';
import {
    DEFAULT_PLANS_DIR,
    ideSettings,
    type ChatSettings,
} from '@/lib/ide-settings';

export function StorageSection({
    activeRoot,
    settings,
    onChange,
}: {
    activeRoot: string | null;
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    const [isOpening, setIsOpening] = useState(false);

    const openPlansFolder = async () => {
        if (!activeRoot || isOpening) return;

        setIsOpening(true);
        try {
            await ideSettings.openPlansFolder(activeRoot, settings.plansDir);
        } catch (caught) {
            toast.error(errorText(caught));
        } finally {
            setIsOpening(false);
        }
    };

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
                            <div className="flex items-center gap-2">
                                <Input
                                    id="settings-plans-dir"
                                    className="min-w-0 flex-1 font-mono"
                                    placeholder={DEFAULT_PLANS_DIR}
                                    value={settings.plansDir}
                                    autoComplete="off"
                                    onChange={(event) =>
                                        onChange({
                                            ...settings,
                                            plansDir: event.target.value,
                                        })
                                    }
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={!activeRoot || isOpening}
                                    onClick={openPlansFolder}
                                    aria-label={t(
                                        'storage_section.open_folder',
                                    )}
                                    title={t('storage_section.open_folder')}
                                >
                                    <FolderOpen aria-hidden="true" />
                                    <span className="hidden sm:inline">
                                        {t('storage_section.open_folder')}
                                    </span>
                                </Button>
                            </div>
                            {!activeRoot && (
                                <p className="text-xs text-muted-foreground">
                                    {t('storage_section.no_project')}
                                </p>
                            )}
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
                            <div className="w-44 max-w-full">
                                <NumberStepper
                                    id="settings-storage-multiplier"
                                    min={1}
                                    max={100}
                                    step={1}
                                    unit="×"
                                    value={settings.storageWarnMultiplier}
                                    onChange={(storageWarnMultiplier) =>
                                        onChange({
                                            ...settings,
                                            storageWarnMultiplier,
                                        })
                                    }
                                />
                            </div>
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
