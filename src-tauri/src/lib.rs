#[macro_use]
mod prompts;

pub mod activity;
pub mod agent;
pub mod app_menu;
pub mod app_update;
pub mod attachments;
pub mod auth;
pub mod background;
pub mod browser;
pub mod chats;
pub mod cli;
pub mod cli_transcript;
mod clone_repository;
pub mod commands;
pub mod connections;
pub mod context;
pub mod credentials;
pub mod custom_themes;
pub mod db;
pub mod file_watch;
pub mod formatter;
pub mod git;
pub mod git_history;
mod github_repositories;
mod hex;
pub mod ide_mcp;
pub mod language_server;
pub mod language_server_catalog;
pub mod language_server_config;
pub mod language_server_convert;
pub mod language_server_install;
pub mod language_server_protocol;
pub mod linter;
mod logging;
pub mod migrations;
pub mod models;
pub mod permission;
pub mod plans;
pub mod process_tree;
pub mod profiles;
pub mod project_data;
pub mod projects;
pub mod register_state;
pub mod relay;
pub mod remote;
pub mod run_log;
pub mod seeders;
pub mod session_cleanup;
pub mod session_logs;
pub mod session_rail;
pub mod settings;
pub mod speech;
pub mod sql;
pub mod storage;
pub mod terminal;
pub mod tools;
pub mod usage;
pub mod validation;
pub mod vscode;
pub mod vscode_extensions;
pub mod window_buttons;
pub mod workspace;

use tauri::{Emitter, Manager};

