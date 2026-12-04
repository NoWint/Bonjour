use crate::error::LauncherError;
use crate::platform::paths;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::LazyLock;
use parking_lot::Mutex;

static STORE_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAccount {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub account_type: String,
    pub last_used: String,
    pub expires_at: Option<String>,
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub yggdrasil_client_token: Option<String>,
    #[serde(default)]
    pub yggdrasil_server_url: Option<String>,
    #[serde(default)]
    pub yggdrasil_selected_profile: Option<String>,
    #[serde(default)]
    pub local_skin_path: Option<String>,
    #[serde(default)]
    pub local_skin_model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AccountStore {
    pub accounts: Vec<StoredAccount>,
    pub active_account_id: Option<String>,
}

impl AccountStore {
    fn path() -> std::path::PathBuf {
        paths::get_config_dir().join("accounts.json")
    }

    pub fn load() -> Result<Self, LauncherError> {
        let path = Self::path();
        if !path.exists() {
            return Ok(AccountStore::default());
        }
        let content = std::fs::read_to_string(&path)?;
        let store: AccountStore = serde_json::from_str(&content)?;
        Ok(store)
    }

    pub fn save(&self) -> Result<(), LauncherError> {
        let path = Self::path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let content = serde_json::to_string_pretty(self)?;
        std::fs::write(&path, content)?;
        Ok(())
    }

    pub fn upsert_account(&mut self, account: StoredAccount) -> Result<(), LauncherError> {
        let _lock = STORE_LOCK.lock();
        let mut store = Self::load()?;
        if let Some(existing) = store.accounts.iter_mut().find(|a| a.id == account.id) {
            *existing = account;
        } else {
            store.accounts.push(account);
        }
        store.save()
    }

    pub fn remove_account(&mut self, id: &str) -> Result<(), LauncherError> {
        let _lock = STORE_LOCK.lock();
        let mut store = Self::load()?;
        store.accounts.retain(|a| a.id != id);
        if store.active_account_id.as_deref() == Some(id) {
            store.active_account_id = store.accounts.first().map(|a| a.id.clone());
        }
        store.save()
    }

    pub fn set_active(&mut self, id: &str) -> Result<(), LauncherError> {
        let _lock = STORE_LOCK.lock();
        let mut store = Self::load()?;
        if store.accounts.iter().any(|a| a.id == id) {
            store.active_account_id = Some(id.to_string());
            store.save()
        } else {
            Err(LauncherError::AuthFailed("Account not found".to_string()))
        }
    }

    pub fn get_active(&self) -> Option<&StoredAccount> {
        self.active_account_id
            .as_ref()
            .and_then(|id| self.accounts.iter().find(|a| &a.id == id))
    }
}

pub async fn refresh_microsoft_token(
    refresh_token: &str,
) -> Result<(String, String, Option<u64>), LauncherError> {
    let client = crate::http_client::build_client();
    let mut params = HashMap::new();
    // 复用 microsoft::CLIENT_ID，避免两处硬编码不同步。
    params.insert("client_id", crate::auth::microsoft::CLIENT_ID);
    params.insert("refresh_token", refresh_token);
    params.insert("grant_type", "refresh_token");
    params.insert("scope", "XboxLive.signin offline_access");

    let resp: serde_json::Value = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
        .form(&params)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    finish_microsoft_refresh(resp, refresh_token, async |access_token: &str| {
        super::microsoft::exchange_minecraft_session(client, access_token).await
    })
    .await
}

async fn finish_microsoft_refresh(
    resp: serde_json::Value,
    refresh_token: &str,
    exchange: impl AsyncFnOnce(&str) -> Result<(String, Option<u64>), LauncherError>,
) -> Result<(String, String, Option<u64>), LauncherError> {
    let access_token = resp["access_token"]
        .as_str()
        .ok_or_else(|| LauncherError::AuthFailed("Missing access_token in refresh".to_string()))?;
    let new_refresh_token = resp["refresh_token"]
        .as_str()
        .unwrap_or(refresh_token)
        .to_string();
    let (minecraft_token, expires_in) = exchange(access_token).await?;
    Ok((minecraft_token, new_refresh_token, expires_in))
}

pub async fn ensure_fresh_token() -> Result<Option<String>, LauncherError> {
    let (account_id, account_type, access_token, refresh_token, yggdrasil_server_url, yggdrasil_client_token, expires_at) = {
        let _lock = STORE_LOCK.lock();
        let store = AccountStore::load()?;
        let active_id = match store.active_account_id {
            Some(ref id) => id.clone(),
            None => return Ok(None),
        };
        match store.accounts.iter().find(|a| a.id == active_id) {
            Some(acct) => (
                acct.id.clone(),
                acct.account_type.clone(),
                acct.access_token.clone(),
                acct.refresh_token.clone(),
                acct.yggdrasil_server_url.clone(),
                acct.yggdrasil_client_token.clone(),
                acct.expires_at.clone(),
            ),
            None => return Ok(None),
        }
    };

    let needs_refresh = expires_at.as_ref().map_or(true, |exp| {
        chrono::DateTime::parse_from_rfc3339(exp)
            .map(|dt| {
                let utc_dt: chrono::DateTime<chrono::Utc> = dt.into();
                chrono::Utc::now() + chrono::Duration::minutes(10) >= utc_dt
            })
            .unwrap_or(true)
    });

    if !needs_refresh {
        return Ok(Some(access_token));
    }

    match account_type.as_str() {
        "microsoft" => {
            let rt = match refresh_token {
                Some(rt) => rt,
                None => return Ok(None),
            };
            let (new_access, new_refresh, expires_in) = refresh_microsoft_token(&rt).await?;
            let _lock = STORE_LOCK.lock();
            let mut store = AccountStore::load()?;
            let acct = refresh_target(&mut store, &account_id, &access_token)?;
            acct.access_token = new_access.clone();
            acct.refresh_token = Some(new_refresh);
            let now = chrono::Utc::now();
            let expires_at = expires_in
                .and_then(|seconds| i64::try_from(seconds).ok())
                .and_then(chrono::Duration::try_seconds)
                .and_then(|ttl| now.checked_add_signed(ttl))
                .unwrap_or_else(|| now + chrono::Duration::minutes(50));
            acct.expires_at = Some(expires_at.to_rfc3339());
            store.save()?;
            Ok(Some(new_access))
        }
        "yggdrasil" => {
            let server_url = match yggdrasil_server_url {
                Some(u) => u,
                None => return Ok(None),
            };
            let client_token = match yggdrasil_client_token {
                Some(t) => t,
                None => return Ok(None),
            };
            match crate::auth::yggdrasil::refresh_token(&server_url, &access_token, &client_token).await {
                Ok((new_access, new_client_token, new_profile)) => {
                    let _lock = STORE_LOCK.lock();
                    let mut store = AccountStore::load()?;
                    let acct = refresh_target(&mut store, &account_id, &access_token)?;
                    acct.access_token = new_access.clone();
                    acct.yggdrasil_client_token = Some(new_client_token);
                    if let Some(p) = new_profile {
                        acct.username = p.name;
                        acct.yggdrasil_selected_profile = Some(p.id);
                    }
                    let now = chrono::Utc::now();
                    acct.expires_at = Some((now + chrono::Duration::hours(24)).to_rfc3339());
                    store.save()?;
                    Ok(Some(new_access))
                }
                Err(e) => {
                    tracing::warn!("Yggdrasil token refresh failed: {}", e);
                    Err(e)
                }
            }
        }
        _ => Ok(None),
    }
}

fn refresh_target<'a>(
    store: &'a mut AccountStore,
    account_id: &str,
    access_token: &str,
) -> Result<&'a mut StoredAccount, LauncherError> {
    if store.active_account_id.as_deref() != Some(account_id) {
        return Err(LauncherError::AuthSessionChanged);
    }
    store.accounts.iter_mut()
        .find(|account| account.id == account_id && account.access_token == access_token)
        .ok_or(LauncherError::AuthSessionChanged)
}
