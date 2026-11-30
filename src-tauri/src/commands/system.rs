//! Commands that read live machine resource information for the Usage page.

use serde::Serialize;
use std::sync::{Mutex, OnceLock};
use sysinfo::{CpuRefreshKind, Pid, ProcessesToUpdate, System};

static RESOURCE_SYSTEM: OnceLock<Mutex<System>> = OnceLock::new();

/// Live CPU and memory usage for the system and the Codexis IDE process.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineResourcesSnapshot {
    /// Average system CPU use across all logical cores, in percent.
    pub cpu_percent: f32,
    /// Average Codexis IDE process CPU use across all logical cores, in percent.
    pub process_cpu_percent: Option<f32>,
    /// Total physical memory, in bytes.
    pub total_memory_bytes: u64,
    /// Used physical memory, in bytes.
    pub used_memory_bytes: u64,
    /// Available physical memory, in bytes.
    pub available_memory_bytes: u64,
    /// Codexis IDE process memory, in bytes.
    pub process_memory_bytes: Option<u64>,
    /// Number of logical CPU cores.
    pub cpu_cores: usize,
    /// System load average over the last minute.
    pub load_average_1m: Option<f64>,
}

/// Returns a live system resource snapshot without reading project data.
#[tauri::command]
pub fn machine_resources_snapshot() -> Result<MachineResourcesSnapshot, String> {
    let mut system = RESOURCE_SYSTEM
        .get_or_init(|| {
            let mut system = System::new();
            system.refresh_cpu_list(CpuRefreshKind::everything());
            Mutex::new(system)
        })
        .lock()
        .map_err(|_| "system_resources.unavailable".to_string())?;

    let process_id = Pid::from_u32(std::process::id());
    system.refresh_cpu_all();
    system.refresh_memory();
    system.refresh_processes(ProcessesToUpdate::Some(&[process_id]), false);

    let cpu_cores = system.cpus().len().max(1);
    let core_count = cpu_cores as f32;
    let process = system.process(process_id);
    let load_average_1m = if cfg!(target_os = "windows") {
        None
    } else {
        Some(System::load_average().one)
    };

    Ok(MachineResourcesSnapshot {
        cpu_percent: system.global_cpu_usage() / core_count,
        process_cpu_percent: process.map(|value| value.cpu_usage() / core_count),
        total_memory_bytes: system.total_memory(),
        used_memory_bytes: system.used_memory(),
        available_memory_bytes: system.available_memory(),
        process_memory_bytes: process.map(|value| value.memory()),
        cpu_cores,
        load_average_1m,
    })
}
