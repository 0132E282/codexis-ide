//! The language servers Codexis IDE knows how to run, and where to find them on this machine.
//!
//! The catalog is the whitelist: a server is only ever started from a file this module resolved for a [`ServerSpec`], never from a path or program name sent by the front end. Sources, in order of preference: the server inside an extension that VS Code (or Cursor, ...) installed, then the program in `PATH` and the usual install folders.

mod discovery;
pub use discovery::candidates;
pub use discovery::check_path_program;
pub use discovery::initialization_options;
use discovery::is_executable_file;
pub use discovery::joined_path;
use discovery::newest_version_dir;
pub use discovery::select;
pub use discovery::Candidate;
pub use discovery::LaunchPlan;

use crate::vscode_extensions::{self, ExtensionOrigin};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// How long `--version` of a server found in `PATH` may take (a `rustup` proxy can be slow).
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

pub const PROBLEM_NODE_MISSING: &str = "language_server.node_missing";
pub const PROBLEM_EXTENSION_CHANGED: &str = "language_server.extension_changed";
pub const PROBLEM_SYMLINK_OUTSIDE: &str = "language_server.symlink_outside";
pub const PROBLEM_NOT_EXECUTABLE: &str = "language_server.not_executable";
pub const PROBLEM_NAME_REJECTED: &str = "language_server.path_name_rejected";
pub const PROBLEM_VERSION_CHECK_FAILED: &str = "language_server.version_check_failed";

/// Where a server was found: an editor's extension folder, a program in `PATH`, or the app's own `npm` install.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CandidateOrigin {
    Vscode,
    Insiders,
    Cursor,
    Vscodium,
    Path,
    Download,
}

impl CandidateOrigin {
    fn from_extension(origin: ExtensionOrigin) -> Self {
        match origin {
            ExtensionOrigin::Vscode => Self::Vscode,
            ExtensionOrigin::Insiders => Self::Insiders,
            ExtensionOrigin::Cursor => Self::Cursor,
            ExtensionOrigin::Vscodium => Self::Vscodium,
        }
    }

    /// The editor, for an extension origin.
    pub fn extension(self) -> Option<ExtensionOrigin> {
        match self {
            Self::Vscode => Some(ExtensionOrigin::Vscode),
            Self::Insiders => Some(ExtensionOrigin::Insiders),
            Self::Cursor => Some(ExtensionOrigin::Cursor),
            Self::Vscodium => Some(ExtensionOrigin::Vscodium),
            Self::Path | Self::Download => None,
        }
    }
}

/// What the person chose for a server in the settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceChoice {
    #[default]
    Auto,
    Vscode,
    Path,
    /// The server the app installed itself with `npm`.
    Download,
}

/// How the file found in an extension is run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileKind {
    /// A native program, run directly (needs the execute bit).
    Binary,
    /// A JavaScript file, run by the Node found on this machine.
    NodeScript,
}

/// The server inside a VS Code extension.
#[derive(Debug)]
struct ExtensionServer {
    extension_id: &'static str,
    extension_name: &'static str,
    /// Path of the server file inside the extension folder.
    file: &'static str,
    kind: FileKind,
    arguments: &'static [&'static str],
}

/// A server the app can install itself with `npm`, into its own folder, pinned to one version.
#[derive(Debug)]
pub struct NpmInstall {
    pub package: &'static str,
    pub version: &'static str,
    /// Path of the server's JavaScript file inside the install folder.
    file: &'static str,
    arguments: &'static [&'static str],
}

#[derive(Debug)]
pub struct ServerSpec {
    pub id: &'static str,
    pub name: &'static str,
    /// File extension (without the dot) and the language id the server is told about it.
    languages: &'static [(&'static str, &'static str)],
    extension: Option<ExtensionServer>,
    /// Program names accepted when the server is found in `PATH`; nothing else is ever run from there.
    path_programs: &'static [&'static str],
    path_arguments: &'static [&'static str],
    /// Arguments that print the version, to tell a working program from a broken proxy; `None` = not asked.
    version_arguments: Option<&'static [&'static str]>,
    /// How the app installs it itself; `None` = it cannot.
    pub install: Option<NpmInstall>,
}

