//! Clone a repository into a new directory selected by the user.
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};

pub fn clone_repository(url: &str, parent: &str, folder: &str) -> Result<String, String> {
    let url = url.trim();
    if !(url.starts_with("https://")
        || url.starts_with("http://")
        || url.starts_with("ssh://")
        || url.starts_with("git@"))
        || url.chars().any(char::is_whitespace)
        || url.contains('\0')
    {
        return Err("projects.clone_invalid_url".into());
    }
    clone_to(url, Path::new(parent), folder, None)
}

pub fn clone_github_repository(
    full_name: &str,
    parent: &str,
    folder: &str,
    gh: &Path,
    environment: &[(&str, String)],
) -> Result<String, String> {
    let url = format!("https://github.com/{full_name}.git");
    let repo =
        crate::session_rail::parse_github_remote(&url).ok_or("projects.clone_invalid_url")?;
    if format!("{}/{}", repo.owner, repo.name) != full_name {
        return Err("projects.clone_invalid_url".into());
    }
    let gh_path = gh.to_str().ok_or("projects.clone_failed")?;
    let helper = format!("!'{}' auth git-credential", gh_path.replace('\'', "'\\''"));
    clone_to(
        &url,
        Path::new(parent),
        folder,
        Some((&helper, environment)),
    )
}

fn clone_to(
    url: &str,
    parent: &Path,
    folder: &str,
    github: Option<(&str, &[(&str, String)])>,
) -> Result<String, String> {
    let mut parts = Path::new(folder).components();
    if folder.is_empty()
        || !matches!(parts.next(), Some(Component::Normal(_)))
        || parts.next().is_some()
        || folder == "."
        || folder == ".."
        || folder.contains(['/', '\\'])
    {
        return Err("projects.clone_invalid_folder".into());
    }
    let parent = parent
        .canonicalize()
        .map_err(|_| "projects.clone_invalid_folder")?;
    if !parent.is_dir() {
        return Err("projects.clone_invalid_folder".into());
    }
    let destination: PathBuf = parent.join(folder);
    std::fs::create_dir(&destination).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            "projects.clone_destination_exists"
        } else {
            "projects.clone_invalid_folder"
        }
    })?;
    let mut command = Command::new("git");
    if let Some((helper, environment)) = github {
        command.args([
            "-c",
            "credential.helper=",
            "-c",
            &format!("credential.https://github.com.helper={helper}"),
        ]);
        command.envs(environment.iter().map(|(key, value)| (key, value)));
    }
    let status = command
        .args(["clone", "--", url])
        .arg(&destination)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| "projects.clone_failed")?;
    if !status.success() {
        return Err("projects.clone_failed".into());
    }
    destination
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| "projects.clone_invalid_folder".into())
}

#[cfg(test)]
#[path = "../tests/unit/clone_repository.rs"]
mod tests;
