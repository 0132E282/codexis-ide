import { Github, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { useDeviceVoices } from '@/hooks/use-device-voices';
import { SettingsCard } from '@/components/shell/settings-tabs/settings-layout';
import { SpeechEngineSection } from '@/components/shell/settings-tabs/speech-engine-section';
import { Button } from '@/components/ui/button';
import FormField from '@/components/form/field';
import {
    Field,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
} from '@/components/ui/field';
import { t } from '@/lib/i18n';
import { ideAuth } from '@/lib/ide-auth';
import { errorText } from '@/lib/ide';
import { MAX_NAME_LENGTH } from '@/lib/ide-settings';
import type { ChatSettings } from '@/lib/ide-settings';

/** Reads a short sentence with the device voice `name`, so it can be judged before it is chosen. */
function previewVoice(name: string) {
    if (!('speechSynthesis' in window)) {
        return;
    }

    const utterance = new SpeechSynthesisUtterance(
        t('character_tab.hello_iam_your'),
    );
    const voice = window.speechSynthesis
        .getVoices()
        .find((item) => item.name === name);

    if (voice) {
        utterance.voice = voice;
    }

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
}

/** Chat profile and voice settings, including the name and avatar from GitHub. */
export function CharacterTab({
    settings,
    loaded,
    onChange,
}: {
    settings: ChatSettings;
    /** True once the saved settings are in `settings`. */
    loaded: boolean;
    onChange: (settings: ChatSettings) => void;
}) {
    const [avatarError, setAvatarError] = useState<string | null>(null);
    // * Email of the GitHub profile, once read (it is often private and then empty).
    const [githubEmail, setGithubEmail] = useState('');
    const { statuses } = useAuthStatus(false);
    const voices = useDeviceVoices();
    const github = statuses?.find((status) => status.provider === 'github');

    // * Fills the picture and the name the AI calls the person from the signed-in GitHub profile, which the backend reads (display name, else the login). A profile without a picture still fills the name.
    const fillFromGithub = async () => {
        setAvatarError(null);

        try {
            const profile = await ideAuth.githubProfile();

            setGithubEmail(profile.email);
            onChange({
                ...settings,
                avatar:
                    profile.avatar === '' ? settings.avatar : profile.avatar,
                userName: (profile.name || profile.login).slice(
                    0,
                    MAX_NAME_LENGTH,
                ),
            });

            if (profile.avatar === '') {
                setAvatarError(t('character_tab.could_not_load_github'));
            }
        } catch (caught) {
            setAvatarError(errorText(caught));
        }
    };

    // * First time the tab opens with no picture and no name, they are taken from the signed-in GitHub account (kept only when saved).
    const autoFilled = useRef(false);
    const githubAccount = github?.loggedIn ? github.account : null;
    // * Only the email of the GitHub profile (empty when it is private): the email of another account, such as Claude's, is not the person's GitHub email.
    const email = githubEmail || null;

    useEffect(() => {
        if (
            autoFilled.current ||
            !loaded ||
            !githubAccount ||
            settings.avatar !== '' ||
            settings.userName !== ''
        ) {
            return;
        }

        autoFilled.current = true;
        void fillFromGithub();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opening, when the account and the saved values are known
    }, [loaded, githubAccount]);

    return (
        <SettingsCard className="p-4 sm:p-5">
            <FieldGroup>
                <Field>
                    <FieldLabel>
                        {t('character_tab.assistant_picture')}
                    </FieldLabel>
                    <div className="flex items-center gap-3">
                        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted text-xs text-muted-foreground">
                            {settings.avatar === '' ? (
                                t('common.default')
                            ) : (
                                <img
                                    src={settings.avatar}
                                    alt={t('character_tab.assistant_picture')}
                                    className="size-full object-cover"
                                />
                            )}
                        </div>
                        {github?.loggedIn && github.account !== null && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void fillFromGithub()}
                            >
                                <Github aria-hidden="true" />
                                {t('character_tab.use_github_profile')}
                            </Button>
                        )}
                    </div>
                    {avatarError !== null && (
                        <FieldError>{avatarError}</FieldError>
                    )}
                </Field>
                {githubAccount && (
                    <FormField
                        name="settings-github-username"
                        label={t('character_tab.username')}
                        value={githubAccount}
                        readOnly
                    />
                )}
                {email && (
                    <FormField
                        name="settings-account-email"
                        label={t('character_tab.email')}
                        value={email}
                        readOnly
                    />
                )}
                <FormField
                    name="settings-user-name"
                    label={t('character_tab.name_the_ai_calls')}
                    autoComplete="off"
                    value={settings.userName}
                    maxLength={MAX_NAME_LENGTH}
                    onChange={(event) =>
                        onChange({
                            ...settings,
                            userName: event.target.value,
                        })
                    }
                />
                {voices.length > 0 && (
                    <Field>
                        <FieldLabel htmlFor="settings-voice">
                            {t('character_tab.voice')}
                        </FieldLabel>
                        <div className="flex gap-2">
                            <select
                                id="settings-voice"
                                value={settings.voice}
                                onChange={(event) =>
                                    onChange({
                                        ...settings,
                                        voice: event.target.value,
                                    })
                                }
                                className="h-9 min-w-0 flex-1 rounded-sm border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            >
                                <option value="">
                                    {t('character_tab.system_default')}
                                </option>
                                {voices.map((voice) => (
                                    <option key={voice.name} value={voice.name}>
                                        {voice.name} ({voice.lang})
                                        {voice.quality === 'standard'
                                            ? ''
                                            : ` · ${t(`voice_quality.${voice.quality}`)}`}
                                    </option>
                                ))}
                            </select>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={t('character_tab.preview_voice')}
                                title={t('character_tab.preview_voice')}
                                className="h-9"
                                onClick={() => previewVoice(settings.voice)}
                            >
                                <Volume2 aria-hidden="true" />
                            </Button>
                        </div>
                        <FieldDescription>
                            {t('character_tab.voices_available_on_this')}
                        </FieldDescription>
                        {!voices.some(
                            (voice) =>
                                voice.lang.toLowerCase().startsWith('vi') &&
                                voice.quality !== 'standard',
                        ) && (
                            <FieldDescription>
                                {t('voice_quality.download_hint')}
                            </FieldDescription>
                        )}
                    </Field>
                )}
                <SpeechEngineSection settings={settings} onChange={onChange} />
            </FieldGroup>
        </SettingsCard>
    );
}
