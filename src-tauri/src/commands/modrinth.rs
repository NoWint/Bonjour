use crate::content;
use crate::error::LauncherError;
use crate::modrinth;
use crate::{CompatibilityReport, ModRef};

fn validate_compatibility_request(
    mods: &[ModRef],
    game_version: &str,
    loader_type: &str,
) -> Result<(), LauncherError> {
    if game_version.trim().is_empty() || game_version.len() > 32 {
        return Err(LauncherError::InvalidInput("A valid Minecraft version is required".into()));
    }
    if !matches!(loader_type, "fabric" | "forge" | "neoforge" | "quilt") {
        return Err(LauncherError::InvalidInput("Unsupported mod loader".into()));
    }
    if mods.len() > 200 {
        return Err(LauncherError::InvalidInput("At most 200 mods can be checked at once".into()));
    }
    for item in mods {
        if item.slug.trim().is_empty() || item.slug.len() > 128 {
            return Err(LauncherError::InvalidInput("Every mod must have a valid project slug".into()));
        }
        if !matches!(item.source.as_str(), "modrinth" | "curseforge") {
            return Err(LauncherError::InvalidInput(format!(
                "Unsupported source for mod {}",
                item.slug
            )));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn check_mod_compatibility(
    mods: Vec<ModRef>,
    game_version: String,
    loader_type: Option<String>,
) -> Result<CompatibilityReport, LauncherError> {
    let loader_type = loader_type.as_deref().unwrap_or("fabric");
    validate_compatibility_request(&mods, &game_version, loader_type)?;
    crate::mod_compat::check_compatibility(&mods, &game_version, loader_type).await
}


#[tauri::command]
pub async fn search_mods(
    query: String,
    game_version: Option<String>,
    loader: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> Result<(Vec<modrinth::ModResult>, u64), LauncherError> {
    modrinth::search_mods(
        &query,
        game_version.as_deref(),
        loader.as_deref(),
        limit.unwrap_or(20),
        offset.unwrap_or(0),
    ).await
}

#[tauri::command]
pub async fn get_popular_mods(
    game_version: Option<String>,
    limit: Option<u64>,
) -> Result<Vec<modrinth::ModResult>, LauncherError> {
    modrinth::get_popular_mods(
        game_version.as_deref(),
        limit.unwrap_or(20),
    ).await
}

#[tauri::command]
pub async fn get_mod_details(slug: String) -> Result<modrinth::ModResult, LauncherError> {
    modrinth::get_mod(&slug).await
}

#[tauri::command]
pub async fn get_mod_versions(
    slug: String,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<modrinth::ModVersion>, LauncherError> {
    modrinth::get_mod_versions(
        &slug,
        game_version.as_deref(),
        loader.as_deref(),
    ).await
}

#[tauri::command]
pub async fn install_mod(
    file_url: String,
    filename: String,
    instance_id: String,
    sha1: Option<String>,
) -> Result<String, LauncherError> {
    modrinth::download_mod_file(&file_url, &filename, &instance_id, sha1.as_deref()).await
}

#[tauri::command]
pub async fn get_version_by_id(version_id: String) -> Result<modrinth::ModVersion, LauncherError> {
    modrinth::get_version_by_id(&version_id).await
}

#[tauri::command]
pub async fn install_content(
    app: tauri::AppHandle,
    control: tauri::State<'_, crate::download::queue::DownloadControlState>,
    file_url: String,
    filename: String,
    instance_id: String,
    content_type: Option<String>,
    sha1: Option<String>,
    slug: Option<String>,
    version_id: Option<String>,
    source: Option<String>,
    task_id: Option<String>,
) -> Result<String, LauncherError> {
    let task_id = task_id.as_deref().unwrap_or("");
    let ct = content_type.as_deref().unwrap_or("mod");
    let src = source.as_deref().unwrap_or("modrinth");
    let download_result = modrinth::download_content_file_controlled(
        &file_url,
        &filename,
        &instance_id,
        ct,
        sha1.as_deref(),
        slug.as_deref(),
        Some(&app),
        &control,
        task_id,
    ).await;
    control.clear_cancelled(task_id);
    let result = download_result?;

    if let Some(ref s) = slug {
        if let Err(e) = content::record_install(&instance_id, &filename, s, version_id.as_deref(), ct, src) {
            tracing::warn!("Failed to record install metadata: {}", e);
        }
    }

    if ct == "mod" {
        let mods_dir = crate::platform::paths::get_instance_mods_dir(&instance_id);
        let mod_count = if mods_dir.exists() {
            std::fs::read_dir(&mods_dir)
                .map(|d| d.filter_map(|e| e.ok()).filter(|e| {
                    e.path().extension().map(|ext| ext == "jar").unwrap_or(false)
                }).count())
                .unwrap_or(0)
        } else {
            0
        };
        if mod_count >= 10 {
            crate::commands::achievement::try_unlock_achievement(&app, "install_10_mods");
        }
    }

    Ok(result)
}