pub fn serve_mcp_if_requested() -> bool {
    let Some(root) = ide_mcp::requested_root(std::env::args_os()) else {
        return false;
    };

    logging::init();

    if let Err(error) = ide_mcp::serve(root) {
        tracing::error!(%error, "IDE MCP server ended with an error");
        std::process::exit(1);
    }

    true
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::init();

    tauri::Builder::default()
        .manage(commands::auth::availability::LoginSnapshot::default())
        .menu(app_menu::build)
        .on_menu_event(|app, event| app_menu::handle_event(app, &event))
        .on_window_event(|window, event| {
            // * A closed window takes its shells with it, so no shell is left running without a screen.
            if let tauri::WindowEvent::Destroyed = event {
                let terminals = window.app_handle().state::<terminal::Terminals>();
                // * Read before the shells are closed, which also forgets the folder of the window.
                let code_root = window
                    .label()
                    .starts_with("project-code-")
                    .then(|| terminals.window_root(window.label()).ok().flatten())
                    .flatten();

                terminals.close_owned(window.label());
                window
                    .app_handle()
                    .state::<file_watch::FileWatchers>()
                    .release(window.label());

                // * The main window shows the code side of that folder again.
                if let Some(root) = code_root {
                    let _ = window.app_handle().emit("code-window-closed", root);
                }

                // * The main window takes the bottom panel back.
                if window.label() == commands::terminal::WINDOW_LABEL {
                    let _ = window.app_handle().emit("terminal-window-closed", ());
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            register_state::register(app)?;

            Ok(())
        })
        .invoke_handler(browser::guard(tauri::generate_handler![
            commands::files::workspace_info,
            commands::watch::workspace_watch,
            commands::watch::workspace_unwatch,
            commands::projects::projects_list,
            commands::projects::projects_add,
            commands::projects::projects_clone_repository,
            commands::projects::projects_clone_github_repository,
            commands::projects::projects_github_repositories,
            commands::projects::projects_remove,
            commands::projects::projects_select,
            commands::projects::project_code_window_open,
            commands::files::workspace_tree,
            commands::files::workspace_list_directory,
            commands::files::workspace_read,
            commands::files::workspace_read_media,
            commands::files::workspace_write,
            commands::files::format_code,
            commands::files::lint_code,
            commands::files::open_in_vscode,
            commands::terminal::terminal_open,
            commands::terminal::terminal_write,
            commands::terminal::terminal_insert_path,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_close,
            commands::terminal::terminal_snapshot,
            commands::terminal::terminal_window_open,
            commands::terminal::terminal_window_root,
            commands::remote::remote_start,
            commands::remote::remote_stop,
            commands::remote::remote_status,
            commands::session_rail::session_rail_environment,
            commands::session_rail::session_rail_outputs,
            commands::session_rail::session_rail_github,
            commands::session_rail::session_rail_github_pull_requests,
            commands::session_rail::session_rail_github_pull_request_body,
            commands::session_rail::session_rail_github_pull_request_discussion,
            commands::session_rail::session_rail_github_pull_request_review,
            commands::session_rail::session_rail_github_pull_request_comment,
            commands::session_rail::session_rail_github_pull_request_inline_comment,
            commands::session_rail::session_rail_github_pull_request_merge,
            commands::session_rail::session_rail_github_pull_request_revert,
            commands::session_rail::session_rail_github_pull_request_ai_review,
            commands::session_rail::session_rail_github_pull_request_ai_conflict_suggestion,
            commands::session_rail::session_rail_github_pull_request_files,
            commands::session_rail::session_rail_usage,
            commands::files::local_put_file,
            commands::files::workspace_rename,
            commands::files::workspace_create,
            commands::files::workspace_copy,
            commands::files::workspace_delete,
            commands::files::workspace_move,
            commands::files::workspace_import,
            commands::git::local_changes,
            commands::git::local_branches,
            commands::git::local_head,
            commands::git::local_discard,
            commands::git::local_stage,
            commands::git::local_stash,
            commands::git::local_add_to_gitignore,
            commands::git::local_git_remotes,
            commands::git::local_remote_file_url,
            commands::git::local_open_remote_file,
            commands::git::local_file_patch,
            commands::git::local_reveal_file,
            commands::git::local_commit,
            commands::git::local_commit_message,
            commands::git::local_pull,
            commands::git::git_commit_files,
            commands::git::git_commit_file_diff,
            commands::git::git_blame,
            commands::git::git_branches_info,
            commands::git::git_checkout,
            commands::git::git_merge,
            commands::git::git_pull,
            commands::git::git_outgoing,
            commands::git::git_push,
            commands::inline_ask::inline_ask,
            commands::language_server::language_server_list,
            commands::language_server::language_server_configure,
            commands::language_server::language_server_install,
            commands::language_server::language_server_uninstall,
            commands::language_server::language_server_restart,
            commands::language_server::language_server_stop,
            commands::language_server::language_server_log,
            commands::language_server::language_server_document_open,
            commands::language_server::language_server_document_change,
            commands::language_server::language_server_document_save,
            commands::language_server::language_server_document_close,
            commands::language_server::language_server_request,
            commands::language_server::language_server_apply_edit,
            commands::connections::mcp_connections_list,
            commands::connections::mcp_connection_add,
            commands::connections::mcp_connection_set_targets,
            commands::connections::mcp_connection_sign_in,
            commands::connections::mcp_connection_cancel_sign_in,
            commands::connections::mcp_connection_remove,
            commands::agent::agent_send,
            commands::agent::agent_permission,
            commands::agent::agent_steer,
            commands::agent::agent_stop,
            commands::attachments::attachment_save,
            commands::attachments::attachment_read,
            commands::attachments::chat_image_read,
            commands::auth::auth_status,
            commands::auth::availability::cli_availability,
            commands::auth::accounts::cli_accounts,
            commands::auth::accounts::cli_retry_candidate,
            commands::auth::accounts::cli_apply_candidate,
            commands::auth::auth_status_profile,
            commands::auth::github_profile,
            commands::auth::github_accounts,
            commands::auth::github_switch_account,
            commands::auth::claude_usage_profile,
            commands::auth::codex_usage_profile,
            commands::auth::auth_login,
            commands::auth::auth_add_token,
            commands::auth::auth_submit_code,
            commands::auth::auth_cancel_login,
            commands::auth::auth_logout,
            commands::chat::chat_load,
            commands::plan::plan_load,
            commands::activity::open_plans_folder,
            commands::activity::plan_save_to_project,
            commands::storage::storage_usage,
            commands::storage::storage_cleanup,
            commands::system::machine_resources_snapshot,
            commands::session_cleanup::session_cleanup_list,
            commands::session_cleanup::session_cleanup_suggest,
            commands::session_cleanup::session_cleanup_delete,
            commands::session_cleanup::session_cleanup_temp_list,
            commands::session_cleanup::session_cleanup_temp_delete,
            profiles::profiles_list,
            profiles::profile_add,
            profiles::profile_remove,
            profiles::profile_rename,
            profiles::profile_select,
            credentials::credential_status,
            credentials::credential_save,
            credentials::credential_remove,
            usage::usage_record,
            usage::usage_stats,
            usage::usage_stats_profile,
            usage::usage_history,
            session_logs::usage_session_logs,
            settings::settings_get,
            settings::settings_save,
            commands::custom_themes::custom_themes_list,
            commands::custom_themes::custom_theme_import,
            commands::custom_themes::custom_theme_remove,
            commands::custom_themes::custom_theme_download_starter,
            commands::speech::speech_status,
            commands::agent::agent_models,
            commands::speech::speech_synthesize,
            commands::speech::speech_openai_synthesize,
            commands::speech::speech_openai_cancel,
            tools::tools_skills,
            tools::tools_agents,
            tools::tools_mcp,
            tools::tools_rules,
            tools::tools_hooks,
            commands::chat::chat_new,
            commands::chat::chat_list,
            commands::chat::chat_delete,
            commands::chat::chat_save_turn,
            commands::chat::chat_save_session,
            commands::chat::chat_grid_get,
            commands::chat::chat_grid_save,
            window_buttons::window_buttons_visible,
            window_buttons::window_is_fullscreen,
            commands::app_update::update_pending,
            commands::app_update::update_install,
            browser::browser_show,
            browser::browser_hide,
            browser::browser_navigate,
            browser::browser_back,
            browser::browser_forward,
            browser::browser_reload,
            browser::browser_poll,
            browser::browser_open_external,
        ]))
        .build(tauri::generate_context!())
        .expect("error while building the Codexis IDE")
        .run(|app, event| {
            // * No turn may outlive the app: its CLI (and the background tasks it holds) is stopped.
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<terminal::Terminals>().close_all();
                app.state::<commands::agent::TurnRegistry>().stop_all();
                app.state::<language_server::LanguageServers>().stop_all();
                app.state::<commands::background::BackgroundStore>()
                    .stop_all();
            }
        });
}
