CREATE TABLE IF NOT EXISTS session_log_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL,
    modified INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS session_log_records (
    file_id INTEGER NOT NULL,
    record_key INTEGER NOT NULL,
    cli TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    model TEXT,
    workspace TEXT,
    input_tokens INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    PRIMARY KEY (file_id, record_key)
);
CREATE INDEX IF NOT EXISTS session_log_records_key ON session_log_records (record_key);
