//! Discovery.

use super::{
    CandidateOrigin, ExtensionServer, FileKind, Locator, ServerSpec, SourceChoice,
    PROBLEM_EXTENSION_CHANGED, PROBLEM_NAME_REJECTED, PROBLEM_NODE_MISSING, PROBLEM_NOT_EXECUTABLE,
    PROBLEM_SYMLINK_OUTSIDE, PROBLEM_VERSION_CHECK_FAILED, VERSION_TIMEOUT,
};
use crate::vscode_extensions::{self, ExtensionOrigin, Version};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// The folder with the greatest version number (`v22.14.0`, `22.14.0`) directly inside `directory`.
pub(super) fn newest_version_dir(directory: &Path) -> Option<PathBuf> {
    fs::read_dir(directory)
        .ok()?
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| {
            let version = Version::parse(entry.file_name().to_str()?)?;

            Some((version, entry.path()))
        })
        .max_by(|(left, _), (right, _)| left.cmp(right))
        .map(|(_, path)| path)
}

/// A regular file (a link to one counts) that may be run.
pub(super) fn is_executable_file(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        metadata.is_file() && metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        metadata.is_file()
    }
}

/// What the manager runs: the program, its fixed arguments and the folders added to its `PATH`. Built here from the catalog only.
#[derive(Debug, Clone, PartialEq)]
pub struct LaunchPlan {
    pub program: PathBuf,
    pub arguments: Vec<String>,
    pub extra_path: Vec<PathBuf>,
    /// `initializationOptions` of the server's `initialize`; `null` when it takes none.
    pub initialization_options: Value,
}

/// One place a server was found.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub origin: CandidateOrigin,
    /// Display name of the extension, or the name of the program.
    pub label: String,
    pub extension_id: Option<String>,
    pub version: Option<String>,
    /// The server file on this machine, shown in the settings only.
    pub path: String,
    /// Why it cannot be used: a `language_server.*` key.
    pub problem: Option<&'static str>,
    #[serde(skip)]
    pub launch: Option<LaunchPlan>,
}

impl Candidate {
    pub fn is_usable(&self) -> bool {
        self.problem.is_none() && self.launch.is_some()
    }

    pub(super) fn rejected(mut self, problem: &'static str) -> Self {
        self.problem = Some(problem);
        self.launch = None;
        self
    }
}

/// Every place the server of `spec` is found: the extensions first (newest usable version per editor, then the folders that had to be left out), then `PATH`. `probe` runs `--version` of the `PATH` program, which can take a few seconds; starting a server skips it.
pub fn candidates(spec: &ServerSpec, locator: &Locator, probe: bool) -> Vec<Candidate> {
    let mut found = Vec::new();

    if let Some(server) = &spec.extension {
        for extension in vscode_extensions::find_in(
            &locator.extensions,
            &locator.home,
            server.extension_id,
            locator.platform,
        ) {
            let base = Candidate {
                origin: CandidateOrigin::from_extension(extension.origin),
                label: extension.display_name.clone(),
                extension_id: Some(extension.extension_id.clone()),
                version: Some(extension.version.clone()),
                path: extension.folder.join(server.file).display().to_string(),
                problem: None,
                launch: None,
            };

            found.push(match extension.problem {
                Some(problem) => base.rejected(problem),
                None => extension_candidate(base, server, &extension.folder, locator),
            });
        }
    }

    found.extend(path_candidate(spec, locator, probe));
    found.extend(installed_candidate(spec, locator));

    found
}

/// The server the app installed itself with `npm`, when it is there.
pub(super) fn installed_candidate(spec: &ServerSpec, locator: &Locator) -> Option<Candidate> {
    let install = spec.install.as_ref()?;
    let folder = locator.install_folder(spec)?;
    let file = folder.join(install.file);

    if !file.is_file() {
        return None;
    }

    let base = Candidate {
        origin: CandidateOrigin::Download,
        label: install.package.to_string(),
        extension_id: None,
        version: Some(install.version.to_string()),
        path: file.display().to_string(),
        problem: None,
        launch: None,
    };
    let Ok(canonical) = fs::canonicalize(&file) else {
        return Some(base.rejected(PROBLEM_EXTENSION_CHANGED));
    };

    // * Same rule as for an extension: the file must still be inside the install folder after links are followed.
    if !fs::canonicalize(&folder).is_ok_and(|root| canonical.starts_with(root)) {
        return Some(base.rejected(PROBLEM_SYMLINK_OUTSIDE));
    }

    let Some(node) = locator.node() else {
        return Some(base.rejected(PROBLEM_NODE_MISSING));
    };
    let mut arguments = vec![canonical.display().to_string()];

    arguments.extend(owned(install.arguments));

    Some(Candidate {
        launch: Some(LaunchPlan {
            extra_path: locator.child_path_dirs(&node),
            program: node,
            arguments,
            initialization_options: Value::Null,
        }),
        ..base
    })
}

