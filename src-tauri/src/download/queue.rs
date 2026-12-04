use crate::config;
use crate::download::source;
use crate::download::verifier;
use crate::error::LauncherError;
use crate::platform::paths;
use futures_util::StreamExt;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;

const MAX_RETRIES: u32 = 3;
const RETRY_BASE_DELAY_MS: u64 = 500;

fn compute_speed_eta(downloaded: u64, total: u64, elapsed: std::time::Duration) -> (u64, u64) {
    if downloaded == 0 || elapsed.as_millis() < 100 {
        return (0, 0);
    }
    let bytes_per_second = (downloaded as f64 / elapsed.as_secs_f64()) as u64;
    let remaining = total.saturating_sub(downloaded);
    let eta_seconds = remaining.checked_div(bytes_per_second).unwrap_or(0);
    (bytes_per_second, eta_seconds)
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadProgress {
    pub url: String,
    pub downloaded: u64,
    pub total: u64,
    pub finished: bool,
    pub error: Option<String>,
    pub bytes_per_second: u64,
    pub eta_seconds: u64,
}

#[derive(Debug, Clone)]
pub struct DownloadTask {
    pub url: String,
    pub target_path: PathBuf,
    pub sha1: String,
    pub size: u64,
}

impl DownloadTask {
    pub fn new(url: impl Into<String>, target_path: impl Into<PathBuf>, sha1: impl Into<String>, size: u64) -> Self {
        DownloadTask {
            url: url.into(),
            target_path: target_path.into(),
            sha1: sha1.into(),
            size,
        }
    }

    pub fn is_already_valid(&self) -> bool {
        verifier::file_exists_and_valid(&self.target_path, &self.sha1, self.size, false)
    }
}

#[derive(Clone)]
pub struct DownloadControlState {
    pub paused: Arc<std::sync::atomic::AtomicBool>,
    pub cancelled_urls: Arc<parking_lot::Mutex<HashSet<String>>>,
}

impl Default for DownloadControlState {
    fn default() -> Self {
        Self::new()
    }
}

impl DownloadControlState {
    pub fn new() -> Self {
        DownloadControlState {
            paused: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            cancelled_urls: Arc::new(parking_lot::Mutex::new(HashSet::new())),
        }
    }

    pub fn pause(&self) {
        self.paused.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn resume(&self) {
        self.paused.store(false, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn cancel(&self, url: &str) {
        self.cancelled_urls.lock().insert(url.to_string());
    }

    pub fn is_cancelled(&self, url: &str) -> bool {
        self.cancelled_urls.lock().contains(url)
    }

    pub fn clear_cancelled(&self, url: &str) {
        self.cancelled_urls.lock().remove(url);
    }
}


pub struct DownloadQueue {
    client: reqwest::Client,
    semaphore: Arc<Semaphore>,
    event_callback: Option<Arc<dyn Fn(DownloadProgress) + Send + Sync>>,
    paused: Arc<std::sync::atomic::AtomicBool>,
    cancelled_urls: Arc<parking_lot::Mutex<HashSet<String>>>,
}

impl DownloadQueue {
    pub fn new() -> Self {
        Self::with_control(DownloadControlState::new())
    }

    pub fn with_control(control: DownloadControlState) -> Self {
        let max_concurrent = config::get_max_concurrent_downloads().clamp(1, 64);
        DownloadQueue {
            client: crate::http_client::build_download_client().clone(),
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
            event_callback: None,
            paused: control.paused,
            cancelled_urls: control.cancelled_urls,
        }
    }

    pub fn with_callback<F>(mut self, callback: F) -> Self
    where
        F: Fn(DownloadProgress) + Send + Sync + 'static,
    {
        self.event_callback = Some(Arc::new(callback));
        self
    }

    fn emit_progress(&self, progress: DownloadProgress) {
        if let Some(ref cb) = self.event_callback {
            cb(progress);
        }
    }

    pub fn pause(&self) {
        self.paused.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn resume(&self) {
        self.paused.store(false, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn cancel(&self, url: &str) {
        self.cancelled_urls.lock().insert(url.to_string());
    }

    pub fn is_cancelled(&self, url: &str) -> bool {
        self.cancelled_urls.lock().contains(url)
    }

    pub fn clear_cancelled(&self, url: &str) {
        self.cancelled_urls.lock().remove(url);
    }

    async fn wait_while_paused(&self, url: &str) -> Result<(), LauncherError> {
        while self.paused.load(std::sync::atomic::Ordering::SeqCst) {
            if self.is_cancelled(url) {
                return Err(LauncherError::DownloadFailed("cancelled".into()));
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        if self.is_cancelled(url) {
            return Err(LauncherError::DownloadFailed("cancelled".into()));
        }
        Ok(())
    }

    pub async fn download_single(&self, task: &DownloadTask) -> Result<(), LauncherError> {
        if self.is_cancelled(&task.url) {
            return Err(LauncherError::DownloadFailed("cancelled".to_string()));
        }

        let existing = task.clone();
        if tokio::task::spawn_blocking(move || existing.is_already_valid()).await? {
            self.emit_progress(DownloadProgress {
                url: task.url.clone(),
                downloaded: task.size,
                total: task.size,
                finished: true,
                error: None,
                bytes_per_second: 0,
                eta_seconds: 0,
            });
            return Ok(());
        }

        let fallback_urls = source::SourceManager::transform_with_fallback(&task.url);
        let mut last_error: Option<String> = None;

        for (source_name, transformed_url) in &fallback_urls {
            for attempt in 0..=MAX_RETRIES {
                self.wait_while_paused(&task.url).await?;

                if attempt > 0 {
                    // 退避加上限 30s，防止 max_retries 被调大时 delay 爆炸
                    // （500 * 2^9 = 256s）。加简易 jitter（系统时间纳秒取模 500ms）
                    // 防 thundering herd，避免引入 rand crate 依赖。
                    let base = RETRY_BASE_DELAY_MS
                        .saturating_mul(2u64.pow(attempt - 1))
                        .min(30_000);
                    let jitter = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.subsec_nanos() as u64 % 500)
                        .unwrap_or(0);
                    tokio::time::sleep(std::time::Duration::from_millis(base + jitter)).await;
                    tracing::warn!(
                        "Retrying download (attempt {}/{}): {}",
                        attempt,
                        MAX_RETRIES,
                        transformed_url
                    );
                }

                self.wait_while_paused(&task.url).await?;
                match self.do_download(transformed_url, task).await {
                    Ok(downloaded) => {
                        self.emit_progress(DownloadProgress {
                            url: task.url.clone(),
                            downloaded,
                            total: task.size,
                            finished: true,
                            error: None,
                            bytes_per_second: 0,
                            eta_seconds: 0,
                        });
                        return Ok(());
                    }
                    Err(e) => {
                        if self.is_cancelled(&task.url) {
                            return Err(LauncherError::DownloadFailed("cancelled".into()));
                        }
                        last_error = Some(e.to_string());
                        tracing::error!(
                            "Download failed via {} (attempt {}/{}): {} - {}",
                            source_name,
                            attempt + 1,
                            MAX_RETRIES + 1,
                            transformed_url,
                            e
                        );
                    }
                }
            }

            tracing::warn!("Source {} exhausted, trying next source...", source_name);
        }

        Err(LauncherError::DownloadFailed(
            last_error.unwrap_or_else(|| "all sources failed".to_string()),
        ))
    }

    async fn do_download(
        &self,
        url: &str,
        task: &DownloadTask,
    ) -> Result<u64, LauncherError> {
        let parent = task.target_path.parent().filter(|path| !path.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new(".")).to_owned();
        tokio::fs::create_dir_all(&parent).await?;

        let mut response = tokio::time::timeout(
            std::time::Duration::from_secs(30),
            self.client.get(url).send(),
        )
        .await
        .map_err(|_| LauncherError::DownloadFailed("Download server did not respond".into()))??;
        response = response.error_for_status()?;

        let total_size = response.content_length().unwrap_or(task.size);
        let (file_handle, temporary_path) = tokio::task::spawn_blocking(move || {
            tempfile::Builder::new().prefix(".bonnext-").suffix(".part")
                .tempfile_in(parent).map(tempfile::NamedTempFile::into_parts)
        }).await??;
        let mut file = tokio::io::BufWriter::new(tokio::fs::File::from_std(file_handle));

        let mut stream = response.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut last_emit = std::time::Instant::now();
        let start_time = std::time::Instant::now();

        const POLL_INTERVAL: std::time::Duration = std::time::Duration::from_millis(100);
        const STALL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);
        let mut last_data = std::time::Instant::now();
        loop {
            let was_paused = self.is_paused();
            self.wait_while_paused(&task.url).await?;
            if was_paused {
                last_data = std::time::Instant::now();
            }
            let next = tokio::time::timeout(POLL_INTERVAL, stream.next()).await;
            match next {
                Err(_) if last_data.elapsed() < STALL_TIMEOUT => continue,
                Err(_) => {
                    return Err(LauncherError::DownloadFailed(
                        "download stalled: no data received for 30s".to_string(),
                    ));
                }
                Ok(None) => break,
                Ok(Some(chunk_result)) => {
                    let chunk = chunk_result?;
                    last_data = std::time::Instant::now();
                    tokio::io::copy(&mut &chunk[..], &mut file).await?;
                    downloaded += chunk.len() as u64;

                    let now = std::time::Instant::now();
                    if now.duration_since(last_emit).as_millis() >= 200 {
                        last_emit = now;
                        let elapsed = start_time.elapsed();
                        let (bytes_per_second, eta_seconds) =
                            compute_speed_eta(downloaded, total_size, elapsed);
                        self.emit_progress(DownloadProgress {
                            url: task.url.clone(),
                            downloaded,
                            total: total_size,
                            finished: false,
                            error: None,
                            bytes_per_second,
                            eta_seconds,
                        });
                    }
                }
            }
        }

        file.flush().await?;
        drop(file);
        if task.size > 0 && downloaded != task.size {
            return Err(LauncherError::DownloadFailed(format!(
                "Expected {} bytes, received {downloaded}", task.size
            )));
        }
        if !task.sha1.is_empty() {
            let path: &Path = temporary_path.as_ref();
            verifier::verify_file_sha1_async(path.to_owned(), task.sha1.clone()).await?;
        }
        self.wait_while_paused(&task.url).await?;
        let target = task.target_path.clone();
        tokio::task::spawn_blocking(move || temporary_path.persist(target).map_err(|error| error.error))
            .await??;

        Ok(downloaded)
    }

    pub async fn download_all(
        &self,
        tasks: Vec<DownloadTask>,
    ) -> Result<Vec<Result<(), LauncherError>>, LauncherError> {
        let total = tasks.len();
        let mut results = Vec::with_capacity(total);
        let mut handles = Vec::with_capacity(total);

        for (index, task) in tasks.into_iter().enumerate() {
            let permit = self.semaphore.clone().acquire_owned().await?;
            let client = self.client.clone();
            let callback = self.event_callback.clone();
            let semaphore = self.semaphore.clone();
            let paused = self.paused.clone();
            let cancelled_urls = self.cancelled_urls.clone();

            let handle = tokio::spawn(async move {
                let _permit = permit;
                let queue = DownloadQueue {
                    client,
                    semaphore,
                    event_callback: callback,
                    paused,
                    cancelled_urls,
                };
                let result = queue.download_single(&task).await;
                if let (Some(cb), Err(error)) = (&queue.event_callback, &result) {
                    cb(DownloadProgress {
                        url: task.url.clone(),
                        downloaded: 0,
                        total: task.size,
                        finished: true,
                        error: Some(error.to_string()),
                        bytes_per_second: 0,
                        eta_seconds: 0,
                    });
                }
                (index, result)
            });

            handles.push(handle);
        }

        for handle in handles {
            let (index, result) = handle.await?;
            while results.len() <= index {
                results.push(Err(LauncherError::Other("missing result".to_string())));
            }
            results[index] = result;
        }

        Ok(results)
    }
}

pub fn build_version_download_tasks(
    version_id: &str,
    client_url: &str,
    client_sha1: &str,
    client_size: u64,
) -> Vec<DownloadTask> {
    let versions_dir = paths::get_versions_dir();
    let version_dir = versions_dir.join(version_id);

    let mut tasks = Vec::new();

    tasks.push(DownloadTask::new(
        client_url,
        version_dir.join(format!("{}.jar", version_id)),
        client_sha1,
        client_size,
    ));

    tasks
}

pub fn build_library_download_tasks(
    libraries: &[crate::version::resolver::LibraryArtifact],
) -> Vec<DownloadTask> {
    let libraries_dir = paths::get_libraries_dir();

    libraries
        .iter()
        .map(|lib| {
            DownloadTask::new(
                &lib.url,
                libraries_dir.join(&lib.path),
                &lib.sha1,
                lib.size,
            )
        })
        .collect()
}

pub fn build_asset_index_task(
    asset_index: &crate::version::resolver::AssetIndex,
) -> DownloadTask {
    let assets_dir = paths::get_assets_dir();
    let index_dir = assets_dir.join("indexes");

    DownloadTask::new(
        &asset_index.url,
        index_dir.join(format!("{}.json", asset_index.id)),
        &asset_index.sha1,
        asset_index.size,
    )
}

pub fn build_logging_config_task(
    version_id: &str,
    url: &str,
) -> DownloadTask {
    let versions_dir = paths::get_versions_dir();
    let version_dir = versions_dir.join(version_id);
    let file_name = url.rsplit('/').next().unwrap_or("log4j.xml");
    DownloadTask::new(
        url,
        version_dir.join(file_name),
        "", // SHA1 not always known for logging config
        0,
    )
}

pub async fn build_asset_object_tasks(
    asset_index_id: &str,
) -> Result<Vec<DownloadTask>, LauncherError> {
    let assets_dir = paths::get_assets_dir();
    let index_path = assets_dir.join("indexes").join(format!("{}.json", asset_index_id));

    if !index_path.exists() {
        return Err(LauncherError::AssetIndexNotFound(format!(
            "Asset index file not found: {}",
            index_path.display()
        )));
    }

    let content = std::fs::read_to_string(&index_path)?;
    let index: serde_json::Value = serde_json::from_str(&content)?;

    let objects = index
        .get("objects")
        .and_then(|o| o.as_object())
        .ok_or_else(|| LauncherError::AssetIndexNotFound("Invalid asset index format".to_string()))?;

    let mut tasks = Vec::new();

    for (_name, value) in objects {
        if let Some(obj) = value.as_object() {
            let hash = obj
                .get("hash")
                .and_then(|h| h.as_str())
                .unwrap_or("");
            let size = obj
                .get("size")
                .and_then(|s| s.as_u64())
                .unwrap_or(0);

            if hash.is_empty() {
                continue;
            }

            let url = source::asset_download_url(hash);
            let local_path = source::asset_local_path(&assets_dir, hash);

            tasks.push(DownloadTask::new(url, local_path, hash, size));
        }
    }

    Ok(tasks)
}
