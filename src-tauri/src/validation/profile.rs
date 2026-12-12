//! Profile.

use super::{
    check, has_control, reject, ValidationError, KEY_CONTROL_CHAR, KEY_EMPTY, KEY_TOO_LONG,
};
use garde::Validate;

// * Secrets and environment ----------------------------------------------------------------------------

/// Longest API key, in characters.
pub const MAX_API_KEY_CHARS: usize = 500;

pub const KEY_BAD_API_KEY: &str = "validation.bad_api_key";
pub const KEY_FORBIDDEN_ENV: &str = "validation.forbidden_env";

pub(super) fn api_key_rule(value: &str, _: &()) -> garde::Result {
    if value.is_empty() {
        return Err(reject(KEY_EMPTY));
    }

    if value.len() > MAX_API_KEY_CHARS {
        return Err(reject(KEY_TOO_LONG));
    }

    // * Printable ASCII without space only: a key goes into an environment variable and an HTTP header.
    if !value.bytes().all(|byte| (0x21..=0x7E).contains(&byte)) {
        return Err(reject(KEY_BAD_API_KEY));
    }

    Ok(())
}

/// Variables that change how a program is found, loaded or logged in: never set from the settings of a project.
pub(super) fn is_sensitive_env_name(name: &str) -> bool {
    let name = name.to_ascii_uppercase();

    matches!(
        name.as_str(),
        "PATH" | "NODE_OPTIONS" | "CODEX_HOME" | "ANTHROPIC_API_KEY"
    ) || name.starts_with("LD_")
        || name.starts_with("DYLD_")
        || name.ends_with("_CONFIG_DIR")
}

pub(super) fn env_name_rule(value: &str, _: &()) -> garde::Result {
    if is_sensitive_env_name(value) {
        Err(reject(KEY_FORBIDDEN_ENV))
    } else {
        Ok(())
    }
}

pub(super) fn env_value_rule(value: &str, _: &()) -> garde::Result {
    // * A tab is fine in a value; a line break or any other control character is not.
    if value.chars().any(|c| c.is_control() && c != '\t') {
        Err(reject(KEY_CONTROL_CHAR))
    } else {
        Ok(())
    }
}

#[derive(Validate)]
pub(super) struct ApiKey<'a> {
    #[garde(custom(api_key_rule))]
    value: &'a str,
}

#[derive(Validate)]
pub(super) struct EnvName<'a> {
    #[garde(custom(env_name_rule))]
    value: &'a str,
}

#[derive(Validate)]
pub(super) struct EnvValue<'a> {
    #[garde(custom(env_value_rule))]
    value: &'a str,
}

/// An API key: 1 to 500 printable ASCII characters (0x21..=0x7E), no space.
pub fn api_key(value: &str) -> Result<(), ValidationError> {
    check(&ApiKey { value })
}

/// An environment variable name that is not sensitive (`PATH`, `LD_*`, `DYLD_*`, `NODE_OPTIONS`, `*_CONFIG_DIR`, `CODEX_HOME`, `ANTHROPIC_API_KEY`).
pub fn env_name(value: &str) -> Result<(), ValidationError> {
    check(&EnvName { value })
}

/// An environment variable value without control characters (a tab is allowed).
pub fn env_value(value: &str) -> Result<(), ValidationError> {
    check(&EnvValue { value })
}

// * Chat settings text and avatar --------------------------------------------------------------------------

/// Longest avatar data URL, in bytes (the front end shrinks the picture first).
pub const MAX_AVATAR_DATA_URL_BYTES: usize = 300_000;
pub const KEY_BAD_AVATAR: &str = "validation.bad_avatar";

pub(super) const AVATAR_TYPES: [(&str, &str); 4] = [
    ("data:image/png;base64,", "image/png"),
    ("data:image/jpeg;base64,", "image/jpeg"),
    ("data:image/webp;base64,", "image/webp"),
    ("data:image/gif;base64,", "image/gif"),
];

pub(super) fn plain_text_rule(value: &str, _: &()) -> garde::Result {
    if has_control(value) {
        Err(reject(KEY_CONTROL_CHAR))
    } else {
        Ok(())
    }
}

pub(super) fn multiline_text_rule(value: &str, _: &()) -> garde::Result {
    if value
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        Err(reject(KEY_CONTROL_CHAR))
    } else {
        Ok(())
    }
}

/// The first bytes of a base64 text, decoded (enough to read an image signature); `None` when the text is not valid base64.
pub(super) fn base64_head(encoded: &str) -> Option<Vec<u8>> {
    let bytes = encoded.as_bytes();
    let padding = bytes.iter().rev().take_while(|byte| **byte == b'=').count();
    let body = &bytes[..bytes.len() - padding];

    if padding > 2 || !bytes.len().is_multiple_of(4) || body.is_empty() {
        return None;
    }

    let mut decoded = Vec::with_capacity(16);
    let mut accumulator = 0u32;
    let mut bits = 0u32;

    for byte in body {
        let sextet = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };

        accumulator = (accumulator << 6) | u32::from(sextet);
        bits += 6;

        if bits >= 8 {
            bits -= 8;
            if decoded.len() < 16 {
                decoded.push(((accumulator >> bits) & 0xFF) as u8);
            }
        }
    }

    Some(decoded)
}

pub(super) fn avatar_rule(value: &str, _: &()) -> garde::Result {
    if value.is_empty() {
        return Ok(());
    }

    if value.len() > MAX_AVATAR_DATA_URL_BYTES {
        return Err(reject(KEY_TOO_LONG));
    }

    let Some((prefix, mime)) = AVATAR_TYPES
        .iter()
        .find(|(prefix, _)| value.starts_with(prefix))
    else {
        return Err(reject(KEY_BAD_AVATAR));
    };
    let head = base64_head(&value[prefix.len()..]).ok_or_else(|| reject(KEY_BAD_AVATAR))?;
    let matches_type = match *mime {
        "image/png" => head.starts_with(&[0x89, b'P', b'N', b'G']),
        "image/jpeg" => head.starts_with(&[0xFF, 0xD8, 0xFF]),
        "image/gif" => head.starts_with(b"GIF8"),
        _ => head.len() >= 12 && &head[..4] == b"RIFF" && &head[8..12] == b"WEBP",
    };

    if matches_type {
        Ok(())
    } else {
        Err(reject(KEY_BAD_AVATAR))
    }
}

#[derive(Validate)]
pub(super) struct PlainText<'a> {
    #[garde(custom(plain_text_rule))]
    value: &'a str,
}

#[derive(Validate)]
pub(super) struct MultilineText<'a> {
    #[garde(custom(multiline_text_rule))]
    value: &'a str,
}

#[derive(Validate)]
pub(super) struct Avatar<'a> {
    #[garde(custom(avatar_rule))]
    value: &'a str,
}

/// A one-line text (may be empty): no control character.
pub fn plain_text(value: &str) -> Result<(), ValidationError> {
    check(&PlainText { value })
}

/// A multi-line text (may be empty): no control character except newline, carriage return and tab.
pub fn multiline_text(value: &str) -> Result<(), ValidationError> {
    check(&MultilineText { value })
}

/// An avatar data URL (may be empty): png/jpeg/webp/gif, valid base64, signature matching the type, at most 300 000 bytes.
pub fn avatar(value: &str) -> Result<(), ValidationError> {
    check(&Avatar { value })
}
