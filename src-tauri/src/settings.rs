//! Chat settings: assistant avatar and names, custom instructions, advanced options.
//!
//! Kept as one JSON row (`settings.key = 'chat'`) in the IDE's SQLite file. The avatar is a small image data URL inside that row.

use crate::cli::CliKind;
use crate::speech;
use crate::sql;
use crate::validation;
use crate::{db, migrations};
use rusqlite::Connection;
use sea_query::Value;
use serde::{Deserialize, Serialize};
use std::fmt;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Manager, State};

const KEY: &str = "chat";
const MAX_NAME_CHARS: usize = 60;
const MAX_INSTRUCTIONS_CHARS: usize = 8000;
const MAX_VOICE_CHARS: usize = 200;
const MAX_URL_CHARS: usize = 200;
/// Largest `storageWarnMultiplier`.
pub const MAX_WARN_MULTIPLIER: u32 = 100;
/// Smallest and largest supported terminal font size in points.
pub const MIN_TERMINAL_FONT_SIZE: u32 = 10;
pub const MAX_TERMINAL_FONT_SIZE: u32 = 24;
/// Smallest, largest and default code editor font size in pixels.
pub const MIN_EDITOR_FONT_SIZE: u32 = 10;
pub const MAX_EDITOR_FONT_SIZE: u32 = 32;
pub const DEFAULT_EDITOR_FONT_SIZE: u32 = 13;
/// Smallest, largest and default code editor line height, as a multiple of the font size (13 px × 1.6 rounds to the 21 px the editor always used).
pub const MIN_EDITOR_LINE_HEIGHT: f64 = 1.0;
pub const MAX_EDITOR_LINE_HEIGHT: f64 = 2.5;
pub const DEFAULT_EDITOR_LINE_HEIGHT: f64 = 1.6;
/// Smallest and largest code editor letter spacing in pixels.
pub const MIN_EDITOR_LETTER_SPACING: f64 = -1.0;
pub const MAX_EDITOR_LETTER_SPACING: f64 = 5.0;
pub const DEFAULT_EDITOR_FONT_WEIGHT: u32 = 400;
/// Font families of the code editor; empty = `system` (the system monospace font).
const EDITOR_FONT_FAMILIES: [&str; 9] = [
    "",
    "system",
    "jetbrains-mono",
    "fira-code",
    "cascadia-code",
    "open-mono",
    "sf-mono",
    "menlo",
    "consolas",
];
const EDITOR_FONT_WEIGHTS: [u32; 5] = [300, 400, 500, 600, 700];
/// How Markdown is shown; empty = `github`.
const MARKDOWN_STYLES: [&str; 4] = ["", "github", "compact", "document"];
/// Slowest and fastest reading speed, in percent.
pub const MIN_VOICE_RATE: u32 = 80;
pub const MAX_VOICE_RATE: u32 = 125;
/// Largest avatar data URL (the front end shrinks the picture first).
pub const MAX_AVATAR_BYTES: usize = validation::MAX_AVATAR_DATA_URL_BYTES;
/// Subscription plans a CLI can be marked with; empty = not chosen. Only shown in the statistics, never sent anywhere.
const CLAUDE_PLANS: [&str; 5] = ["", "free", "pro", "max5", "max20"];
const CODEX_PLANS: [&str; 4] = ["", "free", "plus", "pro"];
/// Largest price per million tokens accepted for a model family, in USD.
pub const MAX_PRICE_PER_MILLION: f64 = 10_000.0;
/// Reference API prices per million tokens in USD (input, output, cache write, cache read), as published by Anthropic, OpenAI and Google and last checked on 2026-12-01 (Gemini at the up-to-200K-token prompt tier).
/// Only used to estimate what the logged tokens would cost at API rates; the person can edit them. Keep in step with `src/lib/model-pricing.ts`.
const DEFAULT_MODEL_PRICES: [(&str, f64, f64, f64, f64); 18] = [
    ("claude-opus", 5.0, 25.0, 6.25, 0.5),
    ("claude-opus-legacy", 15.0, 75.0, 18.75, 1.5),
    ("claude-sonnet", 3.0, 15.0, 3.75, 0.3),
    ("claude-haiku", 1.0, 5.0, 1.25, 0.1),
    ("claude-haiku-legacy", 0.8, 4.0, 1.0, 0.08),
    ("gpt-5", 1.25, 10.0, 1.25, 0.125),
    ("gpt-5-mini", 0.25, 2.0, 0.25, 0.025),
    ("gpt-5-nano", 0.05, 0.4, 0.05, 0.005),
    ("gpt-4.1", 2.0, 8.0, 2.0, 0.5),
    ("gpt-4o", 2.5, 10.0, 2.5, 1.25),
    ("gpt-4o-mini", 0.15, 0.6, 0.15, 0.075),
    ("o3", 2.0, 8.0, 2.0, 0.5),
    ("o4-mini", 1.1, 4.4, 1.1, 0.275),
    ("o1", 15.0, 60.0, 15.0, 7.5),
    ("gemini-3-pro", 2.0, 12.0, 2.0, 0.2),
    ("gemini-2.5-pro", 1.25, 10.0, 1.25, 0.31),
    ("gemini-2.5-flash", 0.3, 2.5, 0.3, 0.075),
    ("gemini-2.5-flash-lite", 0.1, 0.4, 0.1, 0.025),
];

