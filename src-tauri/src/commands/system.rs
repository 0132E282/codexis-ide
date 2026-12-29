//! Commands that read live machine resource information for the Usage page.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use sysinfo::{CpuRefreshKind, Pid, ProcessRefreshKind, ProcessesToUpdate, System};

static RESOURCE_SYSTEM: OnceLock<Mutex<System>> = OnceLock::new();
/// Most child processes listed; a runaway tree must not flood the page.
const MAX_CHILD_PROCESSES: usize = 60;

/// One process started by the Codexis IDE (a terminal shell, an AI CLI, a language server), directly or further down.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChildProcessUsage {
    pub pid: u32,
    pub parent_pid: u32,
    /// Process name as the system reports it (`zsh`, `claude`, `node`).
    pub name: String,
    /// CPU use across all logical cores, in percent.
    pub cpu_percent: f32,
    pub memory_bytes: u64,
}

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
    /// Processes below the Codexis IDE process, parents before their children.
    pub child_processes: Vec<ChildProcessUsage>,
}

/// The processes below `root` in `parents` (pid, parent pid), breadth first and at most `limit` of them.
pub fn descendants(root: u32, parents: &[(u32, u32)], limit: usize) -> Vec<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();

    for &(pid, parent) in parents {
        if pid != parent {
            children.entry(parent).or_default().push(pid);
        }
    }

    for list in children.values_mut() {
        list.sort_unstable();
    }

    let mut found = Vec::new();
    let mut queue = std::collections::VecDeque::from([root]);

    while let Some(pid) = queue.pop_front() {
        for &child in children.get(&pid).map_or(&[][..], Vec::as_slice) {
            if found.len() >= limit {
                return found;
            }

            if child != root && !found.contains(&child) {
                found.push(child);
                queue.push_back(child);
            }
        }
    }

    found
}

/// Returns a live system resource snapshot without reading project data; read off the UI thread, as listing the processes takes a few milliseconds.
#[tauri::command]
pub async fn machine_resources_snapshot() -> Result<MachineResourcesSnapshot, String> {
    tauri::async_runtime::spawn_blocking(read_snapshot)
        .await
        .map_err(|_| "system_resources.unavailable".to_string())?
}

fn read_snapshot() -> Result<MachineResourcesSnapshot, String> {
    let shared = match RESOURCE_SYSTEM.get() {
        Some(shared) => shared,
        None => {
            let mut system =
                System::new().map_err(|_| "system_resources.unavailable".to_string())?;
            system.refresh_cpu_list(CpuRefreshKind::everything());
            RESOURCE_SYSTEM.get_or_init(|| Mutex::new(system))
        }
    };
    let mut system = shared
        .lock()
        .map_err(|_| "system_resources.unavailable".to_string())?;

    let process_id = Pid::from_u32(std::process::id());
    system.refresh_cpu_all();
    system.refresh_memory();
    // * Every process, CPU and memory only, to find the ones the IDE started.
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_cpu().with_memory(),
    );

    let cpu_cores = system.cpus().len().max(1);
    let core_count = cpu_cores as f32;
    let process = system.process(process_id);
    let load_average_1m = System::load_average().ok().map(|load| load.one);

    let parents: Vec<(u32, u32)> = system
        .processes()
        .iter()
        .filter_map(|(pid, process)| Some((pid.as_u32(), process.parent()?.as_u32())))
        .collect();
    let child_processes = descendants(process_id.as_u32(), &parents, MAX_CHILD_PROCESSES)
        .into_iter()
        .filter_map(|pid| {
            let process = system.process(Pid::from_u32(pid))?;

            Some(ChildProcessUsage {
                pid,
                parent_pid: process.parent().map_or(0, Pid::as_u32),
                name: process.name().to_string_lossy().into_owned(),
                cpu_percent: process.cpu_usage() / core_count,
                memory_bytes: process.memory(),
            })
        })
        .collect();

    Ok(MachineResourcesSnapshot {
        cpu_percent: system.global_cpu_usage() / core_count,
        process_cpu_percent: process.map(|value| value.cpu_usage() / core_count),
        total_memory_bytes: system.total_memory(),
        used_memory_bytes: system.used_memory(),
        available_memory_bytes: system.available_memory(),
        process_memory_bytes: process.map(|value| value.memory()),
        cpu_cores,
        load_average_1m,
        child_processes,
    })
}