/// The server file of an extension folder, resolved and checked.
pub(super) fn extension_candidate(
    base: Candidate,
    server: &ExtensionServer,
    folder: &Path,
    locator: &Locator,
) -> Candidate {
    // * The file must be inside the extension folder after links are followed: an extension cannot make us run something elsewhere.
    let Ok(file) = fs::canonicalize(folder.join(server.file)) else {
        return base.rejected(PROBLEM_EXTENSION_CHANGED);
    };

    if !file.starts_with(folder) {
        return base.rejected(PROBLEM_SYMLINK_OUTSIDE);
    }

    match server.kind {
        FileKind::Binary => {
            if !file.is_file() {
                return base.rejected(PROBLEM_EXTENSION_CHANGED);
            }

            if !is_executable_file(&file) {
                return base.rejected(PROBLEM_NOT_EXECUTABLE);
            }

            let launch = LaunchPlan {
                extra_path: locator.child_path_dirs(&file),
                program: file,
                arguments: owned(server.arguments),
                initialization_options: Value::Null,
            };

            Candidate {
                launch: Some(launch),
                ..base
            }
        }
        FileKind::NodeScript => {
            if fs::File::open(&file).is_err() || !file.is_file() {
                return base.rejected(PROBLEM_EXTENSION_CHANGED);
            }

            let Some(node) = locator.node() else {
                return base.rejected(PROBLEM_NODE_MISSING);
            };
            let mut arguments = vec![file.display().to_string()];

            arguments.extend(owned(server.arguments));

            Candidate {
                launch: Some(LaunchPlan {
                    extra_path: locator.child_path_dirs(&node),
                    program: node,
                    arguments,
                    initialization_options: Value::Null,
                }),
                ..base
            }
        }
    }
}

pub(super) fn owned(arguments: &[&str]) -> Vec<String> {
    arguments
        .iter()
        .map(|argument| (*argument).to_string())
        .collect()
}

/// The server program of `spec` found in `PATH` or a usual install folder.
pub(super) fn path_candidate(
    spec: &ServerSpec,
    locator: &Locator,
    probe: bool,
) -> Option<Candidate> {
    let dirs = locator.program_dirs();
    let found = spec.path_programs.iter().find_map(|program| {
        dirs.iter()
            .map(|dir| dir.join(program))
            .find(|candidate| candidate.is_file())
    })?;
    let base = Candidate {
        origin: CandidateOrigin::Path,
        label: found
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned()),
        extension_id: None,
        version: None,
        path: found.display().to_string(),
        problem: None,
        launch: None,
    };
    let program = match check_path_program(spec, &found) {
        Ok(program) => program,
        Err(problem) => return Some(base.rejected(problem)),
    };
    let extra_path = locator.child_path_dirs(&program);
    let mut version = None;

    if let (true, Some(arguments)) = (probe, spec.version_arguments) {
        match cached_version(&program, arguments, &extra_path) {
            Some(text) => version = Some(text),
            None => return Some(base.rejected(PROBLEM_VERSION_CHECK_FAILED)),
        }
    }

    Some(Candidate {
        version,
        launch: Some(LaunchPlan {
            program,
            arguments: owned(spec.path_arguments),
            extra_path,
            initialization_options: Value::Null,
        }),
        ..base
    })
}

