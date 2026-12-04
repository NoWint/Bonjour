use thiserror::Error;

#[derive(Error, Debug)]
#[allow(dead_code)]
pub enum LauncherError {
    #[error("HTTP request failed: {0}")]
    Http(#[from] reqwest::Error),

    #[error("HTTP {status} error for {url}")]
    HttpError { status: u16, url: String },

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("URL parse error: {0}")]
    Url(#[from] url::ParseError),

    #[error("Java not found")]
    JavaNotFound,

    #[error("Version not found: {0}")]
    VersionNotFound(String),

    #[error("Download failed after 3 retries: {0}")]
    DownloadFailed(String),

    #[error("SHA1 verification failed for {0}")]
    Sha1Mismatch(String),

    #[error("Launch failed: {0}")]
    LaunchFailed(String),

    #[error("Game crashed with exit code {0}")]
    GameCrashed(i32),

    #[error("Authentication failed: {0}")]
    AuthFailed(String),

    #[error("Not enough disk space: need {required}MB, have {available}MB")]
    DiskSpace { required: u64, available: u64 },

    #[error("Invalid configuration: {0}")]
    InvalidConfig(String),

    #[error("ZIP error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("Encryption error: {0}")]
    Encryption(String),

    #[error("Decryption error: {0}")]
    Decryption(String),

    #[error("Security validation failed: {0}")]
    SecurityValidation(String),

    #[error("Sandbox error: {0}")]
    SandboxError(String),

    #[error("Audit log error: {0}")]
    AuditLog(String),

    #[error("Terracotta is not installed")]
    TerracottaNotInstalled,

    #[error("Terracotta is not running")]
    TerracottaNotRunning,

    #[error("Asset index not found: {0}")]
    AssetIndexNotFound(String),

    #[error("Instance not ready: {0}")]
    InstanceNotReady(String),

    #[error("Task join failed: {0}")]
    TaskJoinFailed(String),

    #[error("Semaphore acquire failed: {0}")]
    SemaphoreAcquireFailed(String),

    #[error("Authentication expired: {0}")]
    AuthExpired(String),

    #[error("The active account or its session changed. Please retry the operation.")]
    AuthSessionChanged,

    #[error("Rate limited, retry after {retry_after:?} seconds")]
    RateLimited { retry_after: Option<u64> },

    #[error("Network unreachable")]
    NetworkUnreachable,

    #[error("Disk full at {path}: need {required}MB, have {available}MB")]
    DiskFull { path: String, required: u64, available: u64 },

    #[error("Mod conflict: {mod_a} conflicts with {mod_b} — {reason}")]
    ModConflict { mod_a: String, mod_b: String, reason: String },

    #[error("Version incompatible: required {required}, actual {actual}")]
    VersionIncompatible { required: String, actual: String },

    #[error("Instance locked: {0}")]
    InstanceLocked(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Server connection failed: {0}")]
    ServerConnectionFailed(String),

    #[error("Configuration error: {0}")]
    ConfigError(String),

    #[error("Workflow error: {0}")]
    WorkflowError(String),

    #[error("Workflow not found: {0}")]
    WorkflowNotFound(String),

    #[error("Workflow step failed: {step} — {reason}")]
    WorkflowStepFailed { step: String, reason: String },

    #[error("Crash watcher error: {0}")]
    CrashWatcherError(String),

    #[error("Mod compatibility error: {0}")]
    ModCompatError(String),

    #[error("Modpack plan validation failed: {0}")]
    ModpackPlanValidation(String),

    #[error("Crash knowledge base error: {0}")]
    CrashKnowledgeError(String),

    #[error("Mod scan error: {0}")]
    ModScan(String),

    #[error("Fingerprint calculation error: {0}")]
    FingerprintCalculation(String),

    #[error("Database error: {0}")]
    Database(String),

    #[error("URL config error: {0}")]
    UrlConfig(String),

    #[error("Server ping error: {0}")]
    ServerPing(String),

    #[error("File watch error: {0}")]
    FileWatch(String),

    #[error("{0}")]
    Other(String),
}

impl LauncherError {
    pub fn error_code(&self) -> &str {
        match self {
            Self::Http(_) => "HTTP_ERROR",
            Self::HttpError { .. } => "HTTP_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::Json(_) => "JSON_ERROR",
            Self::Url(_) => "URL_ERROR",
            Self::JavaNotFound => "JAVA_NOT_FOUND",
            Self::VersionNotFound(_) => "VERSION_NOT_FOUND",
            Self::DownloadFailed(_) => "DOWNLOAD_FAILED",
            Self::Sha1Mismatch(_) => "SHA1_MISMATCH",
            Self::LaunchFailed(_) => "LAUNCH_FAILED",
            Self::GameCrashed(_) => "GAME_CRASHED",
            Self::AuthFailed(_) => "AUTH_FAILED",
            Self::DiskSpace { .. } => "DISK_SPACE",
            Self::InvalidConfig(_) => "INVALID_CONFIG",
            Self::Zip(_) => "ZIP_ERROR",
            Self::Encryption(_) => "ENCRYPTION_ERROR",
            Self::Decryption(_) => "DECRYPTION_ERROR",
            Self::SecurityValidation(_) => "SECURITY_VALIDATION",
            Self::SandboxError(_) => "SANDBOX_ERROR",
            Self::AuditLog(_) => "AUDIT_LOG_ERROR",
            Self::TerracottaNotInstalled => "TERRACOTTA_NOT_INSTALLED",
            Self::TerracottaNotRunning => "TERRACOTTA_NOT_RUNNING",
            Self::AssetIndexNotFound(_) => "ASSET_INDEX_NOT_FOUND",
            Self::InstanceNotReady(_) => "INSTANCE_NOT_READY",
            Self::TaskJoinFailed(_) => "TASK_JOIN_FAILED",
            Self::SemaphoreAcquireFailed(_) => "SEMAPHORE_ACQUIRE_FAILED",
            Self::AuthExpired(_) => "AUTH_EXPIRED",
            Self::AuthSessionChanged => "AUTH_SESSION_CHANGED",
            Self::RateLimited { .. } => "RATE_LIMITED",
            Self::NetworkUnreachable => "NETWORK_UNREACHABLE",
            Self::DiskFull { .. } => "DISK_FULL",
            Self::ModConflict { .. } => "MOD_CONFLICT",
            Self::VersionIncompatible { .. } => "VERSION_INCOMPATIBLE",
            Self::InstanceLocked(_) => "INSTANCE_LOCKED",
            Self::InvalidInput(_) => "INVALID_INPUT",
            Self::ServerConnectionFailed(_) => "SERVER_CONNECTION_FAILED",
            Self::ConfigError(_) => "CONFIG_ERROR",
            Self::WorkflowError(_) => "WORKFLOW_ERROR",
            Self::WorkflowNotFound(_) => "WORKFLOW_NOT_FOUND",
            Self::WorkflowStepFailed { .. } => "WORKFLOW_STEP_FAILED",
            Self::CrashWatcherError(_) => "CRASH_WATCHER_ERROR",
            Self::ModCompatError(_) => "MOD_COMPAT_ERROR",
            Self::ModpackPlanValidation(_) => "MODPACK_PLAN_VALIDATION",
            Self::CrashKnowledgeError(_) => "CRASH_KNOWLEDGE_ERROR",
            Self::ModScan(_) => "MOD_SCAN",
            Self::FingerprintCalculation(_) => "FINGERPRINT_CALCULATION",
            Self::Database(_) => "DATABASE",
            Self::UrlConfig(_) => "URL_CONFIG",
            Self::ServerPing(_) => "SERVER_PING",
            Self::FileWatch(_) => "FILE_WATCH",
            Self::Other(_) => "OTHER",
        }
    }

    pub fn suggestion(&self) -> Option<&str> {
        match self {
            Self::AuthExpired(_) => Some("Please re-login to refresh your credentials"),
            Self::RateLimited { .. } => Some("Wait a moment and try again"),
            Self::NetworkUnreachable => Some("Check your internet connection"),
            Self::HttpError { .. } => Some("Check your internet connection or try switching download source in settings"),
            Self::DiskFull { .. } => Some("Free up disk space or change the game directory"),
            Self::JavaNotFound => Some("Install Java or configure the Java path in settings"),
            Self::AuthFailed(_) => Some("Please re-login"),
            Self::ModConflict { .. } => Some("Remove one of the conflicting mods"),
            Self::VersionIncompatible { .. } => Some("Update the mod or use a compatible version"),
            Self::InstanceLocked(_) => Some("Wait for the current operation to finish"),
            Self::ModScan(_) => Some("Check that the mod file is valid and not corrupted"),
            Self::FingerprintCalculation(_) => Some("Ensure the file is accessible and not locked by another process"),
            Self::Database(_) => Some("Try clearing the mod cache in settings"),
            Self::UrlConfig(_) => Some("Check your network configuration"),
            Self::ServerPing(_) => Some("Check that the server address is correct and the server is online"),
            Self::FileWatch(_) => Some("Check that the directory exists and is accessible"),
            _ => None,
        }
    }

    pub fn with_context(self, ctx: &str) -> Self {
        match self {
            Self::Io(e) => Self::Io(std::io::Error::new(e.kind(), format!("{}: {}", ctx, e))),
            other => LauncherError::LaunchFailed(format!("{}: {}", ctx, other)),
        }
    }
}

impl From<tokio::task::JoinError> for LauncherError {
    fn from(e: tokio::task::JoinError) -> Self {
        LauncherError::TaskJoinFailed(e.to_string())
    }
}

impl From<tokio::sync::AcquireError> for LauncherError {
    fn from(e: tokio::sync::AcquireError) -> Self {
        LauncherError::SemaphoreAcquireFailed(e.to_string())
    }
}

impl serde::Serialize for LauncherError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::ser::Serializer,
    {
        use serde::ser::SerializeMap;
        let type_str = match self {
            LauncherError::Http(_) => "Http",
            LauncherError::HttpError { .. } => "HttpError",
            LauncherError::Io(_) => "Io",
            LauncherError::Json(_) => "Json",
            LauncherError::Url(_) => "Url",
            LauncherError::JavaNotFound => "JavaNotFound",
            LauncherError::VersionNotFound(_) => "VersionNotFound",
            LauncherError::DownloadFailed(_) => "DownloadFailed",
            LauncherError::Sha1Mismatch(_) => "Sha1Mismatch",
            LauncherError::LaunchFailed(_) => "LaunchFailed",
            LauncherError::GameCrashed(_) => "GameCrashed",
            LauncherError::AuthFailed(_) => "AuthFailed",
            LauncherError::DiskSpace { .. } => "DiskSpace",
            LauncherError::InvalidConfig(_) => "InvalidConfig",
            LauncherError::Zip(_) => "Zip",
            LauncherError::Encryption(_) => "Encryption",
            LauncherError::Decryption(_) => "Decryption",
            LauncherError::SecurityValidation(_) => "SecurityValidation",
            LauncherError::SandboxError(_) => "SandboxError",
            LauncherError::AuditLog(_) => "AuditLog",
            LauncherError::TerracottaNotInstalled => "TerracottaNotInstalled",
            LauncherError::TerracottaNotRunning => "TerracottaNotRunning",
            LauncherError::AssetIndexNotFound(_) => "AssetIndexNotFound",
            LauncherError::InstanceNotReady(_) => "InstanceNotReady",
            LauncherError::TaskJoinFailed(_) => "TaskJoinFailed",
            LauncherError::SemaphoreAcquireFailed(_) => "SemaphoreAcquireFailed",
            LauncherError::AuthExpired(_) => "AuthExpired",
            LauncherError::AuthSessionChanged => "AuthSessionChanged",
            LauncherError::RateLimited { .. } => "RateLimited",
            LauncherError::NetworkUnreachable => "NetworkUnreachable",
            LauncherError::DiskFull { .. } => "DiskFull",
            LauncherError::ModConflict { .. } => "ModConflict",
            LauncherError::VersionIncompatible { .. } => "VersionIncompatible",
            LauncherError::InstanceLocked(_) => "InstanceLocked",
            LauncherError::InvalidInput(_) => "InvalidInput",
            LauncherError::ServerConnectionFailed(_) => "ServerConnectionFailed",
            LauncherError::ConfigError(_) => "ConfigError",
            LauncherError::WorkflowError(_) => "WorkflowError",
            LauncherError::WorkflowNotFound(_) => "WorkflowNotFound",
            LauncherError::WorkflowStepFailed { .. } => "WorkflowStepFailed",
            LauncherError::CrashWatcherError(_) => "CrashWatcherError",
            LauncherError::ModCompatError(_) => "ModCompatError",
            LauncherError::ModpackPlanValidation(_) => "ModpackPlanValidation",
            LauncherError::CrashKnowledgeError(_) => "CrashKnowledgeError",
            LauncherError::ModScan(_) => "ModScan",
            LauncherError::FingerprintCalculation(_) => "FingerprintCalculation",
            LauncherError::Database(_) => "Database",
            LauncherError::UrlConfig(_) => "UrlConfig",
            LauncherError::ServerPing(_) => "ServerPing",
            LauncherError::FileWatch(_) => "FileWatch",
            LauncherError::Other(_) => "Other",
        };
        let mut map = serializer.serialize_map(Some(4))?;
        map.serialize_entry("type", type_str)?;
        map.serialize_entry("code", self.error_code())?;
        map.serialize_entry("message", &self.to_string())?;
        if let Some(s) = self.suggestion() {
            map.serialize_entry("suggestion", s)?;
        }
        map.end()
    }
}
