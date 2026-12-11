use super::*;
use crate::{db, sql};
use sea_query::Value;

/// Base64 of the PNG signature plus padding bytes.
const PNG_AVATAR: &str = "data:image/png;base64,iVBORw0KGgo=";

fn store() -> SettingsStore {
    SettingsStore::new(db::in_memory()).expect("store")
}

#[test]
fn defaults_when_nothing_saved() {
    assert_eq!(store().get().unwrap(), ChatSettings::default());
}

#[test]
fn saves_and_replaces() {
    let store = store();
    let mut settings = ChatSettings {
        assistant_name: "Trợ lý".into(),
        default_cli: CliKind::Claude.name().into(),
        avatar: PNG_AVATAR.into(),
        ..ChatSettings::default()
    };

    store.save(&settings).unwrap();
    assert_eq!(store.get().unwrap(), settings);

    settings.assistant_name = "Khác".into();
    store.save(&settings).unwrap();
    assert_eq!(store.get().unwrap().assistant_name, "Khác");
}

#[test]
fn rejects_invalid_values() {
    let store = store();
    let bad_avatar = ChatSettings {
        avatar: "https://example.com/a.png".into(),
        ..ChatSettings::default()
    };
    let big_avatar = ChatSettings {
        avatar: format!("data:image/png;base64,{}", "A".repeat(MAX_AVATAR_BYTES)),
        ..ChatSettings::default()
    };
    let bad_cli = ChatSettings {
        default_cli: "other".into(),
        ..ChatSettings::default()
    };
    let long_name = ChatSettings {
        user_name: "a".repeat(MAX_NAME_CHARS + 1),
        ..ChatSettings::default()
    };

    for settings in [bad_cli, long_name] {
        assert_eq!(store.save(&settings), Err(SettingsError::Invalid));
    }
    assert_eq!(
        store.save(&bad_avatar),
        Err(SettingsError::Rejected(validation::KEY_BAD_AVATAR))
    );
    assert_eq!(
        store.save(&big_avatar),
        Err(SettingsError::Rejected(validation::KEY_TOO_LONG))
    );
    assert_eq!(store.get().unwrap(), ChatSettings::default());
}

#[test]
fn language_must_be_known() {
    let store = store();
    let english = ChatSettings {
        language: "en".into(),
        ..ChatSettings::default()
    };
    let unknown = ChatSettings {
        language: "fr".into(),
        ..ChatSettings::default()
    };

    store.save(&english).unwrap();
    assert_eq!(store.get().unwrap().language, "en");
    assert_eq!(store.save(&unknown), Err(SettingsError::Invalid));
}

#[test]
fn appearance_and_code_colors_must_be_known() {
    let store = store();
    let dark = ChatSettings {
        appearance: "dark".into(),
        code_colors: "dark-colorblind".into(),
        ..ChatSettings::default()
    };
    let bad_look = ChatSettings {
        appearance: "sepia".into(),
        ..ChatSettings::default()
    };
    let bad_colors = ChatSettings {
        code_colors: "sepia".into(),
        ..ChatSettings::default()
    };

    store.save(&dark).unwrap();
    assert_eq!(store.get().unwrap(), dark);
    assert_eq!(store.save(&bad_look), Err(SettingsError::Invalid));
    assert_eq!(store.save(&bad_colors), Err(SettingsError::Invalid));
}

#[test]
fn plans_must_be_known() {
    let store = store();
    let mut settings = ChatSettings {
        claude_plan: "max5".into(),
        codex_plan: "plus".into(),
        ..ChatSettings::default()
    };

    store.save(&settings).unwrap();
    assert_eq!(store.get().unwrap(), settings);

    settings.codex_plan = "max5".into();
    assert_eq!(store.save(&settings), Err(SettingsError::Invalid));
}

fn put_raw(store: &SettingsStore, json: &str) {
    sql::upsert(
        &store.connection.lock().unwrap(),
        "settings",
        &["key"],
        vec![("key", Value::from(KEY)), ("value", Value::from(json))],
    )
    .unwrap();
}

