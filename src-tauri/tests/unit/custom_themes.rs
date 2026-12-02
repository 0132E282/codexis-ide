use super::*;

fn theme_json(name: &str, appearance: &str, colors: &str) -> Vec<u8> {
    format!(r#"{{"name":"{name}","appearance":"{appearance}","colors":{colors}}}"#).into_bytes()
}

#[test]
fn starter_matches_the_dark_theme_of_the_stylesheet() {
    let stylesheet = include_str!("../../../src/css/app.css");
    let dark = stylesheet
        .split(".dark {")
        .nth(1)
        .and_then(|rest| rest.split('}').next())
        .expect("dark block");

    for (token, value) in STARTER_COLORS {
        assert!(
            dark.contains(&format!("--{token}: {value};")),
            "--{token} differs from app.css"
        );
    }
}

#[test]
fn starter_is_a_valid_theme() {
    let theme = parse_theme(starter_json().unwrap().as_bytes()).unwrap();

    assert_eq!(theme.appearance, "dark");
    assert_eq!(theme.colors.len(), STARTER_COLORS.len());
    assert!(is_theme_id(&theme.id));
}

#[test]
fn accepts_partial_themes_and_trims() {
    let theme = parse_theme(&theme_json(
        "  Ocean  ",
        "light",
        r##"{"primary":" #0af ","background":"oklch(0.98 0.01 240)"}"##,
    ))
    .unwrap();

    assert_eq!(theme.name, "Ocean");
    assert_eq!(theme.colors["primary"], "#0af");
    assert_eq!(theme.colors.len(), 2);
}

#[test]
fn same_content_gives_same_id() {
    let first = parse_theme(&theme_json("A", "dark", r##"{"primary":"#123456"}"##)).unwrap();
    let second = parse_theme(&theme_json(" A ", "dark", r##"{"primary":"#123456"}"##)).unwrap();
    let other = parse_theme(&theme_json("A", "dark", r##"{"primary":"#123457"}"##)).unwrap();

    assert_eq!(first.id, second.id);
    assert_ne!(first.id, other.id);
}

#[test]
fn rejects_invalid_themes() {
    let cases: [(Vec<u8>, ThemeError); 9] = [
        (b"not json".to_vec(), ThemeError::NotJson),
        (
            br##"{"name":"A","appearance":"dark","colors":{"primary":"#fff"},"extra":1}"##.to_vec(),
            ThemeError::NotJson,
        ),
        (
            theme_json("", "dark", r##"{"primary":"#fff"}"##),
            ThemeError::BadName,
        ),
        (
            theme_json(
                &"a".repeat(MAX_THEME_NAME_CHARS + 1),
                "dark",
                r##"{"primary":"#fff"}"##,
            ),
            ThemeError::BadName,
        ),
        (
            theme_json("A", "sepia", r##"{"primary":"#fff"}"##),
            ThemeError::BadAppearance,
        ),
        (theme_json("A", "dark", "{}"), ThemeError::NoColors),
        (
            theme_json("A", "dark", r##"{"radius":"4px"}"##),
            ThemeError::UnknownToken,
        ),
        (
            theme_json("A", "dark", r#"{"primary":"red; color: blue"}"#),
            ThemeError::BadColor,
        ),
        (
            theme_json("A", "dark", r#"{"primary":"url(https://x)"}"#),
            ThemeError::BadColor,
        ),
    ];

    for (bytes, expected) in cases {
        assert_eq!(parse_theme(&bytes), Err(expected));
    }
}

#[test]
fn rejects_files_over_the_limit() {
    let padding = " ".repeat(usize::try_from(MAX_THEME_FILE_BYTES).unwrap());
    let bytes =
        format!(r##"{{"name":"A","appearance":"dark","colors":{{"primary":"#fff"}}}}{padding}"##);

    assert_eq!(parse_theme(bytes.as_bytes()), Err(ThemeError::TooLarge));
}

#[test]
fn colors_follow_the_allowed_shapes() {
    for valid in [
        "#fff",
        "#ffff",
        "#a1b2c3",
        "#a1b2c3d4",
        "rgb(1, 2, 3)",
        "hsl(10 20% 30% / 0.5)",
    ] {
        assert!(is_color(valid), "{valid}");
    }
    for invalid in [
        "",
        "#ff",
        "#ggg",
        "red",
        "rgb(1,2,3",
        "var(--x)",
        "rgb(calc(1))",
        "rgb(1,2,3);x",
    ] {
        assert!(!is_color(invalid), "{invalid}");
    }
}

#[test]
fn import_list_and_remove() {
    let dir = tempfile::tempdir().unwrap();
    let themes_dir = dir.path().join(THEMES_DIR);
    let source = dir.path().join("theme.json");

    assert!(list(&themes_dir).unwrap().is_empty());

    fs::write(
        &source,
        theme_json("Forest", "dark", r##"{"primary":"#2f8f4e"}"##),
    )
    .unwrap();
    let theme = import(&themes_dir, &source).unwrap();
    // * Importing the same file again keeps one copy.
    import(&themes_dir, &source).unwrap();

    assert_eq!(list(&themes_dir).unwrap(), vec![theme.clone()]);

    // * A file that is not a valid theme is left out of the list.
    fs::write(themes_dir.join("broken.json"), "{").unwrap();
    assert_eq!(list(&themes_dir).unwrap().len(), 1);

    remove(&themes_dir, &theme.id).unwrap();
    assert!(list(&themes_dir).unwrap().is_empty());
    assert_eq!(remove(&themes_dir, &theme.id), Err(ThemeError::NotFound));
    assert_eq!(remove(&themes_dir, "../settings"), Err(ThemeError::BadId));
}

#[test]
fn import_refuses_invalid_and_oversized_files() {
    let dir = tempfile::tempdir().unwrap();
    let themes_dir = dir.path().join(THEMES_DIR);
    let invalid = dir.path().join("invalid.json");
    let large = dir.path().join("large.json");

    fs::write(&invalid, theme_json("A", "dark", r##"{"nope":"#fff"}"##)).unwrap();
    fs::write(
        &large,
        vec![b' '; usize::try_from(MAX_THEME_FILE_BYTES).unwrap() + 1],
    )
    .unwrap();

    assert_eq!(import(&themes_dir, &invalid), Err(ThemeError::UnknownToken));
    assert_eq!(import(&themes_dir, &large), Err(ThemeError::TooLarge));
    assert!(list(&themes_dir).unwrap().is_empty());
}

#[test]
fn limits_the_number_of_themes() {
    let dir = tempfile::tempdir().unwrap();

    for index in 0..MAX_THEMES {
        let theme = parse_theme(&theme_json(
            &format!("T{index}"),
            "dark",
            r##"{"primary":"#fff"}"##,
        ))
        .unwrap();

        save(dir.path(), &theme).unwrap();
    }

    let extra = parse_theme(&theme_json("Extra", "dark", r##"{"primary":"#fff"}"##)).unwrap();

    assert_eq!(save(dir.path(), &extra), Err(ThemeError::TooMany));
}
