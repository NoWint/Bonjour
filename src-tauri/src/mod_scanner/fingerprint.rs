use std::path::Path;
use crate::error::LauncherError;

const M: u32 = 1540483477;
const SEED: u32 = 1;

fn strip_whitespace(data: &[u8]) -> Vec<u8> {
    data.iter().copied().filter(|&b| b != 0x09 && b != 0x0A && b != 0x0D && b != 0x20).collect()
}

pub fn curseforge_fingerprint(data: &[u8]) -> u32 {
    let normalized = strip_whitespace(data);
    let len = normalized.len() as u32;
    if len == 0 { return 0; }
    let mut h: u32 = SEED ^ len;
    let mut i = 0;
    while i + 4 <= normalized.len() {
        let k = u32::from_le_bytes([normalized[i], normalized[i+1], normalized[i+2], normalized[i+3]]);
        h = h.wrapping_add(k);
        h = h.wrapping_mul(M);
        h ^= h >> 16;
        i += 4;
    }
    let remainder = normalized.len() - i;
    if remainder > 0 {
        let mut k: u32 = 0;
        for j in 0..remainder { k |= (normalized[i+j] as u32) << (j * 8); }
        h = h.wrapping_add(k);
        h = h.wrapping_mul(M);
        h ^= h >> 16;
    }
    h = h.wrapping_mul(M);
    h ^= h >> 13;
    h = h.wrapping_mul(M);
    h ^= h >> 15;
    h
}

pub fn curseforge_fingerprint_file(path: &Path) -> Result<u32, LauncherError> {
    let data = std::fs::read(path)
        .map_err(|e| LauncherError::FingerprintCalculation(format!("Failed to read file {:?}: {}", path, e)))?;
    Ok(curseforge_fingerprint(&data))
}