/// API price of one model family, in USD per million tokens.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPrice {
    pub family: String,
    pub input: f64,
    pub output: f64,
    pub cache_write: f64,
    pub cache_read: f64,
}

impl ModelPrice {
    fn prices_valid(&self) -> bool {
        [self.input, self.output, self.cache_write, self.cache_read]
            .into_iter()
            .all(|price| price.is_finite() && (0.0..=MAX_PRICE_PER_MILLION).contains(&price))
    }
}

/// The built-in price table, one row per known model family.
pub fn default_model_prices() -> Vec<ModelPrice> {
    DEFAULT_MODEL_PRICES
        .iter()
        .map(
            |&(family, input, output, cache_write, cache_read)| ModelPrice {
                family: family.to_string(),
                input,
                output,
                cache_write,
                cache_read,
            },
        )
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettingsError {
    Invalid,
    /// A field failed a shared rule; carries its `validation.*` key.
    Rejected(&'static str),
    SaveFailed,
    LoadFailed,
}

impl SettingsError {
    /// Fixed user-facing text.
    pub fn message(self) -> &'static str {
        match self {
            Self::Invalid => "settings.invalid",
            Self::Rejected(key) => key,
            Self::SaveFailed => "settings.save_failed",
            Self::LoadFailed => "settings.load_failed",
        }
    }
}

impl fmt::Display for SettingsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for SettingsError {}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ChatSettings {
    /// Data URL of the assistant's picture; empty = default avatar.
    pub avatar: String,
    /// What the AI calls the person; empty = no name.
    pub user_name: String,
    pub assistant_name: String,
    /// Name of the device voice that reads answers; empty = system default.
    pub voice: String,
    pub custom_instructions: String,
    /// `claude`, `codex` or empty (ask each time).
    pub default_cli: String,
    pub claude_model: String,
    pub codex_model: String,
    /// Subscription plan of each CLI, shown in the statistics; empty = not chosen.
    pub claude_plan: String,
    pub codex_plan: String,
    /// When a CLI runs out of its allowance, the chat moves on to the next one in `fallback_order`.
    pub fallback_enabled: bool,
    /// CLIs (`claude`, `codex`) in the order they are tried.
    pub fallback_order: Vec<String>,
    /// Language of the interface: `vi`, `en` or empty (not chosen yet).
    pub language: String,
    /// Look of the interface: `system`, `light`, `dark` or empty (follow the system).
    pub appearance: String,
    /// Colors of the code in the editor: `auto` (follow the interface), `light`, `dark` or empty (auto); the two `-colorblind` schemes avoid red/green pairs.
    pub code_colors: String,
    /// Who reads answers aloud: `system` (the device voice), `vieneu` (a local VieNeu-TTS server) or empty (system).
    pub voice_engine: String,
    /// Loopback `http://` address of the VieNeu-TTS server; empty = `http://127.0.0.1:8000`.
    pub vieneu_url: String,
    /// VieNeu-TTS voice id; empty = the server's default.
    pub vieneu_voice: String,
    /// Reading speed in percent (80 to 125); 0 = not chosen (100).
    pub voice_rate: u32,
    /// Plans the AI writes in the chat are also saved as files in the project (`plans_dir`); off by default, nothing is written to the project folder otherwise.
    pub save_plans_to_project: bool,
    /// Folder of the saved plans, relative to the project and inside it; empty = `docs/plans`.
    pub plans_dir: String,
    /// Warn when the data of the IDE (logs, pictures, plans, history) grows big; on by default.
    pub storage_warnings: bool,
    /// The warning limits are multiplied by this (1 to 100); 0 = not chosen (1).
    pub storage_warn_multiplier: u32,
    /// Terminal font size in points; defaults to 12.
    pub terminal_font_size: u32,
    /// Open new chats in a Git worktree by default.
    pub default_worktree: bool,
    /// Font family of the code editor: one of `EDITOR_FONT_FAMILIES`; empty = the system monospace font.
    pub editor_font_family: String,
    /// Code editor font size in pixels (10 to 32).
    pub editor_font_size: u32,
    /// Code editor line height as a multiple of the font size (1.0 to 2.5).
    pub editor_line_height: f64,
    /// Code editor letter spacing in pixels (-1.0 to 5.0).
    pub editor_letter_spacing: f64,
    /// Code editor font weight: 300, 400, 500, 600 or 700.
    pub editor_font_weight: u32,
    /// Programming ligatures (`->`, `=>`, `!=`) in the code editor.
    pub editor_ligatures: bool,
    /// How Markdown is shown: `github`, `compact`, `document` or empty (github).
    pub markdown_style: String,
    /// Id of the imported color theme in use; empty = none.
    pub custom_theme: String,
    /// API prices of the model families, used to estimate the cost of the logged tokens; the built-in table by default.
    pub model_prices: Vec<ModelPrice>,
    /// Show the Claude and Codex limit rings in the sidebar; on by default.
    pub show_quota_rings: bool,
    /// Chat turns of the Claude CLI may use the Playwright MCP server (a browser); off by default.
    pub claude_playwright_mcp: bool,
    /// Chat turns of the Claude CLI may read project information through the IDE MCP server; off by default.
    pub claude_ide_mcp: bool,
    /// Chat turns of the Antigravity CLI may delegate work to subagents; on by default.
    pub antigravity_subagents: bool,
}

impl Default for ChatSettings {
    fn default() -> Self {
        Self {
            avatar: String::new(),
            user_name: String::new(),
            assistant_name: String::new(),
            voice: String::new(),
            custom_instructions: String::new(),
            default_cli: String::new(),
            claude_model: String::new(),
            codex_model: String::new(),
            claude_plan: String::new(),
            codex_plan: String::new(),
            fallback_enabled: false,
            fallback_order: Vec::new(),
            language: String::new(),
            appearance: String::new(),
            code_colors: String::new(),
            voice_engine: String::new(),
            vieneu_url: String::new(),
            vieneu_voice: String::new(),
            voice_rate: 0,
            save_plans_to_project: false,
            plans_dir: String::new(),
            storage_warnings: true,
            storage_warn_multiplier: 0,
            terminal_font_size: 12,
            default_worktree: false,
            editor_font_family: String::new(),
            editor_font_size: DEFAULT_EDITOR_FONT_SIZE,
            editor_line_height: DEFAULT_EDITOR_LINE_HEIGHT,
            editor_letter_spacing: 0.0,
            editor_font_weight: DEFAULT_EDITOR_FONT_WEIGHT,
            editor_ligatures: false,
            markdown_style: String::new(),
            custom_theme: String::new(),
            model_prices: default_model_prices(),
            show_quota_rings: true,
            claude_playwright_mcp: false,
            claude_ide_mcp: false,
            antigravity_subagents: true,
        }
    }
}

impl ChatSettings {
    /// The folder plans are saved to: `plans_dir`, or `docs/plans` when it is empty.
    pub fn effective_plans_dir(&self) -> String {
        crate::plans::project::checked_plans_dir(&self.plans_dir)
            .unwrap_or_else(|| crate::plans::project::DEFAULT_PLANS_DIR.to_string())
    }

    /// The factor of the storage warning limits (at least 1).
    pub fn effective_warn_multiplier(&self) -> u32 {
        self.storage_warn_multiplier.max(1)
    }

    fn plans_dir_valid(dir: &str) -> bool {
        crate::plans::project::checked_plans_dir(dir).is_some()
    }

    fn multiplier_valid(multiplier: u32) -> bool {
        multiplier <= MAX_WARN_MULTIPLIER
    }

    fn terminal_font_size_valid(font_size: u32) -> bool {
        (MIN_TERMINAL_FONT_SIZE..=MAX_TERMINAL_FONT_SIZE).contains(&font_size)
    }

    fn editor_font_size_valid(font_size: u32) -> bool {
        (MIN_EDITOR_FONT_SIZE..=MAX_EDITOR_FONT_SIZE).contains(&font_size)
    }

    fn editor_line_height_valid(line_height: f64) -> bool {
        line_height.is_finite()
            && (MIN_EDITOR_LINE_HEIGHT..=MAX_EDITOR_LINE_HEIGHT).contains(&line_height)
    }

    fn editor_letter_spacing_valid(letter_spacing: f64) -> bool {
        letter_spacing.is_finite()
            && (MIN_EDITOR_LETTER_SPACING..=MAX_EDITOR_LETTER_SPACING).contains(&letter_spacing)
    }

    fn editor_valid(&self) -> bool {
        EDITOR_FONT_FAMILIES.contains(&self.editor_font_family.as_str())
            && Self::editor_font_size_valid(self.editor_font_size)
            && Self::editor_line_height_valid(self.editor_line_height)
            && Self::editor_letter_spacing_valid(self.editor_letter_spacing)
            && EDITOR_FONT_WEIGHTS.contains(&self.editor_font_weight)
    }

    /// Known families, each at most once, with finite prices from 0 to `MAX_PRICE_PER_MILLION`.
    fn model_prices_valid(prices: &[ModelPrice]) -> bool {
        prices.iter().enumerate().all(|(index, price)| {
            DEFAULT_MODEL_PRICES
                .iter()
                .any(|(family, ..)| *family == price.family)
                && !prices[..index]
                    .iter()
                    .any(|earlier| earlier.family == price.family)
                && price.prices_valid()
        })
    }

    /// The full table in the built-in order: a saved valid row is kept, a missing or broken one gets the built-in price.
    fn sanitized_model_prices(prices: &[ModelPrice]) -> Vec<ModelPrice> {
        default_model_prices()
            .into_iter()
            .map(|default| {
                prices
                    .iter()
                    .find(|price| price.family == default.family && price.prices_valid())
                    .cloned()
                    .unwrap_or(default)
            })
            .collect()
    }

    fn custom_theme_valid(id: &str) -> bool {
        id.is_empty() || crate::custom_themes::is_theme_id(id)
    }

    fn validate(&self) -> Result<(), SettingsError> {
        validation::avatar(&self.avatar)
            .map_err(|error| SettingsError::Rejected(rule_key(&error)))?;

        for text in [
            &self.user_name,
            &self.assistant_name,
            &self.voice,
            &self.vieneu_url,
            &self.vieneu_voice,
        ] {
            validation::plain_text(text)
                .map_err(|error| SettingsError::Rejected(rule_key(&error)))?;
        }

        validation::multiline_text(&self.custom_instructions)
            .map_err(|error| SettingsError::Rejected(rule_key(&error)))?;

        for model in [&self.claude_model, &self.codex_model] {
            if !model.is_empty() {
                validation::valid_model(model)
                    .map_err(|error| SettingsError::Rejected(rule_key(&error)))?;
            }
        }

        if !Self::plans_dir_valid(&self.plans_dir) {
            return Err(SettingsError::Rejected("settings.bad_plans_dir"));
        }

        if self.options_valid() {
            Ok(())
        } else {
            Err(SettingsError::Invalid)
        }
    }

    /// The choice fields and the lengths of the text fields.
    fn options_valid(&self) -> bool {
        let cli_ok = Self::cli_valid(&self.default_cli);
        let language_ok = Self::language_valid(&self.language);
        let theme_ok =
            Self::appearance_valid(&self.appearance) && Self::code_colors_valid(&self.code_colors);
        let plans_ok = CLAUDE_PLANS.contains(&self.claude_plan.as_str())
            && CODEX_PLANS.contains(&self.codex_plan.as_str());
        let order_ok = Self::order_valid(&self.fallback_order);
        let lengths_ok = self.user_name.chars().count() <= MAX_NAME_CHARS
            && self.assistant_name.chars().count() <= MAX_NAME_CHARS
            && self.voice.chars().count() <= MAX_VOICE_CHARS
            && self.custom_instructions.chars().count() <= MAX_INSTRUCTIONS_CHARS;

        let speech_ok = Self::speech_valid(&self.voice_engine, &self.vieneu_url)
            && Self::rate_valid(self.voice_rate)
            && self.vieneu_voice.chars().count() <= MAX_VOICE_CHARS;

        let storage_ok = Self::plans_dir_valid(&self.plans_dir)
            && Self::multiplier_valid(self.storage_warn_multiplier);
        let terminal_font_size_ok = Self::terminal_font_size_valid(self.terminal_font_size);
        let display_ok = self.editor_valid()
            && MARKDOWN_STYLES.contains(&self.markdown_style.as_str())
            && Self::custom_theme_valid(&self.custom_theme)
            && Self::model_prices_valid(&self.model_prices);

        cli_ok
            && language_ok
            && theme_ok
            && plans_ok
            && order_ok
            && lengths_ok
            && speech_ok
            && storage_ok
            && terminal_font_size_ok
            && display_ok
    }

    fn rate_valid(rate: u32) -> bool {
        rate == 0 || (MIN_VOICE_RATE..=MAX_VOICE_RATE).contains(&rate)
    }

    fn speech_valid(engine: &str, url: &str) -> bool {
        matches!(engine, "" | "system" | "vieneu")
            && url.chars().count() <= MAX_URL_CHARS
            && (url.is_empty() || speech::is_loopback_url(url))
    }

    fn cli_valid(cli: &str) -> bool {
        cli.is_empty() || CliKind::parse_agent(cli).is_some()
    }

    fn language_valid(language: &str) -> bool {
        matches!(language, "" | "vi" | "en")
    }

    fn appearance_valid(appearance: &str) -> bool {
        matches!(appearance, "" | "system" | "light" | "dark")
    }

    fn code_colors_valid(code_colors: &str) -> bool {
        matches!(
            code_colors,
            "" | "auto" | "light" | "dark" | "light-colorblind" | "dark-colorblind"
        )
    }

    fn order_valid(order: &[String]) -> bool {
        order.len() <= 2
            && order.iter().enumerate().all(|(index, cli)| {
                CliKind::parse_agent(cli).is_some() && !order[..index].contains(cli)
            })
    }

    /// Settings read from the database: every field that no longer passes its rule falls back to the default, the rest is kept.
    fn sanitized(mut self) -> Self {
        let defaults = Self::default();
        let text_ok = |text: &str, max: usize| {
            text.chars().count() <= max && validation::plain_text(text).is_ok()
        };

        if validation::avatar(&self.avatar).is_err() {
            self.avatar = defaults.avatar.clone();
        }
        for (text, max) in [
            (&mut self.user_name, MAX_NAME_CHARS),
            (&mut self.assistant_name, MAX_NAME_CHARS),
            (&mut self.voice, MAX_VOICE_CHARS),
            (&mut self.vieneu_voice, MAX_VOICE_CHARS),
        ] {
            if !text_ok(text, max) {
                text.clear();
            }
        }
        if self.custom_instructions.chars().count() > MAX_INSTRUCTIONS_CHARS
            || validation::multiline_text(&self.custom_instructions).is_err()
        {
            self.custom_instructions.clear();
        }
        for model in [&mut self.claude_model, &mut self.codex_model] {
            if !model.is_empty() && validation::valid_model(model).is_err() {
                model.clear();
            }
        }
        if !Self::cli_valid(&self.default_cli) {
            self.default_cli.clear();
        }
        if !CLAUDE_PLANS.contains(&self.claude_plan.as_str()) {
            self.claude_plan.clear();
        }
        if !CODEX_PLANS.contains(&self.codex_plan.as_str()) {
            self.codex_plan.clear();
        }
        if !Self::order_valid(&self.fallback_order) {
            self.fallback_order = defaults.fallback_order;
        }
        if !Self::language_valid(&self.language) {
            self.language.clear();
        }
        if !Self::appearance_valid(&self.appearance) {
            self.appearance.clear();
        }
        if !Self::code_colors_valid(&self.code_colors) {
            self.code_colors.clear();
        }
        if !Self::rate_valid(self.voice_rate) {
            self.voice_rate = 0;
        }
        if !Self::plans_dir_valid(&self.plans_dir) {
            self.plans_dir.clear();
        }
        if !Self::multiplier_valid(self.storage_warn_multiplier) {
            self.storage_warn_multiplier = 0;
        }
        if !Self::terminal_font_size_valid(self.terminal_font_size) {
            self.terminal_font_size = defaults.terminal_font_size;
        }
        if !EDITOR_FONT_FAMILIES.contains(&self.editor_font_family.as_str()) {
            self.editor_font_family.clear();
        }
        if !Self::editor_font_size_valid(self.editor_font_size) {
            self.editor_font_size = defaults.editor_font_size;
        }
        if !Self::editor_line_height_valid(self.editor_line_height) {
            self.editor_line_height = defaults.editor_line_height;
        }
        if !Self::editor_letter_spacing_valid(self.editor_letter_spacing) {
            self.editor_letter_spacing = defaults.editor_letter_spacing;
        }
        if !EDITOR_FONT_WEIGHTS.contains(&self.editor_font_weight) {
            self.editor_font_weight = defaults.editor_font_weight;
        }
        if !MARKDOWN_STYLES.contains(&self.markdown_style.as_str()) {
            self.markdown_style.clear();
        }
        if !Self::custom_theme_valid(&self.custom_theme) {
            self.custom_theme.clear();
        }
        if !Self::speech_valid("", &self.vieneu_url) {
            self.vieneu_url.clear();
        }
        if !Self::speech_valid(&self.voice_engine, "") {
            self.voice_engine.clear();
        }
        self.model_prices = Self::sanitized_model_prices(&self.model_prices);

        self
    }
}

fn rule_key(error: &validation::ValidationError) -> &'static str {
    match error.key() {
        validation::KEY_TOO_LONG => validation::KEY_TOO_LONG,
        validation::KEY_BAD_AVATAR => validation::KEY_BAD_AVATAR,
        validation::KEY_BAD_MODEL => validation::KEY_BAD_MODEL,
        _ => validation::KEY_CONTROL_CHAR,
    }
}