impl ServerSpec {
    /// File extensions (without the dot) of the files the server handles.
    pub fn file_extensions(&self) -> Vec<&'static str> {
        self.languages
            .iter()
            .map(|(extension, _)| *extension)
            .collect()
    }

    /// Language ids the server handles, without repeats.
    pub fn language_ids(&self) -> Vec<&'static str> {
        let mut ids: Vec<&'static str> = Vec::new();

        for (_, id) in self.languages {
            if !ids.contains(id) {
                ids.push(id);
            }
        }

        ids
    }
}

pub const SERVERS: [ServerSpec; 4] = [
    ServerSpec {
        id: "rust-analyzer",
        name: "rust-analyzer",
        languages: &[("rs", "rust")],
        extension: Some(ExtensionServer {
            extension_id: "rust-lang.rust-analyzer",
            extension_name: "rust-analyzer",
            file: "server/rust-analyzer",
            kind: FileKind::Binary,
            arguments: &[],
        }),
        path_programs: &["rust-analyzer"],
        path_arguments: &[],
        version_arguments: Some(&["--version"]),
        install: None,
    },
    ServerSpec {
        id: "intelephense",
        name: "Intelephense",
        languages: &[("php", "php")],
        extension: Some(ExtensionServer {
            extension_id: "bmewburn.vscode-intelephense-client",
            extension_name: "PHP Intelephense",
            file: "node_modules/intelephense/lib/intelephense.js",
            kind: FileKind::NodeScript,
            arguments: &["--stdio"],
        }),
        path_programs: &["intelephense"],
        path_arguments: &["--stdio"],
        version_arguments: None,
        install: Some(NpmInstall {
            package: "intelephense",
            version: "1.18.5",
            file: "node_modules/intelephense/lib/intelephense.js",
            arguments: &["--stdio"],
        }),
    },
    ServerSpec {
        id: "tailwindcss",
        name: "Tailwind CSS",
        languages: &[
            ("html", "html"),
            ("css", "css"),
            ("jsx", "javascriptreact"),
            ("tsx", "typescriptreact"),
        ],
        extension: Some(ExtensionServer {
            extension_id: "bradlc.vscode-tailwindcss",
            extension_name: "Tailwind CSS IntelliSense",
            file: "dist/tailwindServer.js",
            kind: FileKind::NodeScript,
            arguments: &["--stdio"],
        }),
        path_programs: &["tailwindcss-language-server"],
        path_arguments: &["--stdio"],
        version_arguments: None,
        install: Some(NpmInstall {
            package: "@tailwindcss/language-server",
            version: "0.16.0",
            file: "node_modules/@tailwindcss/language-server/bin/tailwindcss-language-server",
            arguments: &["--stdio"],
        }),
    },
    ServerSpec {
        id: "csharp-ls",
        name: "csharp-ls",
        languages: &[("cs", "csharp")],
        extension: None,
        path_programs: &["csharp-ls"],
        path_arguments: &[],
        version_arguments: Some(&["--version"]),
        install: None,
    },
];

pub fn spec(id: &str) -> Option<&'static ServerSpec> {
    SERVERS.iter().find(|spec| spec.id == id)
}

/// The server for a file and the language id it is opened with. Blade templates (`*.blade.php`) are not PHP to Intelephense, so they get no server.
pub fn spec_for_path(relative: &str) -> Option<(&'static ServerSpec, &'static str)> {
    let name = relative.rsplit('/').next()?.to_ascii_lowercase();

    if name.ends_with(".blade.php") {
        return None;
    }

    let extension = name.rsplit_once('.')?.1;

    SERVERS.iter().find_map(|spec| {
        spec.languages
            .iter()
            .find(|(candidate, _)| *candidate == extension)
            .map(|(_, language_id)| (spec, *language_id))
    })
}

/// What to say when no source is usable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallHint {
    /// VS Code extension that carries the server; `None` when there is none to install.
    pub extension_id: Option<&'static str>,
    pub display_name: &'static str,
    /// i18n key of the instruction.
    pub message_key: &'static str,
}

pub fn install_hint(spec: &ServerSpec) -> InstallHint {
    match &spec.extension {
        Some(server) => InstallHint {
            extension_id: Some(server.extension_id),
            display_name: server.extension_name,
            message_key: "language_server.hint_install_extension",
        },
        None => InstallHint {
            extension_id: None,
            display_name: spec.name,
            message_key: "language_server.hint_install_program",
        },
    }
}

