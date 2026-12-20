use super::*;

#[test]
fn keeps_only_valid_names_and_private_status_from_paginated_data() {
    let json = br#"[[{"full_name":"owner/public","private":false,"token":"secret"}],[{"full_name":"team/private","private":true},{"full_name":"bad@github.com/team/spoof","private":true}]]"#;
    let repositories = parse_repositories(json).unwrap();
    assert_eq!(
        repositories,
        vec![
            GithubRepository {
                full_name: "owner/public".into(),
                is_private: false
            },
            GithubRepository {
                full_name: "team/private".into(),
                is_private: true
            }
        ]
    );
    assert!(!serde_json::to_string(&repositories)
        .unwrap()
        .contains("secret"));
    assert!(parse_repositories(b"not json").is_err());
}
