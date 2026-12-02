//! Custom color themes imported from a JSON file.
//!
//! A theme overrides the interface's CSS variables (the tokens of `src/css/app.css`) on top of its light or dark base.
//! Each imported theme is validated, then kept as `<id>.json` in the `custom-themes` folder of the app data; the id is
//! derived from the content, so importing the same file twice keeps one copy.

use crate::validation;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fmt;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Folder of the imported themes, inside the app data folder.
pub const THEMES_DIR: &str = "custom-themes";
/// Largest theme file accepted, in bytes.
pub const MAX_THEME_FILE_BYTES: u64 = 64 * 1024;
/// Most themes kept at once.
pub const MAX_THEMES: usize = 50;
/// Longest theme name, in characters.
pub const MAX_THEME_NAME_CHARS: usize = 60;
/// Longest color value, in bytes.
pub const MAX_COLOR_BYTES: usize = 64;
/// Hex digits of a theme id.
pub const THEME_ID_CHARS: usize = 16;
/// File name offered when the starter theme is saved.
pub const STARTER_FILE_NAME: &str = "codexis-theme.json";

/// The CSS variables a theme may set (without the leading `--`), with the values of the dark theme of `src/css/app.css`.
pub const STARTER_COLORS: [(&str, &str); 31] = [
    ("background", "#0d0d0d"),
    ("foreground", "#ededed"),
    ("card", "#191919"),
    ("card-foreground", "#f2f2f2"),
    ("popover", "#222222"),
    ("popover-foreground", "#f2f2f2"),
    ("primary", "#d47a52"),
    ("primary-foreground", "#21140e"),
    ("secondary", "#272727"),
    ("secondary-foreground", "#e8e8e8"),
    ("muted", "#202020"),
    ("muted-foreground", "#a3a3a3"),
    ("accent", "#2d2d2d"),
    ("accent-foreground", "#f2f2f2"),
    ("destructive", "#ef6a6a"),
    ("destructive-foreground", "#210d0d"),
    ("border", "#383838"),
    ("input", "#484848"),
    ("ring", "#c47a59"),
    ("chart-1", "#d47a52"),
    ("chart-2", "#cccccc"),
    ("chart-3", "#a3a3a3"),
    ("chart-4", "#737373"),
    ("chart-5", "#525252"),
    ("sidebar", "#1b1b1b"),
    ("sidebar-foreground", "#dedede"),
    ("sidebar-primary", "#d47a52"),
    ("sidebar-primary-foreground", "#21140e"),
    ("sidebar-accent", "#2d2d2d"),
    ("sidebar-accent-foreground", "#f2f2f2"),
    ("sidebar-border", "#383838"),
];

/// Color functions a value may use besides `#hex`.
const COLOR_FUNCTIONS: [&str; 8] = ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklch"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThemeError {
    TooLarge,
    NotJson,
    BadName,
    BadAppearance,
    NoColors,
    UnknownToken,
    BadColor,
    TooMany,
    BadId,
    NotFound,
    ReadFailed,
    SaveFailed,
}

impl ThemeError {
    /// Fixed key the front end translates (`errors.custom_themes.*`).
    pub fn message(self) -> &'static str {
        match self {
            Self::TooLarge => "custom_themes.too_large",
            Self::NotJson => "custom_themes.not_json",
            Self::BadName => "custom_themes.bad_name",
            Self::BadAppearance => "custom_themes.bad_appearance",
            Self::NoColors => "custom_themes.no_colors",
            Self::UnknownToken => "custom_themes.unknown_token",
            Self::BadColor => "custom_themes.bad_color",
            Self::TooMany => "custom_themes.too_many",
            Self::BadId => "custom_themes.bad_id",
            Self::NotFound => "custom_themes.not_found",
            Self::ReadFailed => "custom_themes.read_failed",
            Self::SaveFailed => "custom_themes.save_failed",
        }
    }
}

impl fmt::Display for ThemeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for ThemeError {}

/// What a theme file holds.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ThemeFile {
    name: String,
    /// `light` or `dark`: the base the colors are laid over.
    appearance: String,
    /// CSS variable name (without `--`) → color.
    colors: BTreeMap<String, String>,
}

/// An imported theme, as the front end receives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTheme {
    pub id: String,
    pub name: String,
    pub appearance: String,
    pub colors: BTreeMap<String, String>,
}

/// Whether `token` is one of the CSS variables a theme may set.
pub fn is_theme_token(token: &str) -> bool {
    STARTER_COLORS.iter().any(|(name, _)| *name == token)
}

/// A `#hex` color or one call of a CSS color function with plain arguments (no nesting, no `;`, `{` or `url(`).
pub fn is_color(value: &str) -> bool {
    if value.is_empty() || value.len() > MAX_COLOR_BYTES {
        return false;
    }

    if let Some(hex) = value.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.chars().all(|c| c.is_ascii_hexdigit());
    }

    let Some((function, rest)) = value.split_once('(') else {
        return false;
    };
    let Some(arguments) = rest.strip_suffix(')') else {
        return false;
    };

    COLOR_FUNCTIONS.contains(&function.to_ascii_lowercase().as_str())
        && !arguments.trim().is_empty()
        && arguments.chars().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, '.' | ',' | '%' | '/' | ' ' | '-' | '+')
        })
}

