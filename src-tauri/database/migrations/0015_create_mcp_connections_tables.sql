CREATE TABLE IF NOT EXISTS mcp_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service TEXT NOT NULL,
    label TEXT NOT NULL,
    account TEXT NOT NULL,
    client_id TEXT NOT NULL,
    products TEXT NOT NULL,
    targets TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_sign_ins (
    connection_id INTEGER NOT NULL,
    cli TEXT NOT NULL,
    profile_id INTEGER NOT NULL,
    PRIMARY KEY (connection_id, cli, profile_id)
);
