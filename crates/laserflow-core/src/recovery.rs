use crate::state::{Layer, MachinePrefs, Part, StockConfig};
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_subscriber::EnvFilter;

#[derive(Debug, Error)]
pub enum RecoveryError {
    #[error("failed to resolve application config directory")]
    NoAppDir,
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Clone, Debug)]
pub struct AppPaths {
    pub config_dir: PathBuf,
    pub logs_dir: PathBuf,
}

impl AppPaths {
    pub fn resolve_default() -> Result<Self, RecoveryError> {
        let proj = ProjectDirs::from("com", "GRBLCraft", "GRBL-Craft")
            .ok_or(RecoveryError::NoAppDir)?;
        let config_dir = proj.config_dir().to_path_buf();
        let logs_dir = proj.data_local_dir().join("logs");
        Ok(Self {
            config_dir,
            logs_dir,
        })
    }

    pub fn from_root(root: impl Into<PathBuf>) -> Self {
        let root = root.into();
        Self {
            config_dir: root.join("config"),
            logs_dir: root.join("logs"),
        }
    }

    pub fn stock_file(&self) -> PathBuf {
        self.config_dir.join("stock.json")
    }

    pub fn machine_file(&self) -> PathBuf {
        self.config_dir.join("machine.json")
    }

    pub fn layers_file(&self) -> PathBuf {
        self.config_dir.join("layers.json")
    }

    pub fn blackbox_file(&self) -> PathBuf {
        self.config_dir.join("blackbox.json")
    }
}

/// Initializes rolling file logging under `paths.logs_dir`.
/// Keep the returned `WorkerGuard` alive for the lifetime of the application.
pub fn init_logging(paths: &AppPaths) -> Result<WorkerGuard, RecoveryError> {
    fs::create_dir_all(&paths.logs_dir)?;
    let file_appender = tracing_appender::rolling::daily(&paths.logs_dir, "grbl-craft.log");
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));

    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(non_blocking)
        .with_ansi(false)
        .try_init();

    Ok(guard)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlackBoxSnapshot {
    pub saved_at_ms: u64,
    pub job_in_progress: bool,
    pub last_x: f64,
    pub last_y: f64,
    pub origin_mpos_x: Option<f64>,
    pub origin_mpos_y: Option<f64>,
    pub stock_width: f64,
    pub stock_height: f64,
    pub margin_x: f64,
    pub margin_y: f64,
    pub layers: Vec<Layer>,
    pub parts: Vec<Part>,
}

pub struct RecoveryStore {
    paths: AppPaths,
}

impl RecoveryStore {
    pub fn new(paths: AppPaths) -> Self {
        Self { paths }
    }

    pub fn paths(&self) -> &AppPaths {
        &self.paths
    }

    pub fn save_stock(&self, stock: &StockConfig) -> Result<(), RecoveryError> {
        write_json(&self.paths.stock_file(), stock)
    }

    pub fn load_stock(&self) -> Result<Option<StockConfig>, RecoveryError> {
        read_json_opt(&self.paths.stock_file()).map(|opt| opt.map(StockConfig::clamped))
    }

    pub fn save_machine_prefs(&self, prefs: &MachinePrefs) -> Result<(), RecoveryError> {
        write_json(&self.paths.machine_file(), prefs)
    }

    pub fn load_machine_prefs(&self) -> Result<Option<MachinePrefs>, RecoveryError> {
        read_json_opt(&self.paths.machine_file()).map(|opt| opt.map(MachinePrefs::clamped))
    }

    pub fn save_layers(&self, layers: &[Layer]) -> Result<(), RecoveryError> {
        write_json(&self.paths.layers_file(), &layers)
    }

    pub fn load_layers(&self) -> Result<Option<Vec<Layer>>, RecoveryError> {
        read_json_opt(&self.paths.layers_file())
    }

    pub fn save_blackbox(&self, snapshot: &BlackBoxSnapshot) -> Result<(), RecoveryError> {
        write_json(&self.paths.blackbox_file(), snapshot)
    }

    pub fn load_blackbox(&self) -> Result<Option<BlackBoxSnapshot>, RecoveryError> {
        read_json_opt(&self.paths.blackbox_file())
    }
}

fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> Result<(), RecoveryError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_string_pretty(value)?;
    fs::write(&tmp, data)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn read_json_opt<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<Option<T>, RecoveryError> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path)?;
    let parsed = serde_json::from_str(&raw)?;
    Ok(Some(parsed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::create_default_layers;
    use tempfile::TempDir;

    #[test]
    fn blackbox_roundtrip_and_stock_clamping() {
        let dir = TempDir::new().expect("temp dir");
        let store = RecoveryStore::new(AppPaths::from_root(dir.path()));

        let stock = StockConfig {
            stock_width: 5000.0,
            stock_height: 10.0,
            margin_x: 5.0,
            margin_y: 5.0,
        };
        store.save_stock(&stock).expect("save stock");
        let loaded_stock = store.load_stock().expect("load stock").expect("some stock");
        assert_eq!(loaded_stock.stock_width, 3000.0);
        assert_eq!(loaded_stock.stock_height, 20.0);

        let snap = BlackBoxSnapshot {
            saved_at_ms: 1735560000000,
            job_in_progress: true,
            last_x: 42.125,
            last_y: 18.5,
            origin_mpos_x: Some(-100.0),
            origin_mpos_y: Some(-50.0),
            stock_width: 380.0,
            stock_height: 380.0,
            margin_x: 3.0,
            margin_y: 3.0,
            layers: create_default_layers(),
            parts: vec![],
        };
        store.save_blackbox(&snap).expect("save blackbox");
        let loaded = store
            .load_blackbox()
            .expect("load blackbox")
            .expect("some blackbox");
        assert_eq!(loaded, snap);
    }
}