/// A program found in `PATH` may be run only when its name is one of the spec's and it can be executed.
///
/// # Errors
/// Fails with the reason key when the base name is not on the spec's whitelist or the file cannot be executed.
pub fn check_path_program(spec: &ServerSpec, program: &Path) -> Result<PathBuf, &'static str> {
    let allowed = program
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| spec.path_programs.contains(&name));

    if !allowed {
        return Err(PROBLEM_NAME_REJECTED);
    }

    if !is_executable_file(program) {
        return Err(PROBLEM_NOT_EXECUTABLE);
    }

    Ok(program.to_path_buf())
}

/// Versions that were read, by program and modification time, so listing the servers again does not run every program again. A failure is never cached: the person may fix it (install the component) without the file changing.
pub(super) fn cached_version(
    program: &Path,
    arguments: &[&str],
    extra_path: &[PathBuf],
) -> Option<String> {
    static CACHE: OnceLock<Mutex<HashMap<(PathBuf, SystemTime), String>>> = OnceLock::new();

    let modified = fs::metadata(program)
        .and_then(|metadata| metadata.modified())
        .ok()?;
    let key = (program.to_path_buf(), modified);
    let cache = CACHE.get_or_init(Mutex::default);

    if let Some(version) = cache.lock().ok()?.get(&key) {
        return Some(version.clone());
    }

    let version = probe_version(program, arguments, extra_path)?;

    cache.lock().ok()?.insert(key, version.clone());

    Some(version)
}

/// First line of the program's version output; `None` when it fails, prints nothing or takes longer than the timeout (it is killed then).
pub(super) fn probe_version(
    program: &Path,
    arguments: &[&str],
    extra_path: &[PathBuf],
) -> Option<String> {
    let mut command = Command::new(program);

    command
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    if let Some(path) = joined_path(extra_path) {
        command.env("PATH", path);
    }

    let mut child = command.spawn().ok()?;
    let started = Instant::now();

    loop {
        match child.try_wait().ok()? {
            Some(status) if status.success() => break,
            Some(_) => return None,
            None if started.elapsed() >= VERSION_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();

                return None;
            }
            None => std::thread::sleep(Duration::from_millis(20)),
        }
    }

    let output = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().next()?.trim();

    if line.is_empty() {
        return None;
    }

    Some(
        line.split_whitespace()
            .find(|word| word.starts_with(|first: char| first.is_ascii_digit()))
            .unwrap_or(line)
            .to_string(),
    )
}

/// `extra` followed by the current `PATH`, as one value for the `PATH` variable of a child.
pub fn joined_path(extra: &[PathBuf]) -> Option<std::ffi::OsString> {
    let current = std::env::var_os("PATH").unwrap_or_default();

    std::env::join_paths(extra.iter().cloned().chain(std::env::split_paths(&current))).ok()
}

/// Index of the candidate to run for the person's choice, `None` when nothing usable matches. `Auto` takes the first usable extension (VS Code, Insiders, Cursor, VSCodium), then `PATH`; a chosen `extension_root` only matches that editor.
pub fn select(
    candidates: &[Candidate],
    choice: SourceChoice,
    extension_root: Option<ExtensionOrigin>,
) -> Option<usize> {
    let first = |matches: &dyn Fn(CandidateOrigin) -> bool| {
        candidates
            .iter()
            .position(|candidate| candidate.is_usable() && matches(candidate.origin))
    };
    let extension = |origin: CandidateOrigin| {
        origin
            .extension()
            .is_some_and(|editor| extension_root.is_none_or(|root| root == editor))
    };
    let path = |origin: CandidateOrigin| origin == CandidateOrigin::Path;
    let installed = |origin: CandidateOrigin| origin == CandidateOrigin::Download;

    match choice {
        SourceChoice::Auto => first(&|origin| origin.extension().is_some())
            .or_else(|| first(&path))
            .or_else(|| first(&installed)),
        SourceChoice::Vscode => first(&extension),
        SourceChoice::Path => first(&path),
        SourceChoice::Download => first(&installed),
    }
}

/// `initializationOptions` the server wants. Intelephense keeps its index under `storage`, one folder per project, so it is not rebuilt at every start.
pub fn initialization_options(spec: &ServerSpec, storage: &Path) -> Value {
    match spec.id {
        "intelephense" => json!({
            "storagePath": storage.join("workspace").display().to_string(),
            "globalStoragePath": storage.join("global").display().to_string(),
        }),
        _ => Value::Null,
    }
}