/// The places the machine keeps programs, so tests can point them at a temporary folder.
#[derive(Debug, Clone)]
pub struct Locator {
    pub home: PathBuf,
    /// Platform suffix of extension folders on this machine.
    pub platform: Option<&'static str>,
    /// The folders of `PATH`.
    pub path_dirs: Vec<PathBuf>,
    /// Install folders outside `$HOME` searched after `PATH` (a desktop app does not inherit the shell's `PATH`).
    pub fixed_dirs: Vec<PathBuf>,
    /// What was read from the editors' extension folders; shared by the servers listed with this locator, so a listing reads them once.
    pub extensions: vscode_extensions::ExtensionScan,
    /// Folder the app installs servers into (one folder per server id); `None` = the app installs none.
    pub installed_dir: Option<PathBuf>,
}

impl Locator {
    /// This machine; `None` when `$HOME` is unknown.
    pub fn system() -> Option<Self> {
        let home = PathBuf::from(std::env::var_os("HOME").filter(|home| !home.is_empty())?);
        let path = std::env::var_os("PATH").unwrap_or_default();

        Some(Self {
            home,
            platform: vscode_extensions::current_platform(),
            path_dirs: std::env::split_paths(&path).collect(),
            fixed_dirs: vec![
                PathBuf::from("/opt/homebrew/bin"),
                PathBuf::from("/usr/local/bin"),
            ],
            extensions: vscode_extensions::ExtensionScan::default(),
            installed_dir: None,
        })
    }

    /// The same locator that also finds the servers the app installed itself into `directory`.
    #[must_use]
    pub fn with_installed_dir(mut self, directory: PathBuf) -> Self {
        self.installed_dir = Some(directory);

        self
    }

    /// The folder `spec` is installed into by the app.
    pub fn install_folder(&self, spec: &ServerSpec) -> Option<PathBuf> {
        spec.install.as_ref()?;

        Some(self.installed_dir.as_ref()?.join(spec.id))
    }

    /// Folders searched for a server program, in order.
    fn program_dirs(&self) -> Vec<PathBuf> {
        let mut dirs = self.path_dirs.clone();

        dirs.extend(self.fixed_dirs.iter().cloned());
        dirs.extend(
            [".local/bin", ".cargo/bin", ".dotnet/tools"]
                .iter()
                .map(|relative| self.home.join(relative)),
        );

        dirs
    }

    /// Folders added to the `PATH` of a server: a server started from the desktop needs `cargo`, `dotnet` and `node` to be found like in a terminal.
    fn child_path_dirs(&self, program: &Path) -> Vec<PathBuf> {
        let mut dirs: Vec<PathBuf> = program
            .parent()
            .map(Path::to_path_buf)
            .into_iter()
            .collect();

        dirs.extend(
            self.node()
                .and_then(|node| node.parent().map(Path::to_path_buf)),
        );
        dirs.extend(self.program_dirs());
        dirs.retain(|dir| dir.is_absolute());
        dirs.dedup();

        dirs
    }

    /// The Node to run JavaScript servers: `PATH`, Homebrew, Volta, then the newest nvm and fnm install.
    pub fn node(&self) -> Option<PathBuf> {
        let mut dirs = self.path_dirs.clone();

        dirs.extend(self.fixed_dirs.iter().cloned());
        dirs.push(self.home.join(".volta/bin"));

        let fixed = dirs.iter().map(|dir| dir.join("node"));
        let nvm = newest_version_dir(&self.home.join(".nvm/versions/node"))
            .map(|version| version.join("bin/node"));
        let fnm = [
            ".local/share/fnm/node-versions",
            "Library/Application Support/fnm/node-versions",
        ]
        .iter()
        .find_map(|relative| newest_version_dir(&self.home.join(relative)))
        .map(|version| version.join("installation/bin/node"));

        fixed
            .chain(nvm)
            .chain(fnm)
            .find(|candidate| is_executable_file(candidate))
    }
}

#[cfg(test)]
#[path = "../tests/unit/language_server_catalog.rs"]
mod tests;
