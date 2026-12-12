//! Errors.

use crate::validation;
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatError {
    Invalid,
    /// Refused by `validation`; holds its `validation.*` key.
    Rejected(&'static str),
    SaveFailed,
    LoadFailed,
}

impl ChatError {
    /// Fixed user-facing text.
    pub fn message(self) -> &'static str {
        match self {
            Self::Invalid => "chats.invalid",
            Self::Rejected(key) => key,
            Self::SaveFailed => "chats.save_failed",
            Self::LoadFailed => "chats.load_failed",
        }
    }
}

impl fmt::Display for ChatError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for ChatError {}

impl From<validation::ValidationError> for ChatError {
    fn from(error: validation::ValidationError) -> Self {
        [
            validation::KEY_EMPTY,
            validation::KEY_TOO_LONG,
            validation::KEY_CONTROL_CHAR,
            validation::KEY_BAD_RUN_ID,
            validation::KEY_BAD_SESSION,
            validation::KEY_BAD_STEPS,
        ]
        .into_iter()
        .find(|key| *key == error.key())
        .map_or(Self::Invalid, Self::Rejected)
    }
}

pub type Result<T> = std::result::Result<T, ChatError>;
