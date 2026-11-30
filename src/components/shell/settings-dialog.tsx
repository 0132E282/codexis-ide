import {
    ArrowLeft,
    Bot,
    Link2,
    Plug,
    Puzzle,
    Search,
    ScrollText,
    SlidersHorizontal,
    Sparkles,
    UserRound,
    Webhook,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AdvancedTab } from '@/components/shell/settings-tabs/advanced-tab';
import { AgentTab } from '@/components/shell/settings-tabs/agent-tab';
import { CharacterTab } from '@/components/shell/settings-tabs/character-tab';
import { ConnectTab } from '@/components/shell/settings-tabs/connect-tab';
import { HookTab } from '@/components/shell/settings-tabs/hook-tab';
import { ExtensionsTab } from '@/components/shell/settings-tabs/extensions-tab';
import { McpTab } from '@/components/shell/settings-tabs/mcp-tab';
import { RulesTab } from '@/components/shell/settings-tabs/rules-tab';
import { SkillTab } from '@/components/shell/settings-tabs/skill-tab';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { t } from '@/lib/i18n';
import { defaultChatSettings, ideSettings } from '@/lib/ide-settings';
import type { ChatSettings } from '@/lib/ide-settings';

export type SettingsTab =
    | 'character'
    | 'advanced'
    | 'skill'
    | 'agent'
    | 'mcp'
    | 'extensions'
    | 'rules'
    | 'hook'
    | 'connect';

type SettingsGroup =
    'general' | 'ai_agents' | 'developer_tools' | 'connections';

type SettingsFieldSearch = {
    targetId: string;
    label: string;
    hint: string;
    searchTerms: string[];
};

const SECTIONS: {
    key: SettingsTab;
    label: string;
    title: string;
    group: SettingsGroup;
    searchTerms: string[];
    fields?: SettingsFieldSearch[];
    icon: LucideIcon;
}[] = [
    {
        key: 'character',
        label: 'settings_dialog.character',
        title: 'settings_dialog.character_settings',
        group: 'general',
        searchTerms: [
            'profile',
            'assistant',
            'voice',
            'name',
            'hồ sơ',
            'trợ lý',
            'giọng đọc',
            'tên',
        ],
        icon: UserRound,
    },
    {
        key: 'advanced',
        label: 'settings_dialog.advanced',
        title: 'settings_dialog.advanced_settings',
        group: 'general',
        searchTerms: [
            'appearance',
            'theme',
            'language',
            'model',
            'permission',
            'giao diện',
            'chủ đề',
            'ngôn ngữ',
            'mô hình',
            'quyền',
            'onboarding',
            'setup',
            'thiết lập',
            'hướng dẫn',
        ],
        fields: [
            {
                targetId: 'settings-terminal-font-size',
                label: 'advanced_tab.terminal_font_size',
                hint: 'advanced_tab.terminal_font_size_hint',
                searchTerms: [
                    'terminal',
                    'font size',
                    'text size',
                    'cỡ chữ terminal',
                    'cỡ chữ cửa sổ dòng lệnh',
                ],
            },
            {
                targetId: 'settings-default-worktree',
                label: 'advanced_tab.default_worktree',
                hint: 'advanced_tab.default_worktree_hint',
                searchTerms: [
                    'git',
                    'worktree',
                    'workspace',
                    'branch isolation',
                    'không gian làm việc',
                    'nhánh riêng',
                    'worktree mặc định',
                ],
            },
            {
                targetId: 'settings-storage-warnings',
                label: 'storage_section.warnings',
                hint: 'storage_section.warnings_hint',
                searchTerms: [
                    'storage',
                    'data storage',
                    'storage warnings',
                    'data size',
                    'data size warnings',
                    'disk space',
                    'lưu trữ',
                    'cảnh báo lưu trữ',
                    'dung lượng dữ liệu',
                    'cảnh báo dung lượng',
                ],
            },
            {
                targetId: 'settings-save-plans',
                label: 'storage_section.save_plans',
                hint: 'storage_section.save_plans_hint',
                searchTerms: [
                    'plan storage',
                    'plans storage',
                    'save plans',
                    'save plan',
                    'plans folder',
                    'project plans',
                    'docs plans',
                    'lưu plan',
                    'lưu kế hoạch',
                    'thư mục plan',
                    'thư mục kế hoạch',
                    'lưu vào dự án',
                ],
            },
        ],
        icon: SlidersHorizontal,
    },
    {
        key: 'skill',
        label: 'settings_dialog.skills',
        title: 'settings_dialog.skills',
        group: 'ai_agents',
        searchTerms: ['skill', 'prompt', 'capability', 'kỹ năng', 'chỉ dẫn'],
        icon: Sparkles,
    },
    {
        key: 'agent',
        label: 'settings_dialog.agents',
        title: 'settings_dialog.agents',
        group: 'ai_agents',
        searchTerms: ['agent', 'cli', 'ai', 'tác tử', 'trí tuệ nhân tạo'],
        icon: Bot,
    },
    {
        key: 'mcp',
        label: 'settings_dialog.mcp',
        title: 'settings_dialog.mcp',
        group: 'ai_agents',
        searchTerms: ['mcp', 'server', 'tools', 'máy chủ', 'công cụ'],
        icon: Plug,
    },
    {
        key: 'extensions',
        label: 'extensions_tab.title',
        title: 'extensions_tab.title',
        group: 'developer_tools',
        searchTerms: [
            'extension',
            'lsp',
            'language server',
            'editor',
            'phần mở rộng',
            'trình soạn thảo',
        ],
        icon: Puzzle,
    },
    {
        key: 'rules',
        label: 'settings_dialog.rules',
        title: 'settings_dialog.rules',
        group: 'ai_agents',
        searchTerms: [
            'rules',
            'instructions',
            'agents',
            'quy tắc',
            'hướng dẫn',
        ],
        icon: ScrollText,
    },
    {
        key: 'hook',
        label: 'settings_dialog.hooks',
        title: 'settings_dialog.hooks',
        group: 'ai_agents',
        searchTerms: ['hook', 'events', 'automation', 'sự kiện', 'tự động'],
        icon: Webhook,
    },
    {
        key: 'connect',
        label: 'settings_dialog.connections',
        title: 'settings_dialog.connections',
        group: 'connections',
        searchTerms: [
            'connection',
            'account',
            'remote',
            'phone',
            'github',
            'kết nối',
            'tài khoản',
            'điện thoại',
        ],
        icon: Link2,
    },
];

