import {
    ArrowLeft,
    Blocks,
    Bot,
    Folder,
    GitBranch,
    MessagesSquare,
    Monitor,
    Plug,
    ScrollText,
    Search,
    Settings,
    Sparkles,
    SquareTerminal,
    UserRound,
    Webhook,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AgentTab } from '@/components/shell/settings-tabs/agent-tab';
import { AppearanceTab } from '@/components/shell/settings-tabs/appearance-tab';
import { CharacterTab } from '@/components/shell/settings-tabs/character-tab';
import { ConnectTab } from '@/components/shell/settings-tabs/connect-tab';
import { ExtensionsTab } from '@/components/shell/settings-tabs/extensions-tab';
import { GeneralTab } from '@/components/shell/settings-tabs/general-tab';
import { ModelPricingSection } from '@/components/shell/settings-tabs/model-pricing-section';
import { HookTab } from '@/components/shell/settings-tabs/hook-tab';
import { McpTab } from '@/components/shell/settings-tabs/mcp-tab';
import { RulesTab } from '@/components/shell/settings-tabs/rules-tab';
import { SkillTab } from '@/components/shell/settings-tabs/skill-tab';
import { StorageSection } from '@/components/shell/settings-tabs/storage-section';
import {
    TerminalTab,
    VersionControlTab,
} from '@/components/shell/settings-tabs/terminal-tab';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { t } from '@/lib/i18n';
import { isImeEvent } from '@/lib/ime-event';
import { defaultChatSettings, ideSettings } from '@/lib/ide-settings';
import type { ChatSettings } from '@/lib/ide-settings';

export type SettingsTab =
    | 'chat'
    | 'appearance'
    | 'files'
    | 'terminal'
    | 'version_control'
    | 'extensions'
    | 'accounts'
    | 'skill'
    | 'agent'
    | 'mcp'
    | 'rules'
    | 'hook';

type SettingsGroup = 'main' | 'ai';

type SettingsFieldSearch = {
    targetId: string;
    label: string;
    hint: string;
    searchTerms: string[];
};

type SettingsSection = {
    key: SettingsTab;
    label: string;
    description: string;
    group: SettingsGroup;
    searchTerms: string[];
    fields?: SettingsFieldSearch[];
    icon: LucideIcon;
};

const DRAFT_SECTIONS: SettingsTab[] = [
    'chat',
    'appearance',
    'files',
    'terminal',
    'version_control',
    'mcp',
];

