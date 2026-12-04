use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::LauncherError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfflineAuthResult {
    pub username: String,
    pub uuid: String,
    pub access_token: String,
}

pub fn offline_login(username: &str) -> Result<OfflineAuthResult, LauncherError> {
    if username.trim().is_empty() {
        return Err(LauncherError::AuthFailed("Username cannot be empty".to_string()));
    }

    let namespace = uuid::Uuid::NAMESPACE_DNS;
    let offline_uuid = Uuid::new_v5(&namespace, format!("OfflinePlayer:{}", username).as_bytes());

    crate::security::audit::record_login("offline", true, username)?;

    Ok(OfflineAuthResult {
        username: username.trim().to_string(),
        uuid: offline_uuid.to_string().replace("-", ""),
        access_token: format!("offline_{}", Uuid::new_v4().simple()),
    })
}
