//! Watches open project folders and reports, at most a few times a second, that something in one of them changed.

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Component, Path};
use std::sync::mpsc::{self, Receiver};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A burst of changes is reported once it has been quiet this long.
const QUIET: Duration = Duration::from_millis(300);
/// A burst that never goes quiet is still reported this often.
const LONGEST_BURST: Duration = Duration::from_millis(1500);
const ERROR_WATCH_FAILED: &str = "files.watch_failed";
const NOISY_FOLDERS: [&str; 2] = ["node_modules", "target"];
const NOISY_GIT_FOLDERS: [&str; 3] = ["objects", "logs", "lfs"];

struct Watched {
    _watcher: RecommendedWatcher,
    holders: HashMap<String, usize>,
}

/// One watcher per folder, kept while at least one window holds it.
#[derive(Default)]
pub struct FileWatchers {
    watched: Mutex<HashMap<String, Watched>>,
}

impl FileWatchers {
    /// Starts watching `folder` for `holder`; `key` names the folder in later calls. `on_change` is kept from the first holder.
    ///
    /// # Errors
    /// `files.watch_failed` when the system cannot watch the folder.
    pub fn watch(
        &self,
        key: &str,
        folder: &Path,
        holder: &str,
        on_change: impl Fn() + Send + 'static,
    ) -> Result<(), String> {
        let mut watched = self.watched.lock().map_err(|_| ERROR_WATCH_FAILED)?;

        if let Some(entry) = watched.get_mut(key) {
            *entry.holders.entry(holder.to_string()).or_default() += 1;

            return Ok(());
        }

        let watcher = start(folder, on_change).map_err(|_| ERROR_WATCH_FAILED)?;

        watched.insert(
            key.to_string(),
            Watched {
                _watcher: watcher,
                holders: HashMap::from([(holder.to_string(), 1)]),
            },
        );

        Ok(())
    }

    /// Gives back one `watch` of `holder`; the watcher stops with its last holder.
    pub fn unwatch(&self, key: &str, holder: &str) {
        let Ok(mut watched) = self.watched.lock() else {
            return;
        };
        let Some(entry) = watched.get_mut(key) else {
            return;
        };

        if let Some(count) = entry.holders.get_mut(holder) {
            *count -= 1;

            if *count == 0 {
                entry.holders.remove(holder);
            }
        }

        if entry.holders.is_empty() {
            watched.remove(key);
        }
    }

    /// Drops everything `holder` (a closed window) was watching.
    pub fn release(&self, holder: &str) {
        let Ok(mut watched) = self.watched.lock() else {
            return;
        };

        watched.retain(|_, entry| {
            entry.holders.remove(holder);
            !entry.holders.is_empty()
        });
    }

    /// How many folders are being watched.
    pub fn count(&self) -> usize {
        self.watched.lock().map_or(0, |watched| watched.len())
    }
}

fn start(
    folder: &Path,
    on_change: impl Fn() + Send + 'static,
) -> notify::Result<RecommendedWatcher> {
    let (sender, receiver) = mpsc::channel();
    let root = folder.to_path_buf();
    let mut watcher = RecommendedWatcher::new(
        move |result: notify::Result<Event>| {
            if result.map_or(true, |event| is_relevant(&root, &event)) {
                // * The receiver is gone only while the watcher is being dropped.
                let _ = sender.send(());
            }
        },
        Config::default().with_follow_symlinks(false),
    )?;

    watcher.watch(folder, RecursiveMode::Recursive)?;
    std::thread::spawn(move || debounce(&receiver, on_change));

    Ok(watcher)
}

fn debounce(receiver: &Receiver<()>, on_change: impl Fn()) {
    while receiver.recv().is_ok() {
        let started = Instant::now();

        while started.elapsed() < LONGEST_BURST && receiver.recv_timeout(QUIET).is_ok() {}

        on_change();
    }
}

/// Whether the event may change what the tree, an open file or git status shows.
fn is_relevant(root: &Path, event: &Event) -> bool {
    if event.need_rescan() {
        return true;
    }

    !event.kind.is_access()
        && (event.paths.is_empty()
            || event
                .paths
                .iter()
                .any(|path| is_relevant_path(path.strip_prefix(root).unwrap_or(path))))
}

fn is_relevant_path(relative: &Path) -> bool {
    let names: Vec<_> = relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect();

    match names.iter().position(|name| *name == ".git") {
        Some(git) => {
            let inside = &names[git + 1..];

            !inside.is_empty()
                && !inside.iter().any(|name| NOISY_GIT_FOLDERS.contains(name))
                && !inside.last().is_some_and(|name| name.ends_with(".lock"))
        }
        None => !names.iter().any(|name| NOISY_FOLDERS.contains(name)),
    }
}