#[test]
fn old_row_without_default_cli_loads_with_ask_each_time() {
    let store = store();
    put_raw(&store, r#"{"assistantName":"Cũ"}"#);

    let loaded = store.get().unwrap();
    assert_eq!(loaded.assistant_name, "Cũ");
    assert_eq!(loaded.default_cli, "");
    assert_eq!(loaded.language, "");
}

#[test]
fn old_row_with_claude_default_cli_keeps_it_and_is_valid() {
    let store = store();
    put_raw(&store, r#"{"defaultCli":"claude"}"#);

    let loaded = store.get().unwrap();
    assert_eq!(loaded.default_cli, CliKind::Claude.name());
    assert_eq!(store.save(&loaded), Ok(()));
}

#[test]
fn default_cli_names_come_from_cli_kind() {
    let store = store();
    for name in [CliKind::Claude.name(), CliKind::Codex.name()] {
        let settings = ChatSettings {
            default_cli: name.into(),
            ..ChatSettings::default()
        };
        assert_eq!(store.save(&settings), Ok(()), "{name}");
    }
    let upper = ChatSettings {
        default_cli: "CLAUDE".into(),
        ..ChatSettings::default()
    };
    assert_eq!(store.save(&upper), Err(SettingsError::Invalid));
}

#[test]
fn avatar_must_be_a_real_image() {
    let store = store();
    let avatar = |value: &str| ChatSettings {
        avatar: value.into(),
        ..ChatSettings::default()
    };
    let bad = Err(SettingsError::Rejected(validation::KEY_BAD_AVATAR));

    assert_eq!(store.save(&avatar(PNG_AVATAR)), Ok(()));
    assert_eq!(store.save(&avatar("data:image/png;base64,<script>")), bad);
    assert_eq!(store.save(&avatar("data:image/png;base64,iVBOR")), bad);
    assert_eq!(store.save(&avatar("data:image/png;base64,")), bad);
    // JPEG signature under a PNG type.
    assert_eq!(store.save(&avatar("data:image/png;base64,/9j/4AAQ")), bad);
    assert_eq!(
        store.save(&avatar("data:image/jpeg;base64,/9j/4AAQ")),
        Ok(())
    );
}

#[test]
fn models_follow_the_model_rule() {
    let store = store();
    let claude = |model: &str| ChatSettings {
        claude_model: model.into(),
        ..ChatSettings::default()
    };
    let bad = Err(SettingsError::Rejected(validation::KEY_BAD_MODEL));

    assert_eq!(store.save(&claude("claude-opus-4.1")), Ok(()));
    assert_eq!(store.save(&claude("")), Ok(()));
    assert_eq!(store.save(&claude("--evil")), bad);
    assert_eq!(store.save(&claude("a b")), bad);
    assert_eq!(
        store.save(&ChatSettings {
            codex_model: "x".repeat(101),
            ..ChatSettings::default()
        }),
        bad
    );
}

#[test]
fn text_fields_refuse_control_characters() {
    let store = store();
    let control = Err(SettingsError::Rejected(validation::KEY_CONTROL_CHAR));
    let name = ChatSettings {
        user_name: "a\nb".into(),
        ..ChatSettings::default()
    };
    let voice = ChatSettings {
        voice: "a\0b".into(),
        ..ChatSettings::default()
    };
    let escape = ChatSettings {
        custom_instructions: "a\u{1b}[31m".into(),
        ..ChatSettings::default()
    };
    let multiline = ChatSettings {
        custom_instructions: "dòng 1\n\tdòng 2\r\n".into(),
        ..ChatSettings::default()
    };

    assert_eq!(store.save(&name), control);
    assert_eq!(store.save(&voice), control);
    assert_eq!(store.save(&escape), control);
    assert_eq!(store.save(&multiline), Ok(()));
}

#[test]
fn invalid_stored_fields_fall_back_to_defaults() {
    let store = store();
    put_raw(
        &store,
        r#"{"avatar":"data:image/png;base64,<x>","userName":"a\u0000b","assistantName":"Giữ","claudeModel":"--evil","codexModel":"gpt-5","language":"fr","defaultCli":"other","fallbackOrder":["claude","claude"],"claudePlan":"max5"}"#,
    );

    let loaded = store.get().unwrap();
    assert_eq!(loaded.avatar, "");
    assert_eq!(loaded.user_name, "");
    assert_eq!(loaded.claude_model, "");
    assert_eq!(loaded.language, "");
    assert_eq!(loaded.default_cli, "");
    assert!(loaded.fallback_order.is_empty());
    assert_eq!(loaded.assistant_name, "Giữ");
    assert_eq!(loaded.codex_model, "gpt-5");
    assert_eq!(loaded.claude_plan, "max5");
    assert_eq!(store.save(&loaded), Ok(()));
}

#[test]
fn speech_settings_default_load_and_validate() {
    let store = store();
    put_raw(&store, r#"{"assistantName":"Cũ"}"#);

    let loaded = store.get().unwrap();
    assert_eq!(loaded.voice_engine, "");
    assert_eq!(loaded.vieneu_url, "");
    assert_eq!(loaded.vieneu_voice, "");

    let local = ChatSettings {
        voice_engine: "vieneu".into(),
        vieneu_url: "http://localhost:8000".into(),
        vieneu_voice: "minh-quan".into(),
        voice_rate: 90,
        ..ChatSettings::default()
    };
    store.save(&local).unwrap();
    assert_eq!(store.get().unwrap(), local);

    for bad in [
        ChatSettings {
            voice_engine: "cloud".into(),
            ..ChatSettings::default()
        },
        ChatSettings {
            vieneu_url: "http://example.com:8000".into(),
            ..ChatSettings::default()
        },
        ChatSettings {
            vieneu_voice: "a".repeat(MAX_VOICE_CHARS + 1),
            ..ChatSettings::default()
        },
        ChatSettings {
            voice_rate: MAX_VOICE_RATE + 1,
            ..ChatSettings::default()
        },
        ChatSettings {
            voice_rate: MIN_VOICE_RATE - 1,
            ..ChatSettings::default()
        },
    ] {
        assert_eq!(store.save(&bad), Err(SettingsError::Invalid));
    }
}

#[test]
fn invalid_speech_settings_in_a_stored_row_fall_back() {
    let store = store();
    put_raw(
        &store,
        r#"{"voiceEngine":"cloud","vieneuUrl":"http://example.com","vieneuVoice":"ok","voiceRate":500}"#,
    );

    let loaded = store.get().unwrap();
    assert_eq!(loaded.voice_engine, "");
    assert_eq!(loaded.vieneu_url, "");
    assert_eq!(loaded.vieneu_voice, "ok");
    assert_eq!(loaded.voice_rate, 0);
}

#[test]
fn plan_saving_and_storage_warning_settings_have_safe_defaults_and_rules() {
    let defaults = ChatSettings::default();

    assert!(!defaults.save_plans_to_project);
    assert!(defaults.storage_warnings);
    assert_eq!(defaults.effective_plans_dir(), "docs/plans");
    assert_eq!(defaults.effective_warn_multiplier(), 1);

    let store = store();
    let good = ChatSettings {
        save_plans_to_project: true,
        plans_dir: "notes/plans".into(),
        storage_warn_multiplier: 4,
        ..ChatSettings::default()
    };

    store.save(&good).unwrap();
    assert_eq!(store.get().unwrap(), good);

    for bad in ["../x", "/abs", ".git/plans", "a/../../b"] {
        let settings = ChatSettings {
            plans_dir: bad.into(),
            ..ChatSettings::default()
        };

        assert_eq!(
            store.save(&settings),
            Err(SettingsError::Rejected("settings.bad_plans_dir")),
            "{bad}"
        );
    }

    let too_many = ChatSettings {
        storage_warn_multiplier: MAX_WARN_MULTIPLIER + 1,
        ..ChatSettings::default()
    };

    assert_eq!(store.save(&too_many), Err(SettingsError::Invalid));
}

#[test]
fn editor_and_display_defaults_keep_the_current_look() {
    let defaults = ChatSettings::default();

    assert_eq!(defaults.editor_font_family, "");
    assert_eq!(defaults.editor_font_size, 13);
    assert!((defaults.editor_line_height - 1.6).abs() < f64::EPSILON);
    assert!(defaults.editor_letter_spacing.abs() < f64::EPSILON);
    assert_eq!(defaults.editor_font_weight, 400);
    assert!(!defaults.editor_ligatures);
    assert_eq!(defaults.markdown_style, "");
    assert_eq!(defaults.custom_theme, "");
}

#[test]
fn old_row_without_editor_fields_loads_with_defaults() {
    let store = store();
    put_raw(&store, r#"{"terminalFontSize":14}"#);

    let loaded = store.get().unwrap();
    assert_eq!(loaded.terminal_font_size, 14);
    assert_eq!(loaded.editor_font_size, DEFAULT_EDITOR_FONT_SIZE);
    assert!((loaded.editor_line_height - DEFAULT_EDITOR_LINE_HEIGHT).abs() < f64::EPSILON);
    assert_eq!(loaded.editor_font_weight, DEFAULT_EDITOR_FONT_WEIGHT);
    assert_eq!(store.save(&loaded), Ok(()));
}

#[test]
fn editor_and_display_settings_are_saved() {
    let store = store();
    let settings = ChatSettings {
        editor_font_family: "jetbrains-mono".into(),
        editor_font_size: 16,
        editor_line_height: 1.75,
        editor_letter_spacing: -0.5,
        editor_font_weight: 500,
        editor_ligatures: true,
        markdown_style: "compact".into(),
        custom_theme: "0123456789abcdef".into(),
        ..ChatSettings::default()
    };

    store.save(&settings).unwrap();
    assert_eq!(store.get().unwrap(), settings);
}

#[test]
fn rejects_invalid_editor_and_display_settings() {
    let store = store();
    let invalid = [
        ChatSettings {
            editor_font_family: "comic-sans".into(),
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_font_size: MAX_EDITOR_FONT_SIZE + 1,
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_font_size: MIN_EDITOR_FONT_SIZE - 1,
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_line_height: 0.9,
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_line_height: f64::NAN,
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_letter_spacing: 5.5,
            ..ChatSettings::default()
        },
        ChatSettings {
            editor_font_weight: 450,
            ..ChatSettings::default()
        },
        ChatSettings {
            markdown_style: "fancy".into(),
            ..ChatSettings::default()
        },
        ChatSettings {
            custom_theme: "../theme".into(),
            ..ChatSettings::default()
        },
    ];

    for settings in invalid {
        assert_eq!(
            store.save(&settings),
            Err(SettingsError::Invalid),
            "{settings:?}"
        );
    }
}

#[test]
fn bad_saved_editor_and_display_values_fall_back_to_defaults() {
    let store = store();
    put_raw(
        &store,
        r#"{"editorFontFamily":"x","editorFontSize":99,"editorLineHeight":9,"editorLetterSpacing":-3,"editorFontWeight":1,"markdownStyle":"y","customTheme":"Z","editorLigatures":true}"#,
    );

    let loaded = store.get().unwrap();
    let defaults = ChatSettings::default();
    assert_eq!(loaded.editor_font_family, defaults.editor_font_family);
    assert_eq!(loaded.editor_font_size, defaults.editor_font_size);
    assert!((loaded.editor_line_height - defaults.editor_line_height).abs() < f64::EPSILON);
    assert!(loaded.editor_letter_spacing.abs() < f64::EPSILON);
    assert_eq!(loaded.editor_font_weight, defaults.editor_font_weight);
    assert_eq!(loaded.markdown_style, "");
    assert_eq!(loaded.custom_theme, "");
    assert!(loaded.editor_ligatures);
    assert_eq!(store.save(&loaded), Ok(()));
}

#[test]
fn model_prices_default_to_the_built_in_table() {
    let defaults = ChatSettings::default();

    assert_eq!(defaults.model_prices, default_model_prices());
    assert!(defaults
        .model_prices
        .iter()
        .any(|price| price.family == "claude-sonnet" && price.input == 3.0));

    // * A row saved before the prices existed gets the whole table and the sidebar rings.
    let store = store();

    put_raw(&store, r#"{"language":"vi"}"#);

    let loaded = store.get().unwrap();

    assert_eq!(loaded.model_prices, default_model_prices());
    assert!(loaded.show_quota_rings);
}

#[test]
fn model_prices_are_sanitized_and_validated() {
    let store = store();

    put_raw(
        &store,
        r#"{"modelPrices":[
            {"family":"claude-opus","input":7.5,"output":30,"cacheWrite":9,"cacheRead":0.75},
            {"family":"claude-sonnet","input":-1,"output":15,"cacheWrite":3.75,"cacheRead":0.3},
            {"family":"gpt-5","input":1e308,"output":10,"cacheWrite":1.25,"cacheRead":0.125},
            {"family":"unknown-model","input":1,"output":1,"cacheWrite":1,"cacheRead":1}
        ],"showQuotaRings":false}"#,
    );

    let loaded = store.get().unwrap();
    let price_of = |family: &str| {
        loaded
            .model_prices
            .iter()
            .find(|price| price.family == family)
            .cloned()
            .unwrap()
    };
    let defaults = default_model_prices();

    assert_eq!(loaded.model_prices.len(), defaults.len());
    assert_eq!(price_of("claude-opus").input, 7.5);
    assert_eq!(price_of("claude-sonnet").input, 3.0);
    assert_eq!(price_of("gpt-5").input, 1.25);
    assert!(!loaded
        .model_prices
        .iter()
        .any(|price| price.family == "unknown-model"));
    assert!(!loaded.show_quota_rings);

    let mut negative = ChatSettings::default();

    negative.model_prices[0].output = -0.01;
    assert_eq!(store.save(&negative), Err(SettingsError::Invalid));

    let mut not_finite = ChatSettings::default();

    not_finite.model_prices[0].cache_read = f64::NAN;
    assert_eq!(store.save(&not_finite), Err(SettingsError::Invalid));

    let mut duplicated = ChatSettings::default();

    duplicated
        .model_prices
        .push(duplicated.model_prices[0].clone());
    assert_eq!(store.save(&duplicated), Err(SettingsError::Invalid));

    let mut edited = ChatSettings::default();

    edited.model_prices[2].input = 4.0;
    edited.show_quota_rings = false;
    store.save(&edited).unwrap();
    assert_eq!(store.get().unwrap(), edited);
}