const SECTIONS: SettingsSection[] = [
    {
        key: 'chat',
        label: 'settings_dialog.chat',
        description: 'settings_dialog.chat_description',
        group: 'main',
        searchTerms: [
            'chat',
            'conversation',
            'assistant',
            'profile',
            'voice',
            'name',
            'speech',
            'trò chuyện',
            'hồ sơ',
            'trợ lý',
            'giọng đọc',
            'tên',
            'general',
            'cli',
            'onboarding',
            'setup',
            'chung',
            'thiết lập',
            'hướng dẫn',
        ],
        fields: [
            {
                targetId: 'settings-default-cli',
                label: 'advanced_tab.default_cli',
                hint: 'advanced_tab.default_cli_hint',
                searchTerms: ['default cli', 'claude', 'codex', 'cli mặc định'],
            },
            {
                targetId: 'settings-limit-fallback',
                label: 'limit_fallback.setting',
                hint: 'limit_fallback.setting_hint',
                searchTerms: ['fallback', 'limit', 'codex', 'hết hạn mức'],
            },
        ],
        icon: MessagesSquare,
    },
    {
        key: 'appearance',
        label: 'settings_dialog.appearance',
        description: 'settings_dialog.appearance_description',
        group: 'main',
        searchTerms: [
            'appearance',
            'theme',
            'language',
            'editor',
            'code',
            'giao diện',
            'chủ đề',
            'ngôn ngữ',
            'trình soạn thảo',
            'mã nguồn',
        ],
        fields: [
            {
                targetId: 'settings-theme',
                label: 'appearance_tab.theme',
                hint: 'appearance_tab.theme_hint',
                searchTerms: [
                    'theme',
                    'dark mode',
                    'light mode',
                    'chủ đề',
                    'chế độ tối',
                    'chế độ sáng',
                ],
            },
            {
                targetId: 'settings-custom-themes',
                label: 'appearance_tab.custom_themes',
                hint: 'appearance_tab.custom_themes_hint',
                searchTerms: [
                    'custom theme',
                    'import theme',
                    'starter theme',
                    'colors',
                    'chủ đề tùy chỉnh',
                    'nhập chủ đề',
                    'màu sắc',
                ],
            },
            {
                targetId: 'settings-language',
                label: 'advanced_tab.language',
                hint: 'advanced_tab.display_language_of_the',
                searchTerms: [
                    'language',
                    'english',
                    'vietnamese',
                    'ngôn ngữ',
                    'tiếng việt',
                ],
            },
            {
                targetId: 'settings-markdown-style',
                label: 'appearance_tab.markdown_style',
                hint: 'appearance_tab.markdown_style_hint',
                searchTerms: [
                    'markdown',
                    'preview',
                    'compact',
                    'document',
                    'kiểu markdown',
                    'xem trước',
                ],
            },
            {
                targetId: 'settings-code-colors',
                label: 'advanced_tab.code_colors',
                hint: 'advanced_tab.code_colors_hint',
                searchTerms: [
                    'code colors',
                    'syntax',
                    'colorblind',
                    'màu mã',
                    'màu code',
                    'mù màu',
                ],
            },
            {
                targetId: 'settings-editor-font-family',
                label: 'editor_typography.font_family',
                hint: 'editor_typography.hint',
                searchTerms: [
                    'font',
                    'typography',
                    'jetbrains mono',
                    'fira code',
                    'phông chữ',
                    'kiểu chữ',
                ],
            },
            {
                targetId: 'settings-editor-font-size',
                label: 'editor_typography.font_size',
                hint: 'editor_typography.hint',
                searchTerms: [
                    'editor font size',
                    'text size',
                    'cỡ chữ',
                    'cỡ chữ trình soạn thảo',
                ],
            },
            {
                targetId: 'settings-editor-line-height',
                label: 'editor_typography.line_height',
                hint: 'editor_typography.hint',
                searchTerms: ['line height', 'line spacing', 'giãn dòng'],
            },
            {
                targetId: 'settings-editor-letter-spacing',
                label: 'editor_typography.letter_spacing',
                hint: 'editor_typography.hint',
                searchTerms: ['letter spacing', 'giãn chữ', 'khoảng cách chữ'],
            },
            {
                targetId: 'settings-editor-font-weight',
                label: 'editor_typography.font_weight',
                hint: 'editor_typography.hint',
                searchTerms: ['font weight', 'bold', 'độ đậm', 'chữ đậm'],
            },
            {
                targetId: 'settings-editor-ligatures',
                label: 'editor_typography.ligatures',
                hint: 'editor_typography.ligatures_hint',
                searchTerms: ['ligatures', 'chữ ghép', 'ký tự ghép'],
            },
        ],
        icon: Monitor,
    },
    {
        key: 'files',
        label: 'settings_dialog.files',
        description: 'settings_dialog.files_description',
        group: 'main',
        searchTerms: ['files', 'folders', 'storage', 'tệp', 'thư mục'],
        fields: [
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
        icon: Folder,
    },
    {
        key: 'terminal',
        label: 'settings_dialog.terminal',
        description: 'settings_dialog.terminal_description',
        group: 'main',
        searchTerms: ['terminal', 'shell', 'dòng lệnh'],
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
        ],
        icon: SquareTerminal,
    },
    {
        key: 'version_control',
        label: 'settings_dialog.version_control',
        description: 'settings_dialog.version_control_description',
        group: 'main',
        searchTerms: ['git', 'version control', 'quản lý phiên bản'],
        fields: [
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
        ],
        icon: GitBranch,
    },
    {
        key: 'extensions',
        label: 'extensions_tab.title',
        description: 'settings_dialog.extensions_description',
        group: 'main',
        searchTerms: [
            'extension',
            'lsp',
            'language server',
            'editor',
            'phần mở rộng',
            'trình soạn thảo',
        ],
        icon: Blocks,
    },
    {
        key: 'accounts',
        label: 'settings_dialog.accounts',
        description: 'settings_dialog.accounts_description',
        group: 'main',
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
        icon: UserRound,
    },
    {
        key: 'skill',
        label: 'settings_dialog.skills',
        description: 'settings_dialog.skills_description',
        group: 'ai',
        searchTerms: ['skill', 'prompt', 'capability', 'kỹ năng', 'chỉ dẫn'],
        icon: Sparkles,
    },
    {
        key: 'agent',
        label: 'settings_dialog.agents',
        description: 'settings_dialog.agents_description',
        group: 'ai',
        searchTerms: ['agent', 'cli', 'ai', 'tác tử', 'trí tuệ nhân tạo'],
        icon: Bot,
    },
    {
        key: 'mcp',
        label: 'settings_dialog.mcp',
        description: 'settings_dialog.mcp_description',
        group: 'ai',
        searchTerms: [
            'mcp',
            'server',
            'tools',
            'máy chủ',
            'công cụ',
            'kết nối',
            'connection',
            'figma',
            'github',
            'google',
        ],
        fields: [
            {
                targetId: 'settings-claude-playwright-mcp',
                label: 'mcp_tab.claude_playwright',
                hint: 'mcp_tab.claude_playwright_hint',
                searchTerms: ['playwright', 'browser', 'claude', 'trình duyệt'],
            },
            {
                targetId: 'settings-claude-ide-mcp',
                label: 'mcp_tab.claude_ide',
                hint: 'mcp_tab.claude_ide_hint',
                searchTerms: ['ide', 'git', 'claude', 'dự án'],
            },
        ],
        icon: Plug,
    },
    {
        key: 'rules',
        label: 'settings_dialog.rules',
        description: 'settings_dialog.rules_description',
        group: 'ai',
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
        description: 'settings_dialog.hooks_description',
        group: 'ai',
        searchTerms: ['hook', 'events', 'automation', 'sự kiện', 'tự động'],
        icon: Webhook,
    },
];

