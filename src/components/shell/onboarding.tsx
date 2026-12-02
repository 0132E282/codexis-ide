import {
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    FolderOpen,
    Laptop,
    Smartphone,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/ide';
import type { Project } from '@/lib/ide';
import type { AuthStatus } from '@/lib/ide-auth';
import { LANGUAGES, setLanguage, t, useLanguage } from '@/lib/i18n';
import { ideSettings } from '@/lib/ide-settings';
import {
    setAppearance,
    useThemeState,
    type Appearance,
} from '@/lib/system-theme';
import { cn } from '@/lib/utils';

type OnboardingStep = 'welcome' | 'project' | 'tools' | 'defaults' | 'remote';

const STEPS: OnboardingStep[] = [
    'welcome',
    'project',
    'tools',
    'defaults',
    'remote',
];

const PROVIDER_LABELS: Record<AuthStatus['provider'], string> = {
    claude: 'Claude',
    codex: 'Codex',
    gemini: 'Gemini',
    antigravity: 'Antigravity',
    github: 'GitHub CLI',
};

const APPEARANCES: { value: Appearance; label: string }[] = [
    { value: 'system', label: 'onboarding.appearance_system' },
    { value: 'light', label: 'onboarding.appearance_light' },
    { value: 'dark', label: 'onboarding.appearance_dark' },
];

export function OnboardingScreen({
    projects,
    authStatuses,
    authError,
    onOpenFolder,
    onOpenSettings,
    onOpenRemote,
    onFinish,
}: {
    projects: Project[];
    authStatuses: AuthStatus[];
    authError: string | null;
    onOpenFolder: () => Promise<Project | null>;
    onOpenSettings: () => void;
    onOpenRemote: () => void;
    onFinish: (projectId?: string) => void;
}) {
    const [step, setStep] = useState<OnboardingStep>('welcome');
    const language = useLanguage();
    const { appearance } = useThemeState();
    const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
        projects[0]?.id ?? null,
    );
    const [busy, setBusy] = useState(false);
    const [savingPreference, setSavingPreference] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const stepIndex = STEPS.indexOf(step);
    const selectedProject = projects.find(
        (project) => project.id === selectedProjectId,
    );

    const openFolder = async () => {
        setBusy(true);
        setError(null);

        try {
            const project = await onOpenFolder();

            if (project !== null) {
                setSelectedProjectId(project.id);
            }
        } catch (caught) {
            setError(errorText(caught));
        } finally {
            setBusy(false);
        }
    };

    const savePreference = (
        update: Parameters<typeof ideSettings.update>[0],
        apply: () => void,
    ) => {
        setSavingPreference(true);
        setError(null);

        void ideSettings
            .update(update)
            .then(apply)
            .catch((caught) => setError(errorText(caught)))
            .finally(() => setSavingPreference(false));
    };

    const goNext = () => {
        const next = STEPS[stepIndex + 1];

        if (next !== undefined) {
            setStep(next);
        }
    };

    const goBack = () => {
        const previous = STEPS[stepIndex - 1];

        if (previous !== undefined) {
            setStep(previous);
        }
    };

    return (
        <main
            aria-labelledby="onboarding-title"
            className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-background px-4 py-8 sm:px-8"
        >
            <section className="w-full max-w-3xl rounded-2xl border border-border bg-card p-5 shadow-lg shadow-black/10 sm:p-8">
                <header className="mb-6 flex items-start justify-between gap-4">
                    <div>
                        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                            {t('onboarding.step', {
                                current: stepIndex + 1,
                                total: STEPS.length,
                            })}
                        </p>
                        <h1
                            id="onboarding-title"
                            className="mt-2 text-2xl font-semibold tracking-tight"
                        >
                            {t(`onboarding.${step}_title`)}
                        </h1>
                        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                            {t(`onboarding.${step}_description`)}
                        </p>
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onFinish()}
                    >
                        {t('onboarding.skip')}
                    </Button>
                </header>

                <ol
                    aria-label={t('onboarding.progress')}
                    className="mb-7 flex gap-2"
                >
                    {STEPS.map((item, index) => (
                        <li
                            key={item}
                            aria-current={
                                index === stepIndex ? 'step' : undefined
                            }
                            className={cn(
                                'h-1.5 flex-1 rounded-full bg-muted transition-colors duration-200 ease-out motion-reduce:transition-none',
                                index <= stepIndex && 'bg-primary',
                            )}
                        />
                    ))}
                </ol>

                <div
                    key={step}
                    className="animate-in duration-200 ease-out fade-in motion-reduce:animate-none"
                >
                    {step === 'welcome' && (
                        <div className="grid gap-5 rounded-xl bg-muted/50 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(15rem,0.8fr)] sm:items-center sm:p-6">
                            <div className="flex min-h-32 flex-col items-center justify-center text-center sm:items-start sm:text-left">
                                <Laptop
                                    aria-hidden="true"
                                    className="mb-4 size-8 text-primary"
                                />
                                <p className="max-w-xl text-sm text-muted-foreground">
                                    {t('onboarding.welcome_note')}
                                </p>
                            </div>
                            <div className="grid gap-4">
                                <div className="grid gap-1.5">
                                    <label
                                        htmlFor="onboarding-language"
                                        className="text-sm font-medium"
                                    >
                                        {t('onboarding.language')}
                                    </label>
                                    <select
                                        id="onboarding-language"
                                        value={language}
                                        disabled={savingPreference}
                                        onChange={(event) => {
                                            const nextLanguage =
                                                event.target.value === 'en'
                                                    ? 'en'
                                                    : 'vi';

                                            savePreference(
                                                { language: nextLanguage },
                                                () => setLanguage(nextLanguage),
                                            );
                                        }}
                                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {LANGUAGES.map((option) => (
                                            <option
                                                key={option.value}
                                                value={option.value}
                                            >
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="grid gap-1.5">
                                    <label
                                        htmlFor="onboarding-appearance"
                                        className="text-sm font-medium"
                                    >
                                        {t('onboarding.appearance')}
                                    </label>
                                    <select
                                        id="onboarding-appearance"
                                        value={appearance}
                                        disabled={savingPreference}
                                        onChange={(event) => {
                                            const nextAppearance =
                                                APPEARANCES.find(
                                                    (option) =>
                                                        option.value ===
                                                        event.target.value,
                                                )?.value ?? appearance;

                                            if (nextAppearance === appearance) {
                                                return;
                                            }

                                            savePreference(
                                                { appearance: nextAppearance },
                                                () =>
                                                    setAppearance(
                                                        nextAppearance,
                                                    ),
                                            );
                                        }}
                                        className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {APPEARANCES.map((option) => (
                                            <option
                                                key={option.value}
                                                value={option.value}
                                            >
                                                {t(option.label)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>
                    )}

                    {step === 'project' && (
                        <div className="flex flex-col gap-3">
                            {projects.length > 0 ? (
                                <ul className="grid gap-2 sm:grid-cols-2">
                                    {projects.map((project) => (
                                        <li key={project.id}>
                                            <button
                                                type="button"
                                                aria-pressed={
                                                    project.id ===
                                                    selectedProjectId
                                                }
                                                onClick={() =>
                                                    setSelectedProjectId(
                                                        project.id,
                                                    )
                                                }
                                                className={cn(
                                                    'flex min-h-16 w-full items-center gap-3 rounded-lg border border-border bg-card/50 p-3 text-left transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                                                    project.id ===
                                                        selectedProjectId &&
                                                        'border-primary bg-accent',
                                                )}
                                            >
                                                <FolderOpen
                                                    aria-hidden="true"
                                                    className="size-5 shrink-0 text-muted-foreground"
                                                />
                                                <span className="min-w-0">
                                                    <span className="block truncate font-medium">
                                                        {project.name}
                                                    </span>
                                                    {project.folders[0] !==
                                                        undefined && (
                                                        <span className="block truncate text-xs text-muted-foreground">
                                                            {project.folders[0]}
                                                        </span>
                                                    )}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
                                    {t('onboarding.project_empty')}
                                </p>
                            )}
                            <Button
                                type="button"
                                variant="outline"
                                className="self-start"
                                disabled={busy}
                                onClick={() => void openFolder()}
                            >
                                <FolderOpen aria-hidden="true" />
                                {busy
                                    ? t('onboarding.opening_project')
                                    : t('onboarding.open_folder')}
                            </Button>
                            {selectedProject === undefined &&
                                projects.length > 0 && (
                                    <p className="text-sm text-muted-foreground">
                                        {t('onboarding.choose_project_hint')}
                                    </p>
                                )}
                        </div>
                    )}

                    {step === 'tools' && (
                        <div className="flex flex-col gap-3">
                            {authError !== null && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    {authError}
                                </p>
                            )}
                            <ul className="grid gap-2 sm:grid-cols-2">
                                {authStatuses.map((status) => {
                                    const isReady =
                                        status.installed && status.loggedIn;

                                    return (
                                        <li
                                            key={status.provider}
                                            className="flex min-h-16 items-center gap-3 rounded-lg border border-border bg-card/50 p-3"
                                        >
                                            {isReady ? (
                                                <CheckCircle2
                                                    aria-hidden="true"
                                                    className="size-5 shrink-0 text-emerald-600"
                                                />
                                            ) : (
                                                <AlertCircle
                                                    aria-hidden="true"
                                                    className="size-5 shrink-0 text-amber-600"
                                                />
                                            )}
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-medium">
                                                    {
                                                        PROVIDER_LABELS[
                                                            status.provider
                                                        ]
                                                    }
                                                </span>
                                                <span className="block text-xs text-muted-foreground">
                                                    {t(
                                                        isReady
                                                            ? 'onboarding.tool_ready'
                                                            : !status.installed
                                                              ? 'onboarding.tool_not_installed'
                                                              : 'onboarding.tool_sign_in',
                                                    )}
                                                </span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                            <p className="text-xs text-muted-foreground">
                                {t('onboarding.tool_readiness_source')}
                            </p>
                        </div>
                    )}

                    {step === 'defaults' && (
                        <div className="flex min-h-48 flex-col items-start justify-center gap-4 rounded-xl bg-muted/50 p-5">
                            <p className="max-w-2xl text-sm text-muted-foreground">
                                {t('onboarding.defaults_note')}
                            </p>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onOpenSettings}
                            >
                                {t('onboarding.open_agent_settings')}
                            </Button>
                        </div>
                    )}

                    {step === 'remote' && (
                        <div className="flex min-h-48 flex-col items-start justify-center gap-4 rounded-xl bg-muted/50 p-5">
                            <div className="flex items-start gap-3">
                                <Smartphone
                                    aria-hidden="true"
                                    className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                                />
                                <p className="text-sm text-muted-foreground">
                                    {t('onboarding.remote_note')}
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onOpenRemote}
                            >
                                {t('onboarding.open_remote')}
                            </Button>
                        </div>
                    )}
                </div>

                {error !== null && (
                    <p role="alert" className="mt-4 text-sm text-destructive">
                        {error}
                    </p>
                )}
                {step === 'project' && selectedProject !== undefined && (
                    <p className="mt-4 text-sm text-muted-foreground">
                        {t('onboarding.selected_project', {
                            name: selectedProject.name,
                        })}
                    </p>
                )}

                <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                    <Button
                        type="button"
                        variant="ghost"
                        disabled={stepIndex === 0}
                        onClick={goBack}
                    >
                        <ChevronLeft aria-hidden="true" />
                        {t('onboarding.back')}
                    </Button>
                    {stepIndex < STEPS.length - 1 ? (
                        <Button
                            type="button"
                            onClick={goNext}
                            disabled={
                                step === 'project' &&
                                selectedProject === undefined
                            }
                        >
                            {t('onboarding.next')}
                            <ChevronRight aria-hidden="true" />
                        </Button>
                    ) : (
                        <Button
                            type="button"
                            onClick={() =>
                                onFinish(selectedProjectId ?? undefined)
                            }
                        >
                            {selectedProject === undefined
                                ? t('onboarding.finish')
                                : t('onboarding.start_working')}
                        </Button>
                    )}
                </footer>
            </section>
        </main>
    );
}
