import {
    Bot,
    Folder,
    GitBranch,
    MessagesSquare,
    Monitor,
    Plug,
    ScrollText,
    Sparkles,
    SquareTerminal,
    UserRound,
    Webhook,
} from 'lucide-react';

import type { LucideIcon } from 'lucide-react';

import { t } from '@/lib/i18n';

export type SettingsTab =
    | 'chat'
    | 'appearance'
    | 'files'
    | 'terminal'
    | 'version_control'
    | 'accounts'
    | 'skill'
    | 'agent'
    | 'mcp'
    | 'rules'
    | 'hook';

export type SettingsGroup = 'main' | 'ai';

export type SettingsFieldSearch = {
    targetId: string;
    label: string;
    hint: string;
    searchTerms: string[];
};

export type SettingsSection = {
    key: SettingsTab;
    label: string;
    description: string;
    group: SettingsGroup;
    searchTerms: string[];
    fields?: SettingsFieldSearch[];
    icon: LucideIcon;
};

export const DRAFT_SECTIONS: SettingsTab[] = [
    'chat',
    'appearance',
    'files',
    'terminal',
    'version_control',
];

export const SECTIONS: SettingsSection[] = [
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
        searchTerms: ['mcp', 'server', 'tools', 'máy chủ', 'công cụ'],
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

export const GROUPS: { key: SettingsGroup; label: string | null }[] = [
    { key: 'main', label: null },
    { key: 'ai', label: 'settings_dialog.group_ai' },
];

export const GROUP_LABELS = new Map(
    GROUPS.map((group) => [group.key, group.label]),
);

export function normalizeSearchText(text: string) {
    return text
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/đ/g, 'd')
        .replace(/[._/-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function matchesSearchTerms(searchTerms: string[], needle: string) {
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

export const fieldTerms = (field: SettingsFieldSearch) => [
    t(field.label),
    t(field.hint),
    ...field.searchTerms,
];