/// Whether `id` has the shape of a theme id (lowercase hex of a fixed length).
pub fn is_theme_id(id: &str) -> bool {
    id.len() == THEME_ID_CHARS && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

fn theme_id(file: &ThemeFile) -> Result<String, ThemeError> {
    let canonical = serde_json::to_vec(file).map_err(|_| ThemeError::SaveFailed)?;
    let hash = format!("{:x}", Sha256::digest(canonical));

    Ok(hash[..THEME_ID_CHARS].to_string())
}

/// Reads and checks a theme file's content; the name is trimmed.
///
/// # Errors
/// The first rule the content breaks.
pub fn parse_theme(bytes: &[u8]) -> Result<CustomTheme, ThemeError> {
    if bytes.len() as u64 > MAX_THEME_FILE_BYTES {
        return Err(ThemeError::TooLarge);
    }

    let mut file: ThemeFile = serde_json::from_slice(bytes).map_err(|_| ThemeError::NotJson)?;

    file.name = file.name.trim().to_string();

    if file.name.is_empty()
        || file.name.chars().count() > MAX_THEME_NAME_CHARS
        || validation::plain_text(&file.name).is_err()
    {
        return Err(ThemeError::BadName);
    }
    if !matches!(file.appearance.as_str(), "light" | "dark") {
        return Err(ThemeError::BadAppearance);
    }
    if file.colors.is_empty() {
        return Err(ThemeError::NoColors);
    }
    if !file.colors.keys().all(|token| is_theme_token(token)) {
        return Err(ThemeError::UnknownToken);
    }
    for color in file.colors.values_mut() {
        *color = color.trim().to_string();
    }
    if !file.colors.values().all(|color| is_color(color)) {
        return Err(ThemeError::BadColor);
    }

    let id = theme_id(&file)?;

    Ok(CustomTheme {
        id,
        name: file.name,
        appearance: file.appearance,
        colors: file.colors,
    })
}

/// The starter theme: every token with the value of the dark theme, ready to edit.
///
/// # Errors
/// Fails only if the JSON cannot be written.
pub fn starter_json() -> Result<String, ThemeError> {
    let file = ThemeFile {
        name: "My theme".to_string(),
        appearance: "dark".to_string(),
        colors: STARTER_COLORS
            .iter()
            .map(|(name, value)| ((*name).to_string(), (*value).to_string()))
            .collect(),
    };

    serde_json::to_string_pretty(&file)
        .map(|json| json + "\n")
        .map_err(|_| ThemeError::SaveFailed)
}

fn theme_path(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}.json"))
}

/// The imported themes, sorted by name; a file that is no longer a valid theme is left out.
///
/// # Errors
/// Fails when the folder exists but cannot be read.
pub fn list(dir: &Path) -> Result<Vec<CustomTheme>, ThemeError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(_) => return Err(ThemeError::ReadFailed),
    };
    let mut themes: Vec<CustomTheme> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .filter_map(|path| read_limited(&path).ok())
        .filter_map(|bytes| parse_theme(&bytes).ok())
        .collect();

    themes.sort_by(|left, right| left.name.cmp(&right.name).then(left.id.cmp(&right.id)));

    Ok(themes)
}

fn read_limited(path: &Path) -> Result<Vec<u8>, ThemeError> {
    let file = fs::File::open(path).map_err(|_| ThemeError::ReadFailed)?;
    let mut bytes = Vec::new();

    // * One byte past the limit is read so a file that grew after the check is still refused.
    file.take(MAX_THEME_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| ThemeError::ReadFailed)?;

    if bytes.len() as u64 > MAX_THEME_FILE_BYTES {
        return Err(ThemeError::TooLarge);
    }

    Ok(bytes)
}

/// Keeps `theme` in `dir` (a theme with the same id is replaced).
///
/// # Errors
/// Fails when the limit of themes is reached or the file cannot be written.
pub fn save(dir: &Path, theme: &CustomTheme) -> Result<(), ThemeError> {
    let path = theme_path(dir, &theme.id);

    if !path.exists() && list(dir)?.len() >= MAX_THEMES {
        return Err(ThemeError::TooMany);
    }

    let file = ThemeFile {
        name: theme.name.clone(),
        appearance: theme.appearance.clone(),
        colors: theme.colors.clone(),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|_| ThemeError::SaveFailed)?;

    fs::create_dir_all(dir).map_err(|_| ThemeError::SaveFailed)?;
    fs::write(path, json + "\n").map_err(|_| ThemeError::SaveFailed)
}

/// Reads the theme file at `source`, checks it and keeps it in `dir`.
///
/// # Errors
/// Fails when the file is too large, not a valid theme, or cannot be kept.
pub fn import(dir: &Path, source: &Path) -> Result<CustomTheme, ThemeError> {
    let size = fs::metadata(source)
        .map_err(|_| ThemeError::ReadFailed)?
        .len();

    if size > MAX_THEME_FILE_BYTES {
        return Err(ThemeError::TooLarge);
    }

    let theme = parse_theme(&read_limited(source)?)?;

    save(dir, &theme)?;

    Ok(theme)
}

/// Deletes the theme `id` from `dir`.
///
/// # Errors
/// Fails on a malformed id, an unknown theme, or when the file cannot be removed.
pub fn remove(dir: &Path, id: &str) -> Result<(), ThemeError> {
    if !is_theme_id(id) {
        return Err(ThemeError::BadId);
    }

    match fs::remove_file(theme_path(dir, id)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Err(ThemeError::NotFound),
        Err(_) => Err(ThemeError::SaveFailed),
    }
}

#[cfg(test)]
#[path = "../tests/unit/custom_themes.rs"]
mod tests;
