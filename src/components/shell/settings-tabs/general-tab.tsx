import { Bot, Repeat } from 'lucide-react';
import {
    IconSelect,
    SettingsCard,
    SettingsRow,
} from '@/components/shell/settings-tabs/settings-layout';
import { t } from '@/lib/i18n';
import type { ChatSettings } from '@/lib/ide-settings';

export function GeneralTab({
    settings,
    onChange,
}: {
    settings: ChatSettings;
    onChange: (settings: ChatSettings) => void;
}) {
    return (
        <SettingsCard>
            <SettingsRow
                label={t('advanced_tab.default_cli')}
                hint={t('advanced_tab.default_cli_hint')}
                htmlFor="settings-default-cli"
            >
                <IconSelect
                    id="settings-default-cli"
                    icon={Bot}
                    value={settings.defaultCli || 'claude'}
                    onChange={(value) =>
                        onChange({
                            ...settings,
                            defaultCli:
                                value === 'codex' || value === 'antigravity'
                                    ? value
                                    : 'claude',
                        })
                    }
                >
                    <option value="claude">Claude</option>
                    <option value="codex">Codex</option>
                    <option value="antigravity">Antigravity</option>
                </IconSelect>
            </SettingsRow>
            <SettingsRow
                label={t('limit_fallback.setting')}
                hint={t('limit_fallback.setting_hint')}
                htmlFor="settings-limit-fallback"
            >
                <IconSelect
                    id="settings-limit-fallback"
                    icon={Repeat}
                    value={settings.fallbackEnabled ? 'on' : 'off'}
                    onChange={(value) =>
                        onChange({
                            ...settings,
                            fallbackEnabled: value === 'on',
                        })
                    }
                >
                    <option value="off">{t('limit_fallback.off')}</option>
                    <option value="on">{t('limit_fallback.on')}</option>
                </IconSelect>
            </SettingsRow>
        </SettingsCard>
    );
}
