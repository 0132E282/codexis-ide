use super::*;

#[test]
fn codex_email_is_read_from_the_id_token() {
    // payload {"email":"a@b.c"}
    let auth =
        r#"{"tokens": {"id_token": "x.eyJlbWFpbCI6ImFAYi5jIn0.y", "access_token": "secret"}}"#;

    assert_eq!(id_token_email(auth), Some("a@b.c".to_string()));
    assert_eq!(id_token_email("{}"), None);
    assert_eq!(id_token_email("not json"), None);
}

#[test]
fn base64_url_decodes_unpadded_text() {
    assert_eq!(decode_base64_url("Zm9vYmFy"), Some(b"foobar".to_vec()));
    assert_eq!(decode_base64_url("Zg"), Some(b"f".to_vec()));
    assert_eq!(decode_base64_url("a+b"), None);
}

#[test]
fn account_rate_limits_are_mapped_to_provider_quota_rows() {
    let response = serde_json::json!({
        "rateLimitsByLimitId": {
            "codex": {
                "primary": {
                    "usedPercent": 42,
                    "windowDurationMins": 300,
                    "resetsAt": 1_800_000_000
                },
                "secondary": {
                    "usedPercent": 81,
                    "windowDurationMins": 10_080,
                    "resetsAt": 1_800_100_000
                }
            }
        }
    });

    let limits = codex_limits(&response).expect("Codex limits should be present");

    assert_eq!(limits.len(), 2);
    assert_eq!(limits[0].label, "Current session");
    assert_eq!(limits[0].percent, 42);
    assert_eq!(limits[0].resets.as_deref(), Some("2027-01-15T08:00:00Z"));
    assert_eq!(limits[1].label, "Current week (all models)");
    assert_eq!(limits[1].percent, 81);
}

#[test]
fn account_rate_limits_accept_the_legacy_single_bucket() {
    let response = serde_json::json!({
        "rateLimits": {
            "primary": { "usedPercent": 110, "windowDurationMins": 60 }
        }
    });

    let limits = codex_limits(&response).expect("Legacy Codex limits should be present");

    assert_eq!(limits.len(), 1);
    assert_eq!(limits[0].label, "60-minute limit");
    assert_eq!(limits[0].percent, 100);
    assert_eq!(limits[0].resets, None);
    assert_eq!(codex_limits(&serde_json::json!({})), None);
}
