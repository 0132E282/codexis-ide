// * No extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if !codexis_ide_lib::serve_mcp_if_requested() {
        codexis_ide_lib::run()
    }
}
