//! The minimal, credential-free fields used by the repository picker.
use serde::Serialize;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GithubRepository {
    pub full_name: String,
    pub is_private: bool,
}

pub fn parse_repositories(json: &[u8]) -> Result<Vec<GithubRepository>, String> {
    let pages: Vec<Vec<serde_json::Value>> =
        serde_json::from_slice(json).map_err(|_| "projects.github_list_failed")?;
    let mut repos = Vec::new();
    for row in pages.into_iter().flatten() {
        let Some(full_name) = row.get("full_name").and_then(serde_json::Value::as_str) else {
            continue;
        };
        // Add the suffix before parsing so a repository whose name ends in .git remains valid.
        let Some(parsed) = crate::session_rail::parse_github_remote(&format!(
            "https://github.com/{full_name}.git"
        )) else {
            continue;
        };
        if format!("{}/{}", parsed.owner, parsed.name) != full_name {
            continue;
        }
        let Some(is_private) = row.get("private").and_then(serde_json::Value::as_bool) else {
            continue;
        };
        repos.push(GithubRepository {
            full_name: full_name.to_owned(),
            is_private,
        });
    }
    Ok(repos)
}

#[cfg(test)]
#[path = "../tests/unit/github_repositories.rs"]
mod tests;
