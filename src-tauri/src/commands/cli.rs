use crate::auth;
use crate::error::LauncherError;
use crate::instance;
use crate::AppState;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct BatteryStatus {
    pub on_battery: bool,
    pub percentage: f32,
    pub charging: bool,
}

#[tauri::command]
pub async fn cli_launch(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    control: tauri::State<'_, crate::download::queue::DownloadControlState>,
    crash_watchers: tauri::State<'_, crate::crash_watcher::CrashWatcherState>,
    instance_id: String,
) -> Result<(), LauncherError> {
    let inst = instance::manager::get_instance(&instance_id)?
        .ok_or_else(|| LauncherError::InstanceNotReady(format!("Instance not found: {}", instance_id)))?;

    tracing::info!("CLI launch: {} ({})", inst.name, inst.id);

    let account = auth::token_store::AccountStore::load()
        .ok()
        .and_then(|s| s.get_active().cloned())
        .ok_or_else(|| LauncherError::AuthFailed("No active account".to_string()))?;

    crate::commands::launch::launch_game(
        app, state, control, crash_watchers,
        inst.version_id,
        inst.version_url,
        account.username,
        account.uuid,
        account.access_token,
        Some(inst.max_memory),
        Some(inst.min_memory),
        inst.java_path,
        inst.jvm_args,
        Some(instance_id),
    )
    .await
}

#[tauri::command]
pub async fn get_battery_status() -> Result<BatteryStatus, LauncherError> {
    use starship_battery::{Manager, State, units::ratio::percent};

    let manager = match Manager::new() {
        Ok(m) => m,
        Err(_) => {
            return Ok(BatteryStatus {
                on_battery: false,
                percentage: 100.0,
                charging: true,
            });
        }
    };

    let mut battery_iter = match manager.batteries() {
        Ok(b) => b,
        Err(_) => {
            return Ok(BatteryStatus {
                on_battery: false,
                percentage: 100.0,
                charging: true,
            });
        }
    };

    match battery_iter.next() {
        Some(Ok(bat)) => {
            let percentage = bat.state_of_charge().get::<percent>();
            let state = bat.state();
            Ok(BatteryStatus {
                on_battery: state == State::Discharging,
                percentage,
                charging: state == State::Charging,
            })
        }
        _ => Ok(BatteryStatus {
            on_battery: false,
            percentage: 100.0,
            charging: true,
        }),
    }
}
