use crate::error::LauncherError;
use sha1::{Digest, Sha1};
use sha2::Sha256;
use std::io::Read;
use std::path::Path;

pub fn verify_file_sha1(path: &Path, expected_sha1: &str) -> Result<(), LauncherError> {
    let file = std::fs::File::open(path).map_err(|e| {
        LauncherError::Sha1Mismatch(format!(
            "cannot read file {}: {}",
            path.display(),
            e
        ))
    })?;
    let mut reader = std::io::BufReader::new(file);
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = reader.read(&mut buf).map_err(|e| {
            LauncherError::Sha1Mismatch(format!("cannot read file {}: {}", path.display(), e))
        })?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    let actual_sha1 = hex::encode(hasher.finalize());

    if actual_sha1.eq_ignore_ascii_case(expected_sha1) {
        Ok(())
    } else {
        Err(LauncherError::Sha1Mismatch(format!(
            "file {} expected {} but got {}",
            path.display(),
            expected_sha1,
            actual_sha1
        )))
    }
}

// Used in tests only
#[allow(dead_code)]
pub fn compute_sha1(data: &[u8]) -> String {
    let mut hasher = Sha1::new();
    hasher.update(data);
    let result = hasher.finalize();
    hex::encode(result)
}

pub fn file_exists_and_valid(path: &Path, expected_sha1: &str, expected_size: u64, strict: bool) -> bool {
    if !path.exists() {
        return false;
    }

    if expected_size > 0 {
        if let Ok(metadata) = std::fs::metadata(path) {
            if metadata.len() != expected_size {
                return false;
            }
        } else {
            return false;
        }
    }

    if expected_sha1.is_empty() {
        if strict {
            let msg = format!("Rejected file without SHA1 hash in strict mode: {}", path.display());
            let _ = crate::security::audit::log_audit(
                crate::security::audit::AuditLevel::Warn,
                crate::security::audit::AuditCategory::Download,
                &msg,
                None,
            );
            return false;
        }
        return true;
    }

    verify_file_sha1(path, expected_sha1).is_ok()
}

pub async fn verify_file_sha1_async(path: impl AsRef<std::path::Path> + Send + 'static, expected_sha1: String) -> Result<(), LauncherError> {
    tokio::task::spawn_blocking(move || verify_file_sha1(path.as_ref(), &expected_sha1)).await?
}

pub fn verify_file_sha256(path: &Path, expected_sha256: &str) -> Result<(), LauncherError> {
    let file = std::fs::File::open(path).map_err(|e| {
        LauncherError::Sha1Mismatch(format!(
            "cannot read file {}: {}",
            path.display(),
            e
        ))
    })?;
    let mut reader = std::io::BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = reader.read(&mut buf).map_err(|e| {
            LauncherError::Sha1Mismatch(format!("cannot read file {}: {}", path.display(), e))
        })?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    let actual_sha256 = hex::encode(hasher.finalize());

    if actual_sha256.eq_ignore_ascii_case(expected_sha256) {
        Ok(())
    } else {
        Err(LauncherError::Sha1Mismatch(format!(
            "file {} SHA256 expected {} but got {}",
            path.display(),
            expected_sha256,
            actual_sha256
        )))
    }
}

#[allow(dead_code)]
pub fn compute_sha256(data: &[u8]) -> String {
    use sha2::Digest;
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

pub async fn verify_file_sha256_async(path: impl AsRef<std::path::Path> + Send + 'static, expected_sha256: String) -> Result<(), LauncherError> {
    tokio::task::spawn_blocking(move || verify_file_sha256(path.as_ref(), &expected_sha256)).await?
}

pub fn file_exists_and_valid_sha256(path: &Path, expected_sha256: &str, expected_size: u64, strict: bool) -> bool {
    if !path.exists() {
        return false;
    }

    if expected_size > 0 {
        if let Ok(metadata) = std::fs::metadata(path) {
            if metadata.len() != expected_size {
                return false;
            }
        } else {
            return false;
        }
    }

    if expected_sha256.is_empty() {
        if strict {
            let msg = format!("Rejected file without SHA256 hash in strict mode: {}", path.display());
            let _ = crate::security::audit::log_audit(
                crate::security::audit::AuditLevel::Warn,
                crate::security::audit::AuditCategory::Download,
                &msg,
                None,
            );
            return false;
        }
        return true;
    }

    verify_file_sha256(path, expected_sha256).is_ok()
}
