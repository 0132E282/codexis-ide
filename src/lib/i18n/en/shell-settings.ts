/** English texts of the group `shell-settings`: key → English. */
export const shellSettingsEnglish: Record<string, string> = {
    'advanced_tab.appearance_dark': 'Dark',
    'advanced_tab.appearance_light': 'Light',
    'advanced_tab.appearance_system': 'System',
    'advanced_tab.code_colors': 'Code colors',
    'advanced_tab.code_colors_auto': 'Same as the interface',
    'advanced_tab.code_colors_dark_cb': 'Dark (colorblind-friendly)',
    'advanced_tab.code_colors_light_cb': 'Light (colorblind-friendly)',
    'advanced_tab.code_colors_hint':
        'Colors of the code in the editor and in the diff view.',
    'advanced_tab.accounts': 'accounts',
    'advanced_tab.accounts_remaining': 'accounts · Remaining:',
    'advanced_tab.ask_every_time': 'Ask every time',
    'advanced_tab.claude_model': 'Claude model',
    'advanced_tab.cli_default': 'CLI default',
    'advanced_tab.codex_model': 'Codex model',
    'advanced_tab.default_cli': 'Default CLI',
    'advanced_tab.default_cli_hint':
        'New chats use this CLI. Existing conversations keep their last-used CLI.',
    'advanced_tab.terminal_font_size': 'Terminal font size',
    'advanced_tab.terminal_font_size_hint':
        'Text size used in terminal panels (10–24 pt).',
    'advanced_tab.default_worktree': 'Default worktree',
    'advanced_tab.default_worktree_off': 'Use the project folder',
    'advanced_tab.default_worktree_on': 'Create an isolated worktree',
    'advanced_tab.default_worktree_hint':
        'Use this choice for new chats. You can change it for each chat.',
    'advanced_tab.display_language_of_the':
        'Display language of the interface.',
    'advanced_tab.language': 'Language',
    'advanced_tab.leave_the_model_empty':
        'Leave the model empty and the CLI picks its own default model.',
    'advanced_tab.move_name_down': 'Move {name} down',
    'advanced_tab.move_name_up': 'Move {name} up',
    'advanced_tab.out_of_tokens': 'Out of tokens:',
    'advanced_tab.switch_ai_automatically_when':
        'Switch AI automatically when the limit is reached',
    'advanced_tab.when_an_ai_reports':
        'When an AI reports its limit is reached, the message is sent again to the next AI in the list. When the whole list is used up, an error is shown. A new AI starts its own conversation, so it does not see earlier turns.',
    'agent_tab.no_agents_configured_yet': 'No agents configured yet.',
    'agent_tab.tools': 'Tools',
    'api_key_section.claude_api_key': 'Claude API key',
    'api_key_section.enter_anew_key': 'Enter a new key to replace it',
    'api_key_section.no_key_yet': 'No key yet',
    'api_key_section.saved_hint': 'Saved ····{hint}',
    'api_key_section.the_api_key_is':
        "The API key is stored in Codexis's database (readable only by the machine owner) and passed to `claude` when chatting. With a key, the CLI is billed through the API instead of the signed-in plan.",
    'character_tab.assistant_name': 'Assistant name',
    'character_tab.assistant_picture': 'Assistant picture',
    'character_tab.choose_apicture': 'Choose a picture',
    'character_tab.could_not_update_the': 'Could not update the picture.',
    'character_tab.count_max_characters': '{count} / {max} characters.',
    'character_tab.custom_instructions': 'Custom instructions',
    'character_tab.email': 'Email',
    'character_tab.username': 'Username',
    'character_tab.for_example_answer_briefly':
        'For example: Answer briefly, prefer Rust examples.',
    'character_tab.hello_iam_your': 'Hello, I am your assistant.',
    'character_tab.name_the_ai_calls': 'Name the AI calls you',
    'character_tab.preview_voice': 'Preview voice',
    'character_tab.remove_picture': 'Remove picture',
    'character_tab.system_default': 'System default',
    'character_tab.upload_picture': 'Upload picture',
    'character_tab.voice': 'Voice',
    'character_tab.voices_available_on_this':
        'Voices available on this machine.',
    'common.ai_assistant': 'AI assistant',
    'common.command': 'Command',
    'common.default': 'Default',
    'common.description': 'Description',
    'common.loading': 'Loading...',
    'common.save': 'Save',
    'common.source': 'Source',
    'common.type': 'Type',
    'connect_tab.checking': 'Checking...',
    'connect_tab.phone': 'Phone',
    'connect_tab.scan_the_qr_code':
        'Scan the QR code to control the AI chat from a phone on the same Wi-Fi.',
    'connect_tab.sign_in_runs_each':
        "Sign-in runs each tool's own command (`claude`, `codex`, `gh`); Codexis never sees your password or token.",
    'hook_tab.event': 'Event',
    'hook_tab.no_hooks_configured_yet': 'No hooks configured yet.',
    'ide_settings.could_not_process_the': 'Could not process the image.',
    'ide_settings.the_file_is_not': 'The file is not an image.',
    'mcp_tab.command_url': 'Command / URL',
    'mcp_tab.claude_playwright': 'Playwright for Claude chat',
    'mcp_tab.claude_playwright_off': 'Off',
    'mcp_tab.claude_playwright_on': 'On',
    'mcp_tab.claude_playwright_hint':
        'Lets the Claude chat control a browser through Playwright MCP (runs via npx). Applies from the next message.',
    'mcp_tab.claude_ide': 'Project information for Claude chat',
    'mcp_tab.claude_ide_hint':
        'Lets the Claude chat read the name, folder, git branch and changed files of the open project, search its code and list the symbols of a file through the IDE MCP server (read-only). Applies from the next message.',
    'mcp_tab.no_mcp_servers_configured': 'No MCP servers configured yet.',
    'rules_tab.beginning_of_content': 'Beginning of content',
    'rules_tab.no_rules_files_yet': 'No rules files yet.',
    'settings_dialog.agents': 'Agents',
    'settings_dialog.back_to_sections': 'Back to sections',
    'character_tab.could_not_load_github':
        'Could not load the GitHub picture. The name was filled in.',
    'character_tab.use_github_profile': 'Use GitHub profile',
    'settings_dialog.character_advanced_options_skills':
        'Profile, advanced options, skills, agents, MCP, rules and hooks.',
    'settings_dialog.hooks': 'Hooks',
    'settings_dialog.mcp': 'MCP servers',
    'settings_dialog.no_search_results': 'No settings match your search.',
    'settings_dialog.open_onboarding': 'Show setup guide',
    'settings_dialog.rules': 'Rules',
    'settings_dialog.search_field_results': 'Matching fields',
    'settings_dialog.search_keyboard_hint':
        'When matching setting fields appear, press Enter to open the first result.',
    'settings_dialog.search_placeholder': 'Search settings…',
    'settings_dialog.search_sections': 'Search settings and fields',
    'settings_dialog.saving': 'Saving...',
    'settings_dialog.settings_sections': 'Settings sections',
    'settings_dialog.skills': 'Skills',
    'settings_dialog.title': 'Settings',
    'skill_tab.no_skills_configured_yet': 'No skills configured yet.',
    'tool_table.filter_by_name': 'Filter by name...',
    'tool_table.no_items_match_the': 'No items match the filter.',
    'tool_table.this_machine': 'This machine',
    'errors.auth.detail.status': 'Status',
    'errors.auth.detail.version': 'Version',
    'errors.auth.detail.path': 'Path',
    'errors.auth.detail.account': 'Account',
    'errors.auth.detail.auth_method': 'Authentication method',
    'errors.auth.detail.api_provider': 'API provider',
    'errors.auth.detail.organization': 'Organization',
    'errors.auth.detail.plan': 'Plan',
    'errors.auth.detail.git_protocol': 'Git protocol',
    'errors.auth.gh_missing': '`gh` is not installed.',
    'errors.auth.gh_failed': 'Could not run `gh`.',
    'errors.auth.github_signed_out': 'Not signed in to GitHub.',
    'errors.github.profile_unreadable': 'Could not read the GitHub profile.',
    'errors.auth.github_code_failed':
        'Could not get the GitHub verification code.',
    'errors.auth.logout_failed': 'Could not disconnect.',
    'errors.auth.logout_unsupported':
        'Antigravity can only sign out from its own /logout command, inside `agy`.',
    'errors.auth.command_missing':
        'Command `{value}` not found. Install it and try again.',
    'errors.auth.command_failed': 'Could not run `{value}`.',
    'errors.auth.status_failed': 'Could not read the sign-in status.',
    'errors.auth.usage_failed': 'Could not read the usage.',
    'errors.session_cleanup.invalid_provider':
        'Only Codex and Claude session history is supported.',
    'errors.session_cleanup.confirm_required':
        'Confirm before deleting sessions.',
    'errors.session_cleanup.scan_failed': 'Could not read the session list.',
    'errors.session_cleanup.delete_failed':
        'Could not delete the selected sessions.',
    'errors.auth.login_failed': 'Could not start the sign-in.',
    'errors.auth.code_rejected':
        'The authorization code is wrong or has expired.',
    'errors.auth.code_invalid': 'The authorization code is not valid.',
    'errors.auth.no_pending_login': 'No sign-in is waiting; sign in again.',
    'errors.auth.code_failed': 'Could not send the authorization code.',
    'errors.auth.code_unsupported': 'This account takes no authorization code.',
    'errors.auth.unsupported': 'This account is not supported yet.',
    'errors.credentials.invalid': 'The key is not valid.',
    'errors.credentials.save_failed': 'Could not save the key.',
    'errors.credentials.load_failed': 'Could not read the saved key.',
    'errors.profiles.invalid': 'The account name or type is not valid.',
    'errors.profiles.too_many':
        'The maximum number of accounts for this CLI is reached.',
    'errors.profiles.not_found': 'Account not found.',
    'errors.profiles.failed': 'Could not process the account.',
    'errors.settings.invalid': 'The settings are not valid.',
    'errors.settings.save_failed': 'Could not save the settings.',
    'errors.settings.load_failed': 'Could not read the saved settings.',
    'errors.settings.open_plans_folder_failed':
        'Could not open the folder. Check the path and make sure the folder exists inside the project.',
    'errors.settings.bad_plans_dir':
        'The plans folder must be a relative path inside the project.',
    'errors.activity.load_failed': 'Could not read the saved activity.',
    'errors.activity.save_failed':
        'Could not save the activity to the database.',
    'errors.activity.delete_failed': 'Could not delete the records.',
    'errors.activity.too_many_ids': 'Too many records at once (1000 at most).',
    'errors.chat_images.not_image': 'The file is not a picture.',
    'errors.chat_images.too_large': 'The picture is too large (8 MB at most).',
    'errors.chat_images.not_found': 'The picture is no longer saved.',
    'errors.plan_save.empty': 'There is no plan to save.',
    'errors.plan_save.bad_directory':
        'The plans folder must be a relative path inside the project.',
    'errors.storage.confirm_required': 'Confirm before deleting data.',
    'errors.storage.bad_kind': 'This kind of data cannot be cleaned up.',
    'errors.storage.read_failed': 'Could not measure the stored data.',
    'errors.storage.cleanup_failed': 'Could not clean up the data.',
    'errors.usage.unavailable': 'Could not read the AI statistics.',
    'errors.usage.invalid': 'The AI statistics data is not valid.',
    'speech_engine.label': 'Reading engine',
    'speech_engine.system': 'System',
    'speech_engine.vieneu': 'VieNeu-TTS (local)',
    'speech_engine.openai': 'OpenAI API',
    'speech_engine.hint':
        'System voices often cannot read Vietnamese. Choose VieNeu-TTS for local Vietnamese speech or OpenAI to read every language.',
    'speech_engine.openai_voice': 'OpenAI voice',
    'speech_engine.openai_api_key': 'OpenAI API key',
    'speech_engine.openai_key_saved': 'Saved key ending in {hint}',
    'speech_engine.openai_note':
        'The text you choose to read is sent to OpenAI. API usage may be billed to your OpenAI API account; a ChatGPT subscription does not include API credit.',
    'speech_engine.url': 'VieNeu-TTS server address',
    'speech_engine.check': 'Check connection',
    'speech_engine.checking': 'Checking…',
    'speech_engine.connected': 'Connected, {count} voices.',
    'speech_engine.not_connected': 'Could not reach the server.',
    'speech_engine.voice': 'VieNeu-TTS voice',
    'speech_engine.default_voice': 'Server default',
    'speech_engine.guide':
        'The app does not install or run VieNeu-TTS: you run the server on this machine with `uv sync` then `uv run python -m apps.openai_speech` (port 8000). Only loopback addresses (127.0.0.1, localhost, ::1) are accepted.',
    'speech_engine.license':
        'You install VieNeu-TTS yourself and are responsible for the license of the VieNeu model and voices.',
    'speech_engine.voice_hint':
        "A voice's region shows only when the server says it (a region/accent field or description); otherwise the app keeps the server's default voice.",
    'extensions_tab.title': 'Extensions',
    'extensions_tab.intro':
        'The app shares the language servers of the VS Code extensions already installed on this machine (read-only, no separate download); without one it uses the copy on PATH.',
    'extensions_tab.language': 'Language',
    'extensions_tab.server': 'Server',
    'extensions_tab.source_in_use': 'Source in use',
    'extensions_tab.state': 'State',
    'extensions_tab.enabled': 'On',
    'extensions_tab.not_installed': 'Not installed',
    'extensions_tab.origin_vscode': 'VS Code',
    'extensions_tab.origin_insiders': 'VS Code Insiders',
    'extensions_tab.origin_cursor': 'Cursor',
    'extensions_tab.origin_vscodium': 'VSCodium',
    'extensions_tab.origin_path': 'PATH',
    'extensions_tab.origin_download': 'Installed in the IDE',
    'extensions_tab.source_setting': 'Source',
    'extensions_tab.source_auto': 'Automatic',
    'extensions_tab.source_vscode': 'VS Code extension',
    'extensions_tab.source_path': 'PATH',
    'extensions_tab.source_download': 'Installed in the IDE',
    'extensions_tab.install': 'Install in the IDE',
    'extensions_tab.uninstall': 'Remove installed copy',
    'extensions_tab.installing': 'Installing…',
    'extensions_tab.install_hint':
        'Or press “Install in the IDE” to download {name} into the IDE own folder (needs Node.js and npm).',
    'extensions_tab.extension_root': 'Editor',
    'extensions_tab.root_any': 'Any',
    'extensions_tab.restart': 'Restart',
    'extensions_tab.stop': 'Stop',
    'extensions_tab.show_log': 'Show log',
    'extensions_tab.found': 'Found',
    'extensions_tab.none_found': 'No source found.',
    'extensions_tab.in_use': 'In use',
    'extensions_tab.log': 'Server log',
    'extensions_tab.log_empty': 'No log yet.',
    'extensions_tab.load_failed': 'Could not load the server list.',
    'extensions_tab.enable_title': 'Turn on {name}?',
    'extensions_tab.enable_warning':
        "A language server may run the project's own build scripts, proc-macros or MSBuild tasks on your machine. Turn it on only for projects you trust.",
    'extensions_tab.intelephense_license':
        'Intelephense has its own license terms from its author.',
    'extensions_tab.enable_action': 'Turn on',
    'extensions_tab.enable_server': 'Turn on {name}',
    'extensions_tab.state_missing': 'Not installed',
    'extensions_tab.state_stopped': 'Stopped',
    'extensions_tab.state_starting': 'Starting',
    'extensions_tab.state_running': 'Running',
    'extensions_tab.state_error': 'Error',
    'language_server.hint_install_extension':
        'Install the {name} extension in VS Code, then reopen this tab.',
    'language_server.hint_install_program':
        'Install {name} and make sure it runs from PATH.',
    'language_server.cannot_rename': 'Cannot rename at this position.',
    'language_server.rename_nothing': 'The server proposed no change.',
    'language_server.rename_title': 'Rename in several places?',
    'language_server.rename_description':
        'These files will be edited: {files}.',
    'language_server.rename_skipped':
        'Skipped (outside the project or blocked): {skipped}.',
    'language_server.rename_action': 'Rename',
    'language_server.external_definition':
        'The definition is outside the project: {path}',
    'errors.language_server.unknown_server':
        'That language server is not in the catalog.',
    'errors.language_server.invalid': 'The source or editor is not valid.',
    'errors.language_server.load_failed':
        'Could not read the language server settings.',
    'errors.language_server.save_failed':
        'Could not save the language server settings.',
    'errors.language_server.disabled': 'The server is not turned on.',
    'errors.language_server.not_installed':
        'No usable server was found to run.',
    'errors.language_server.node_missing':
        'Node.js was not found (Intelephense needs it).',
    'errors.language_server.not_installable':
        'The IDE cannot install this server.',
    'errors.language_server.npm_missing': 'npm was not found next to Node.js.',
    'errors.language_server.install_failed':
        'Install failed. Check the network and try again.',
    'errors.language_server.install_timeout':
        'The install took too long and was stopped.',
    'errors.language_server.start_failed': 'The server could not be started.',
    'errors.language_server.too_many':
        'The limit of 8 servers running at once is reached.',
    'errors.language_server.not_running': 'The server is not running.',
    'errors.language_server.not_open': 'The file is not open with the server.',
    'errors.language_server.out_of_sync':
        'The file text is out of step with the server.',
    'errors.language_server.too_large':
        'The file or data is too large for the server.',
    'errors.language_server.timeout': 'The server answered too slowly.',
    'errors.language_server.cancelled': 'The request was cancelled.',
    'errors.language_server.request_failed':
        'The server reported an error for the request.',
    'errors.language_server.unsupported':
        'The server does not support this action.',
    'errors.language_server.bad_request':
        'The request sent to the server is not valid.',
    'errors.language_server.bad_message':
        'The server sent data in a wrong format.',
    'errors.language_server.bad_header':
        'The server sent a wrong message header.',
    'errors.language_server.message_too_large':
        'The server sent a message that is too large.',
    'errors.language_server.closed': 'The server closed the connection.',
    'errors.language_server.encoding_unsupported':
        'The server does not use the UTF-16 encoding the app needs.',
    'errors.language_server.crashed':
        'The server kept failing and was stopped. Restart it.',
    'errors.language_server.extension_changed':
        'The server file changed (the extension was just updated). Restart it.',
    'errors.language_server.unavailable':
        'The language server service is temporarily unavailable.',
    'errors.language_server.obsolete': 'This version is too old.',
    'errors.language_server.platform_mismatch':
        'This build is not for the current operating system.',
    'errors.language_server.symlink_outside':
        'The file is a link pointing outside the extension folder.',
    'errors.language_server.bad_manifest':
        'The extension information could not be read.',
    'errors.language_server.not_executable': 'The server file cannot be run.',
    'errors.language_server.version_check_failed':
        'The server version could not be checked.',
    'errors.language_server.path_name_rejected':
        'The file name found on PATH is not accepted.',
    'voice_quality.premium': 'Best quality',
    'voice_quality.enhanced': 'High quality',
    'voice_quality.natural': 'Natural',
    'voice_quality.download_hint':
        'Standard voices sound robotic. Download an Enhanced/Premium Vietnamese voice: System Settings → Accessibility → Spoken Content → System Voice → Manage Voices.',
    'settings_dialog.group_ai': 'AI',
    'settings_dialog.chat': 'Chat',
    'settings_dialog.chat_description':
        'Choose the default AI and personalize your assistant and its voice.',
    'settings_dialog.appearance': 'Appearance',
    'settings_dialog.appearance_description':
        'Customize how Codexis IDE and its code editor look on your device.',
    'settings_dialog.files': 'Files & Folders',
    'settings_dialog.files_description':
        'Choose where to save plans and when to show storage warnings.',
    'settings_dialog.terminal': 'Terminal',
    'settings_dialog.terminal_description':
        'How text looks in the terminal panels.',
    'settings_dialog.version_control': 'Version Control',
    'settings_dialog.version_control_description': 'How new chats use Git.',
    'settings_dialog.extensions_description':
        'Language servers shared from the editors installed on this machine.',
    'settings_dialog.accounts': 'Accounts',
    'settings_dialog.accounts_description':
        'Sign in to the AI tools and GitHub, and connect a phone.',
    'settings_dialog.skills_description':
        'Skills of the open project and this machine (read-only).',
    'settings_dialog.agents_description':
        'Agents of the open project and this machine (read-only).',
    'settings_dialog.mcp_description':
        'MCP servers the AI tools can use (read-only).',
    'settings_dialog.rules_description':
        'Rules files given to the AI (read-only).',
    'settings_dialog.hooks_description':
        'Hooks that run on AI events (read-only).',
    'settings_layout.decrease': 'Decrease',
    'settings_layout.increase': 'Increase',
    'appearance_tab.theme': 'Theme',
    'appearance_tab.theme_hint': 'Choose a color theme for the IDE.',
    'appearance_tab.custom_themes': 'Custom themes',
    'appearance_tab.custom_themes_hint':
        'Download the starter JSON, edit its colors, then import it.',
    'appearance_tab.imported_themes': 'Imported themes',
    'appearance_tab.remove_theme': 'Remove {name}',
    'appearance_tab.download_starter': 'Download starter',
    'appearance_tab.import': 'Import',
    'appearance_tab.starter_saved': 'Starter theme saved.',
    'appearance_tab.theme_imported':
        'Imported "{name}". Choose it under Theme.',
    'appearance_tab.markdown_style': 'Markdown style',
    'appearance_tab.markdown_style_hint':
        'Choose how Markdown is shown in chat answers and file previews.',
    'appearance_tab.markdown_github': 'GitHub (Default)',
    'appearance_tab.markdown_compact': 'Compact',
    'appearance_tab.markdown_document': 'Document',
    'editor_typography.heading': 'Typography',
    'editor_typography.title': 'Editor typography',
    'editor_typography.hint':
        'Configure the font and text rendering for the code editor.',
    'editor_typography.preview': 'Code preview (Rust)',
    'editor_typography.font_family': 'Font family',
    'editor_typography.font_system': 'System monospace',
    'editor_typography.font_size': 'Font size',
    'editor_typography.line_height': 'Line height',
    'editor_typography.letter_spacing': 'Letter spacing',
    'editor_typography.font_weight': 'Font weight',
    'editor_typography.weight_light': 'Light',
    'editor_typography.weight_regular': 'Regular',
    'editor_typography.weight_medium': 'Medium',
    'editor_typography.weight_semibold': 'Semibold',
    'editor_typography.weight_bold': 'Bold',
    'editor_typography.ligatures': 'Ligatures',
    'editor_typography.ligatures_hint':
        'Use programming ligatures (e.g. ->, =>, !=).',
    'model_pricing.title': 'Model pricing',
    'model_pricing.hint':
        "Public API prices in USD per million tokens, used by the statistics to estimate costs (reference values as of 2026-12-01; check them against the providers' price pages).",
    'model_pricing.reset': 'Reset to defaults',
    'model_pricing.family': 'Model family',
    'model_pricing.input': 'Input',
    'model_pricing.output': 'Output',
    'model_pricing.cache_write': 'Cache write',
    'model_pricing.cache_read': 'Cache read',
    'usage_tab.range': 'Time range',
    'usage_tab.range_all': 'All',
    'usage_tab.no_usage_in_range':
        'No chat turns were recorded in this period. Try a longer range.',
    'usage_tab.change_vs_previous': '{change} vs. previous {days} days',
    'usage_tab.model_usage': 'Model usage',
    'usage_tab.model': 'Model',
    'usage_tab.share': 'Share',
    'usage_tab.cli_default_model': 'CLI default',
    'errors.custom_themes.too_large':
        'The theme file is too large (64 KB at most).',
    'errors.custom_themes.not_json':
        'The file is not a theme JSON (name, appearance and colors only).',
    'errors.custom_themes.bad_name':
        'The theme needs a name of 1 to 60 characters.',
    'errors.custom_themes.bad_appearance':
        '"appearance" must be "light" or "dark".',
    'errors.custom_themes.no_colors': 'The theme sets no colors.',
    'errors.custom_themes.unknown_token':
        'The theme sets a color name the app does not use. Start from the starter file.',
    'errors.custom_themes.bad_color':
        'A color value is not valid (use #hex, rgb(), hsl() or oklch()).',
    'errors.custom_themes.too_many':
        'The limit of 50 imported themes is reached.',
    'errors.custom_themes.bad_id': 'The theme id is not valid.',
    'errors.custom_themes.not_found': 'The theme was already removed.',
    'errors.custom_themes.read_failed': 'Could not read the theme file.',
    'errors.custom_themes.save_failed': 'Could not save the theme file.',
    'connections.title': 'Connections',
    'connections.hint':
        'Each connection is one account and is loaded only into the AIs you check, from the next message. Saved at once, without editing your CLI configuration. Tokens are stored unencrypted in the app data file (readable only by your machine account) and reach the CLI through an environment variable, so commands the AI runs in that turn can read them too. Browser sign-ins are kept by the CLI, separately for each CLI and CLI account. Antigravity and OpenClaw cannot load connections yet.',
    'connections.add': 'Add a connection',
    'connections.service': 'Service',
    'connections.label': 'Label',
    'connections.account': 'Email or workspace (optional)',
    'connections.client_id': 'OAuth client ID',
    'connections.client_secret': 'OAuth client secret',
    'connections.token': 'Access token',
    'connections.token_optional': 'Token / API key (optional)',
    'connections.products': 'Products (each one signs in once)',
    'connections.load_in': 'Load in',
    'connections.google_setup':
        'Google needs your own OAuth client: create a Web application client in Google Cloud, enable the MCP API of each product and add the redirect URI {url}. Only Claude and Ollama can use it.',
    'connections.slack_setup':
        'Slack needs your own Slack app (with MCP enabled): add the redirect URL {url}, then enter its client ID and secret. Only Claude and Ollama can use it.',
    'connections.duplicate_secret':
        'This token is already used by the connection “{label}”.',
    'connections.duplicate_account':
        'This account is already added as the connection “{label}”.',
    'connections.duplicate_label':
        'This service already has a connection labelled “{label}”.',
    'connections.add_anyway': 'Add anyway',
    'connections.token_saved': 'Token saved',
    'connections.sign_in': 'Sign in for {target}',
    'connections.sign_in_again': 'Sign in again for {target}',
    'connections.waiting':
        'Waiting for the sign-in in your browser. To use another account, switch accounts on that page.',
    'connections.cancel': 'Cancel',
    'connections.keep': 'Keep',
    'connections.remove_title': 'Remove the connection {name}?',
    'connections.remove_text':
        'The saved token is deleted and the CLIs signed in from this app are signed out. Revoke the access you granted on the service’s own site.',
    'connections.sign_out_failed':
        'The connection was removed, but a CLI could not be signed out. Revoke the access on the service’s own site.',
    'connections.product_gmail': 'Gmail',
    'connections.product_drive': 'Drive',
    'connections.product_calendar': 'Calendar',
    'connections.product_docs': 'Docs',
    'connections.product_sheets': 'Sheets',
    'connections.product_slides': 'Slides',
    'connections.product_chat': 'Chat',
    'connections.product_tasks': 'Tasks',
    'connections.product_people': 'People',
    'errors.connections.invalid': 'The connection details are not valid.',
    'errors.connections.too_many':
        'The maximum number of connections (20) is reached.',
    'errors.connections.not_found': 'The connection was not found.',
    'errors.connections.failed': 'Could not handle the connection.',
    'errors.connections.unsupported': 'This AI cannot use that connection.',
    'errors.connections.cli_missing':
        'The CLI needed to sign in is not installed.',
    'errors.connections.sign_in_busy': 'Another sign-in is in progress.',
    'errors.connections.sign_in_failed': 'The sign-in did not succeed.',
    'errors.connections.sign_in_cancelled': 'The sign-in was cancelled.',
};