const GROUPS: SettingsGroup[] = [
    'general',
    'ai_agents',
    'developer_tools',
    'connections',
];

const GROUP_LABELS: Record<SettingsGroup, string> = {
    general: 'settings_dialog.group_general',
    ai_agents: 'settings_dialog.group_ai_agents',
    developer_tools: 'settings_dialog.group_developer_tools',
    connections: 'settings_dialog.group_connections',
};

function normalizeSearchText(text: string) {
    return text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/đ/g, 'd')
        .replace(/[._/-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function matchesSearchTerms(searchTerms: string[], needle: string) {
    if (needle === '') {
        return false;
    }

    const queryTerms = needle.split(' ');

    return searchTerms.some((term) => {
        const normalizedTerm = normalizeSearchText(term);

        return queryTerms.every((queryTerm) =>
            normalizedTerm.includes(queryTerm),
        );
    });
}

/** Settings page with responsive section navigation. */
export function SettingsPage({
    tab,
    onTabChange,
    onClose,
    onOpenOnboarding,
}: {
    tab: SettingsTab;
    onTabChange: (tab: SettingsTab) => void;
    onClose: () => void;
    onOpenOnboarding: () => void;
}) {
    const [draft, setDraft] = useState<ChatSettings>(defaultChatSettings);
    // * False until the saved values are in the draft: the Profile tab must not fill empty fields before that.
    const [loaded, setLoaded] = useState(false);
    // * The Kết nối tab shows its own page title while a sub-page is open.
    const [connectSubpage, setConnectSubpage] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [isNarrow, setIsNarrow] = useState(false);
    const [mobileContentOpen, setMobileContentOpen] = useState(false);
    const [focusRequest, setFocusRequest] = useState<string | null>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const mediaQuery = window.matchMedia('(max-width: 767px)');
        const updateNarrow = () => setIsNarrow(mediaQuery.matches);

        updateNarrow();
        mediaQuery.addEventListener('change', updateNarrow);

        return () => mediaQuery.removeEventListener('change', updateNarrow);
    }, []);

    useEffect(() => {
        if (!isNarrow) {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            if (mobileContentOpen) {
                contentRef.current?.focus();
            } else {
                searchInputRef.current?.focus();
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [isNarrow, mobileContentOpen]);

    useEffect(() => {
        if (focusRequest === null || tab !== 'advanced') {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            const target = document.getElementById(focusRequest);

            if (target instanceof HTMLElement) {
                target.scrollIntoView({
                    block: 'center',
                    behavior: window.matchMedia(
                        '(prefers-reduced-motion: reduce)',
                    ).matches
                        ? 'auto'
                        : 'smooth',
                });
                target.focus({ preventScroll: true });
                setFocusRequest(null);
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [focusRequest, mobileContentOpen, tab]);

    // Load saved settings when the page opens, dropping unsaved edits from a previous visit.
    useEffect(() => {
        let cancelled = false;

        setError(null);
        setLoaded(false);
        ideSettings
            .get()
            .then((saved) => {
                if (!cancelled) {
                    setDraft(saved);
                    setLoaded(true);
                }
            })
            .catch((caught: unknown) => {
                if (!cancelled) {
                    setError(String(caught));
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const closeSettings = () => {
        setSearchQuery('');
        setMobileContentOpen(false);
        setFocusRequest(null);
        onClose();
    };

    const save = async () => {
        setBusy(true);
        setError(null);

        try {
            setDraft(await ideSettings.save(draft));
            closeSettings();
        } catch (caught) {
            setError(String(caught));
        } finally {
            setBusy(false);
        }
    };

    const active = SECTIONS.find((section) => section.key === tab);
    const needle = normalizeSearchText(searchQuery.trim());
    const matchedFieldResults = SECTIONS.flatMap((section) =>
        (section.fields ?? [])
            .filter((field) =>
                matchesSearchTerms(
                    [t(field.label), t(field.hint), ...field.searchTerms],
                    needle,
                ),
            )
            .map((field) => ({ section, field })),
    );
    const filteredSections = SECTIONS.filter((section) => {
        if (needle === '') {
            return true;
        }

        return (
            matchesSearchTerms(
                [
                    t(section.label),
                    t(section.title),
                    t(GROUP_LABELS[section.group]),
                    ...section.searchTerms,
                ],
                needle,
            ) ||
            (section.fields ?? []).some((field) =>
                matchesSearchTerms(
                    [t(field.label), t(field.hint), ...field.searchTerms],
                    needle,
                ),
            )
        );
    });
    const openFieldResult = (
        section: (typeof SECTIONS)[number],
        field: SettingsFieldSearch,
    ) => {
        setFocusRequest(field.targetId);
        onTabChange(section.key);

        if (isNarrow) {
            setMobileContentOpen(true);
        }
    };

    return (
        <section
            aria-label={t('settings_dialog.title')}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
            <header className="flex shrink-0 items-center gap-3 border-b px-4 py-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={closeSettings}
                >
                    <ArrowLeft aria-hidden="true" />
                    {t('common.back')}
                </Button>
                <h1 className="text-base font-semibold">
                    {t('settings_dialog.title')}
                </h1>
            </header>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col p-4">
                <Tabs
                    orientation="vertical"
                    value={tab}
                    onValueChange={(value) => {
                        onTabChange(value as SettingsTab);

                        if (isNarrow) {
                            setMobileContentOpen(true);
                        }
                    }}
                    className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row md:gap-6"
                >
                    <div
                        className={
                            isNarrow && mobileContentOpen
                                ? 'hidden'
                                : 'flex min-h-0 w-full flex-1 flex-col gap-3 md:w-52 md:flex-none md:border-r md:border-border md:pr-4'
                        }
                    >
                        <div className="relative">
                            <Search
                                aria-hidden="true"
                                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                            />
                            <Input
                                ref={searchInputRef}
                                value={searchQuery}
                                onChange={(event) =>
                                    setSearchQuery(event.target.value)
                                }
                                onKeyDown={(event) => {
                                    if (
                                        event.key === 'Enter' &&
                                        matchedFieldResults.length > 0
                                    ) {
                                        event.preventDefault();
                                        openFieldResult(
                                            matchedFieldResults[0].section,
                                            matchedFieldResults[0].field,
                                        );
                                    }
                                }}
                                aria-label={t(
                                    'settings_dialog.search_sections',
                                )}
                                aria-describedby="settings-search-keyboard-hint"
                                placeholder={t(
                                    'settings_dialog.search_placeholder',
                                )}
                                autoComplete="off"
                                className="pl-9"
                            />
                            <p
                                id="settings-search-keyboard-hint"
                                className="sr-only"
                            >
                                {t('settings_dialog.search_keyboard_hint')}
                            </p>
                        </div>
                        <TabsList
                            aria-label={t('settings_dialog.settings_sections')}
                            className="min-h-0 w-full flex-1 flex-col items-stretch justify-start gap-3 overflow-y-auto bg-transparent p-0 md:w-full"
                        >
                            {GROUPS.map((group) => {
                                const sections = filteredSections.filter(
                                    (section) => section.group === group,
                                );

                                if (sections.length === 0) {
                                    return null;
                                }

                                return (
                                    <div
                                        key={group}
                                        className="flex w-full flex-col gap-1"
                                    >
                                        <h3 className="px-2 text-xs font-medium text-muted-foreground">
                                            {t(GROUP_LABELS[group])}
                                        </h3>
                                        {sections.map((section) => (
                                            <TabsTrigger
                                                key={section.key}
                                                value={section.key}
                                                onClick={() => {
                                                    if (isNarrow) {
                                                        setMobileContentOpen(
                                                            true,
                                                        );
                                                    }
                                                }}
                                                className="h-9 w-full flex-none justify-start data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none dark:data-[state=active]:bg-primary/10"
                                            >
                                                <section.icon aria-hidden="true" />
                                                {t(section.label)}
                                            </TabsTrigger>
                                        ))}
                                    </div>
                                );
                            })}
                            {filteredSections.length === 0 && (
                                <p className="px-2 py-3 text-sm text-muted-foreground">
                                    {t('settings_dialog.no_search_results')}
                                </p>
                            )}
                        </TabsList>
                        {matchedFieldResults.length > 0 && (
                            <section
                                aria-labelledby="settings-field-results-title"
                                aria-live="polite"
                            >
                                <h3
                                    id="settings-field-results-title"
                                    className="mb-1 px-2 text-xs font-medium text-muted-foreground"
                                >
                                    {t('settings_dialog.search_field_results')}
                                </h3>
                                <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                                    {matchedFieldResults.map(
                                        ({ section, field }) => (
                                            <li key={field.targetId}>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    className="h-auto w-full justify-start whitespace-normal px-2 py-2 text-left"
                                                    onClick={() =>
                                                        openFieldResult(
                                                            section,
                                                            field,
                                                        )
                                                    }
                                                >
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block truncate">
                                                            {t(field.label)}
                                                        </span>
                                                        <span className="block truncate text-xs text-muted-foreground">
                                                            {t(section.label)}
                                                        </span>
                                                    </span>
                                                </Button>
                                            </li>
                                        ),
                                    )}
                                </ul>
                            </section>
                        )}
                    </div>
                    <div
                        ref={contentRef}
                        tabIndex={-1}
                        className={
                            isNarrow && !mobileContentOpen
                                ? 'hidden'
                                : 'flex min-h-0 min-w-0 flex-1 flex-col gap-3'
                        }
                    >
                        {isNarrow && (
                            <Button
                                type="button"
                                variant="ghost"
                                className="w-fit md:hidden"
                                onClick={() => setMobileContentOpen(false)}
                            >
                                <ArrowLeft aria-hidden="true" />
                                {t('settings_dialog.back_to_sections')}
                            </Button>
                        )}
                        {!(tab === 'connect' && connectSubpage) && (
                            <h3 className="text-base font-semibold">
                                {active && t(active.title)}
                            </h3>
                        )}
                        <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-1">
                            <TabsContent value="character">
                                <CharacterTab
                                    settings={draft}
                                    loaded={loaded}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent value="advanced">
                                <AdvancedTab
                                    settings={draft}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent value="skill">
                                <SkillTab />
                            </TabsContent>
                            <TabsContent value="agent">
                                <AgentTab />
                            </TabsContent>
                            <TabsContent value="mcp">
                                <McpTab />
                            </TabsContent>
                            <TabsContent value="extensions">
                                <ExtensionsTab />
                            </TabsContent>
                            <TabsContent value="rules">
                                <RulesTab />
                            </TabsContent>
                            <TabsContent value="hook">
                                <HookTab />
                            </TabsContent>
                            <TabsContent value="connect">
                                <ConnectTab onSubpage={setConnectSubpage} />
                            </TabsContent>
                        </div>
                        {error !== null && (
                            <p
                                role="alert"
                                className="text-sm text-destructive"
                            >
                                {error}
                            </p>
                        )}
                        {(tab === 'character' || tab === 'advanced') && (
                            <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-end">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => {
                                        closeSettings();
                                        onOpenOnboarding();
                                    }}
                                >
                                    {t('settings_dialog.open_onboarding')}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={closeSettings}
                                >
                                    {t('common.cancel')}
                                </Button>
                                <Button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void save()}
                                >
                                    {busy
                                        ? t('settings_dialog.saving')
                                        : t('common.save')}
                                </Button>
                            </div>
                        )}
                    </div>
                </Tabs>
            </div>
        </section>
    );
}