const GROUPS: { key: SettingsGroup; label: string | null }[] = [
    { key: 'main', label: null },
    { key: 'ai', label: 'settings_dialog.group_ai' },
];

const GROUP_LABELS = new Map(GROUPS.map((group) => [group.key, group.label]));

const TAB_CONTENT_CLASS =
    'animate-in duration-150 ease-out fade-in-0 motion-reduce:animate-none';

const IS_MAC =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.userAgent);

function normalizeSearchText(text: string) {
    return text
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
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

const fieldTerms = (field: SettingsFieldSearch) => [
    t(field.label),
    t(field.hint),
    ...field.searchTerms,
];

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
    const [loaded, setLoaded] = useState(false);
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
        const focusSearch = (event: KeyboardEvent) => {
            if (
                event.key === ',' &&
                (event.metaKey || event.ctrlKey) &&
                !event.altKey &&
                !event.shiftKey
            ) {
                event.preventDefault();
                setMobileContentOpen(false);
                window.requestAnimationFrame(() => {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select();
                });
            }
        };

        window.addEventListener('keydown', focusSearch);

        return () => window.removeEventListener('keydown', focusSearch);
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
        if (focusRequest === null) {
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

    useEffect(() => {
        let cancelled = false;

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
            .filter((field) => matchesSearchTerms(fieldTerms(field), needle))
            .map((field) => ({ section, field })),
    );
    const sectionsWithFieldMatch = new Set(
        matchedFieldResults.map(({ section }) => section.key),
    );
    const filteredSections =
        needle === ''
            ? SECTIONS
            : SECTIONS.filter((section) => {
                  const groupLabel = GROUP_LABELS.get(section.group);

                  return (
                      sectionsWithFieldMatch.has(section.key) ||
                      matchesSearchTerms(
                          [
                              t(section.label),
                              t(section.description),
                              ...(groupLabel ? [t(groupLabel)] : []),
                              ...section.searchTerms,
                          ],
                          needle,
                      )
                  );
              });
    const openFieldResult = (
        section: SettingsSection,
        field: SettingsFieldSearch,
    ) => {
        setFocusRequest(field.targetId);
        onTabChange(section.key);

        if (isNarrow) {
            setMobileContentOpen(true);
        }
    };
    const showsHeader = !(tab === 'accounts' && connectSubpage);
    const showsFooter = DRAFT_SECTIONS.includes(tab);

    return (
        <section
            aria-label={t('settings_dialog.title')}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
            <Tabs
                orientation="vertical"
                value={tab}
                onValueChange={(value) => {
                    const next = SECTIONS.find(
                        (section) => section.key === value,
                    );

                    if (next === undefined) {
                        return;
                    }

                    onTabChange(next.key);

                    if (isNarrow) {
                        setMobileContentOpen(true);
                    }
                }}
                className="flex min-h-0 flex-1 flex-col gap-0 md:flex-row"
            >
                <aside
                    className={
                        isNarrow && mobileContentOpen
                            ? 'hidden'
                            : 'flex min-h-0 w-full flex-1 animate-in flex-col gap-4 bg-sidebar/40 px-3 py-4 duration-150 ease-out fade-in-0 motion-reduce:animate-none md:w-64 md:flex-none md:border-r md:border-border'
                    }
                >
                    <div className="flex flex-col gap-2 px-1">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="-ml-2 w-fit text-muted-foreground"
                            onClick={closeSettings}
                        >
                            <ArrowLeft aria-hidden="true" />
                            {t('common.back')}
                        </Button>
                        <h1 className="flex items-center gap-2.5 text-lg font-semibold">
                            <Settings
                                aria-hidden="true"
                                className="size-5 text-muted-foreground"
                            />
                            {t('settings_dialog.title')}
                        </h1>
                    </div>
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
                                if (isImeEvent(event)) {
                                    return;
                                }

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
                            aria-label={t('settings_dialog.search_sections')}
                            aria-describedby="settings-search-keyboard-hint"
                            aria-keyshortcuts={IS_MAC ? 'Meta+,' : 'Control+,'}
                            placeholder={t(
                                'settings_dialog.search_placeholder',
                            )}
                            autoComplete="off"
                            className="pr-16 pl-9"
                        />
                        <kbd
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-sm border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground"
                        >
                            {IS_MAC ? '⌘,' : 'Ctrl+,'}
                        </kbd>
                        <p
                            id="settings-search-keyboard-hint"
                            className="sr-only"
                        >
                            {t('settings_dialog.search_keyboard_hint')}
                        </p>
                    </div>
                    <TabsList
                        aria-label={t('settings_dialog.settings_sections')}
                        className="min-h-0 w-full flex-1 flex-col items-stretch justify-start gap-4 overflow-y-auto bg-transparent p-0 md:w-full"
                    >
                        {GROUPS.map((group) => {
                            const sections = filteredSections.filter(
                                (section) => section.group === group.key,
                            );

                            if (sections.length === 0) {
                                return null;
                            }

                            return (
                                <div
                                    key={group.key}
                                    className="flex w-full flex-col gap-0.5"
                                >
                                    {group.label !== null && (
                                        <h2 className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                                            {t(group.label)}
                                        </h2>
                                    )}
                                    {sections.map((section) => (
                                        <TabsTrigger
                                            key={section.key}
                                            value={section.key}
                                            onClick={() => {
                                                if (isNarrow) {
                                                    setMobileContentOpen(true);
                                                }
                                            }}
                                            className="relative h-9 w-full flex-none justify-start gap-3 rounded-sm px-3 text-sm font-normal text-foreground/80 transition-colors duration-150 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-primary before:opacity-0 before:transition-opacity before:duration-150 hover:bg-accent/60 motion-reduce:transition-none motion-reduce:before:transition-none data-[state=active]:bg-primary/10 data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none data-[state=active]:before:opacity-100 dark:text-foreground/75 dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-primary/15 dark:data-[state=active]:text-foreground [&_svg:not([class*='size-'])]:size-[18px]"
                                        >
                                            <section.icon aria-hidden="true" />
                                            {t(section.label)}
                                        </TabsTrigger>
                                    ))}
                                </div>
                            );
                        })}
                        {filteredSections.length === 0 && (
                            <p className="px-3 py-3 text-sm text-muted-foreground">
                                {t('settings_dialog.no_search_results')}
                            </p>
                        )}
                    </TabsList>
                    {matchedFieldResults.length > 0 && (
                        <section
                            aria-labelledby="settings-field-results-title"
                            aria-live="polite"
                            className="animate-in duration-150 fade-in-0 motion-reduce:animate-none"
                        >
                            <h2
                                id="settings-field-results-title"
                                className="mb-1 px-3 text-xs font-medium text-muted-foreground"
                            >
                                {t('settings_dialog.search_field_results')}
                            </h2>
                            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                                {matchedFieldResults.map(
                                    ({ section, field }) => (
                                        <li key={field.targetId}>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                className="h-auto w-full justify-start px-3 py-2 text-left whitespace-normal"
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
                </aside>
                <div
                    ref={contentRef}
                    tabIndex={-1}
                    className={
                        isNarrow && !mobileContentOpen
                            ? 'hidden'
                            : 'flex min-h-0 min-w-0 flex-1 animate-in flex-col duration-150 ease-out outline-none fade-in-0 motion-reduce:animate-none'
                    }
                >
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8">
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
                            {showsHeader && active !== undefined && (
                                <header>
                                    <h2 className="text-3xl font-semibold tracking-tight">
                                        {t(active.label)}
                                    </h2>
                                    <p className="mt-1.5 text-base text-muted-foreground">
                                        {t(active.description)}
                                    </p>
                                </header>
                            )}
                            <TabsContent
                                value="chat"
                                className={TAB_CONTENT_CLASS}
                            >
                                <div className="flex flex-col gap-4">
                                    <GeneralTab
                                        settings={draft}
                                        onChange={setDraft}
                                    />
                                    <CharacterTab
                                        settings={draft}
                                        loaded={loaded}
                                        onChange={setDraft}
                                    />
                                    <ModelPricingSection
                                        settings={draft}
                                        onChange={setDraft}
                                    />
                                </div>
                            </TabsContent>
                            <TabsContent
                                value="appearance"
                                className={TAB_CONTENT_CLASS}
                            >
                                <AppearanceTab
                                    settings={draft}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent
                                value="files"
                                className={TAB_CONTENT_CLASS}
                            >
                                <StorageSection
                                    settings={draft}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent
                                value="terminal"
                                className={TAB_CONTENT_CLASS}
                            >
                                <TerminalTab
                                    settings={draft}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent
                                value="version_control"
                                className={TAB_CONTENT_CLASS}
                            >
                                <VersionControlTab
                                    settings={draft}
                                    onChange={setDraft}
                                />
                            </TabsContent>
                            <TabsContent
                                value="extensions"
                                className={TAB_CONTENT_CLASS}
                            >
                                <ExtensionsTab />
                            </TabsContent>
                            <TabsContent
                                value="accounts"
                                className={TAB_CONTENT_CLASS}
                            >
                                <ConnectTab onSubpage={setConnectSubpage} />
                            </TabsContent>
                            <TabsContent
                                value="skill"
                                className={TAB_CONTENT_CLASS}
                            >
                                <SkillTab />
                            </TabsContent>
                            <TabsContent
                                value="agent"
                                className={TAB_CONTENT_CLASS}
                            >
                                <AgentTab />
                            </TabsContent>
                            <TabsContent
                                value="mcp"
                                className={TAB_CONTENT_CLASS}
                            >
                                <McpTab settings={draft} onChange={setDraft} />
                            </TabsContent>
                            <TabsContent
                                value="rules"
                                className={TAB_CONTENT_CLASS}
                            >
                                <RulesTab />
                            </TabsContent>
                            <TabsContent
                                value="hook"
                                className={TAB_CONTENT_CLASS}
                            >
                                <HookTab />
                            </TabsContent>
                        </div>
                    </div>
                    {(error !== null || showsFooter) && (
                        <footer className="shrink-0 border-t bg-background/95 px-4 py-3 md:px-8">
                            <div className="mx-auto flex w-full max-w-6xl flex-col gap-2">
                                {error !== null && (
                                    <p
                                        role="alert"
                                        className="text-sm text-destructive"
                                    >
                                        {error}
                                    </p>
                                )}
                                {showsFooter && (
                                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            disabled={busy}
                                            onClick={() => {
                                                closeSettings();
                                                onOpenOnboarding();
                                            }}
                                        >
                                            {t(
                                                'settings_dialog.open_onboarding',
                                            )}
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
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
                        </footer>
                    )}
                </div>
            </Tabs>
        </section>
    );
}