pub struct SettingsStore {
    connection: Mutex<Connection>,
}

impl SettingsStore {
    fn new(connection: Connection) -> Result<Self, rusqlite::Error> {
        connection.execute_batch(migrations::CREATE_SETTINGS_TABLE)?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    /// Saved settings, or the defaults when nothing was saved yet.
    ///
    /// # Errors
    /// Fails when the row cannot be read or is not valid JSON.
    pub fn get(&self) -> Result<ChatSettings, SettingsError> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| SettingsError::LoadFailed)?;
        Self::read(&connection)
    }

    fn read(connection: &Connection) -> Result<ChatSettings, SettingsError> {
        let value: Option<String> =
            sql::find_by_key(connection, "settings", &["value"], "key", KEY, |row| {
                row.get(0)
            })
            .map_err(|_| SettingsError::LoadFailed)?;

        value.map_or_else(
            || Ok(ChatSettings::default()),
            |json| {
                serde_json::from_str::<ChatSettings>(&json)
                    .map(ChatSettings::sanitized)
                    .map_err(|_| SettingsError::LoadFailed)
            },
        )
    }

    /// Validates and replaces the saved settings.
    ///
    /// # Errors
    /// Fails on invalid values or when the row cannot be written.
    pub fn save(&self, settings: &ChatSettings) -> Result<(), SettingsError> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| SettingsError::SaveFailed)?;
        Self::write(&connection, settings)
    }

    /// Read the latest preferences and change only the unavailable default under one lock.
    pub(crate) fn resolve_default_cli(
        &self,
        fallback: Option<&str>,
    ) -> Result<(String, bool), SettingsError> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| SettingsError::LoadFailed)?;
        let mut settings = Self::read(&connection)?;
        let current = match settings.default_cli.as_str() {
            "" => "claude",
            cli => cli,
        };
        if let Some(next) =
            fallback.filter(|next| *next != current && matches!(current, "claude" | "codex"))
        {
            settings.default_cli = next.to_owned();
            Self::write(&connection, &settings)?;
            return Ok((settings.default_cli, true));
        }
        Ok((current.to_owned(), false))
    }

    fn write(connection: &Connection, settings: &ChatSettings) -> Result<(), SettingsError> {
        settings.validate()?;
        let json = serde_json::to_string(settings).map_err(|_| SettingsError::SaveFailed)?;

        sql::upsert(
            connection,
            "settings",
            &["key"],
            vec![("key", Value::from(KEY)), ("value", Value::from(json))],
        )
        .map_err(|_| SettingsError::SaveFailed)?;

        Ok(())
    }
}

/// Called once at start-up with the database path: create the module's own tables and `app.manage(...)` its state here.
///
/// # Errors
/// Fails when the module cannot be set up.
pub fn setup(app: &tauri::App, database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let connection = db::open_or_in_memory(database, "settings");

    app.manage(SettingsStore::new(connection)?);

    Ok(())
}

#[tauri::command]
pub fn settings_get(store: State<SettingsStore>) -> Result<ChatSettings, String> {
    store.get().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn settings_save(
    store: State<SettingsStore>,
    settings: ChatSettings,
) -> Result<ChatSettings, String> {
    store.save(&settings).map_err(|error| error.to_string())?;

    Ok(settings)
}
