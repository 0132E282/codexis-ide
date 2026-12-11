use super::*;

fn cached(dir: &TempDir) -> (Workspace, HistoryCache) {
    (
        Workspace::open(dir.path()).unwrap(),
        HistoryCache::default(),
    )
}

#[test]
fn cached_log_is_reused_and_dropped_when_the_repository_changes() {
    let dir = repo();
    let (ws, cache) = cached(&dir);
    let history = GitHistory::with_cache(&ws, &cache);
    let first = history.log(None, 10, 0).unwrap();

    assert_eq!(cache.len(), 1);
    assert_eq!(history.log(None, 10, 0).unwrap(), first);
    assert_eq!(cache.len(), 1);

    // * A different page is its own entry.
    history.log(None, 10, 1).unwrap();
    assert_eq!(cache.len(), 2);

    // * A commit changes the state, so the answer is asked again and is new.
    commit(dir.path(), "z.txt", "z\n", "fourth");

    let fresh = history.log(None, 10, 0).unwrap();

    assert_eq!(fresh.len(), 4);
    assert_eq!(fresh[0].subject, "fourth");

    // * So does a checkout: the HEAD label moves to the other branch.
    git(dir.path(), &["branch", "other"]);
    git(dir.path(), &["checkout", "-q", "other"]);

    let labels = history.log(None, 1, 0).unwrap().remove(0).refs;

    assert!(labels.contains(&RefLabel {
        name: "other".to_string(),
        kind: RefKind::Local
    }));
}

#[test]
fn cached_commit_files_and_diffs_do_not_run_git_again() {
    let dir = repo();
    let (ws, cache) = cached(&dir);
    let history = GitHistory::with_cache(&ws, &cache);
    let head = history.log(None, 1, 0).unwrap().remove(0);
    let files = history.commit_files(&head.hash).unwrap();
    let diff = history.commit_file_diff(&head.hash, "b.txt").unwrap();
    let before = cache.len();

    // * A commit never changes, so even a deleted repository answers from the cache.
    fs::remove_dir_all(dir.path().join(".git")).unwrap();

    assert_eq!(history.commit_files(&head.hash).unwrap(), files);
    assert_eq!(history.commit_file_diff(&head.hash, "b.txt").unwrap(), diff);
    assert_eq!(cache.len(), before);
}

#[test]
fn cached_blame_follows_file_edits_and_commits() {
    let dir = repo();
    let (ws, cache) = cached(&dir);
    let history = GitHistory::with_cache(&ws, &cache);
    let first = history.blame("a.txt").unwrap();

    assert!(Arc::ptr_eq(&first, &history.blame("a.txt").unwrap()));

    fs::write(dir.path().join("a.txt"), "one\ntwo\nlocal edit\n").unwrap();

    let edited = history.blame("a.txt").unwrap();

    assert!(!Arc::ptr_eq(&first, &edited));
    assert!(!edited[2].committed);

    git(dir.path(), &["add", "."]);
    git(dir.path(), &["commit", "-q", "-m", "commit edit"]);

    assert!(history.blame("a.txt").unwrap()[2].committed);
}

#[test]
fn cached_branches_info_follows_new_branches() {
    let dir = repo();
    let (ws, cache) = cached(&dir);
    let history = GitHistory::with_cache(&ws, &cache);

    assert_eq!(history.branches_info().local, ["main"]);
    assert_eq!(history.branches_info().local, ["main"]);
    assert_eq!(cache.len(), 1);

    git(dir.path(), &["branch", "extra"]);

    assert_eq!(history.branches_info().local, ["extra", "main"]);
}

#[test]
fn cache_stays_within_its_entry_limit() {
    let cache = HistoryCache::default();

    for skip in 0..u32::try_from(MAX_CACHE_ENTRIES).unwrap() + 20 {
        cache.put(
            CacheKey::Log {
                root: PathBuf::from("/x"),
                branch: None,
                limit: 1,
                skip,
                state: 0,
            },
            CacheValue::Log(Vec::new()),
        );
    }

    assert_eq!(cache.len(), MAX_CACHE_ENTRIES);

    // * An answer over half the byte budget is not kept.
    cache.put(
        CacheKey::CommitFileDiff {
            root: PathBuf::from("/x"),
            hash: "abc".to_string(),
            path: "p".to_string(),
        },
        CacheValue::CommitFileDiff(FileDiff {
            diff: "x".repeat(MAX_CACHE_BYTES),
            truncated: false,
        }),
    );

    assert_eq!(cache.len(), MAX_CACHE_ENTRIES);
}
