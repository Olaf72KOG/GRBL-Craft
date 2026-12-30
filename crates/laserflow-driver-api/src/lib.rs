//! Plugin-style machine driver contract for GRBL-Craft.

use laserflow_core::ProjectState;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DriverError {
    #[error("machine is not connected")]
    NotConnected,
    #[error("machine is already streaming a job")]
    BusyStreaming,
    #[error("connection failed: {0}")]
    Connection(String),
    #[error("permission denied opening port '{port}': {hint}")]
    PermissionDenied { port: String, hint: String },
    #[error("controller error: {0}")]
    Controller(String),
    #[error("command timed out: {0}")]
    Timeout(String),
    #[error("I/O error: {0}")]
    Io(String),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct DriverCapabilities {
    pub id: String,
    pub display_name: String,
    pub supports_serial_ports: bool,
    pub supports_network: bool,
    pub supports_laser_mode_switch: bool,
    pub supports_settings_table: bool,
    pub supports_homing: bool,
    pub supports_aim_laser: bool,
    pub supports_pause_resume: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortInfo {
    pub port_name: String,
    pub description: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ConnectionTarget {
    Serial { port: String, baud: u32 },
    Network { host: String, port: u16 },
    Mock,
}

#[derive(Clone, Debug)]
pub enum JobInput {
    GcodeLines(Vec<String>),
    Project {
        state: Box<ProjectState>,
        max_spindle_s: f64,
    },
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MachineStatus {
    pub state: String,
    pub x: f64,
    pub y: f64,
    pub mpos_x: f64,
    pub mpos_y: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum DriverEvent {
    Connected,
    Disconnected,
    StatusUpdate(MachineStatus),
    ControllerInfo { name: String, version: String },
    SettingUpdate { code: String, value: String },
    ConsoleLine(String),
    StreamProgress { sent: usize, total: usize },
    StreamFinished,
    Error(String),
}

/// Unified trait for machine controller plugins (GRBL, FluidNC, future Marlin/Ruida, etc.).
pub trait MachineDriver: Send {
    fn capabilities(&self) -> DriverCapabilities;
    fn is_connected(&self) -> bool;
    fn is_streaming(&self) -> bool;

    fn list_ports(&self) -> Vec<PortInfo>;
    fn connect(&mut self, target: ConnectionTarget) -> Result<(), DriverError>;
    fn disconnect(&mut self);

    fn jog(&mut self, dx: f64, dy: f64, feed: f64) -> Result<(), DriverError>;
    fn set_zero(&mut self) -> Result<(), DriverError>;
    fn home(&mut self) -> Result<(), DriverError>;
    fn unlock(&mut self) -> Result<(), DriverError>;
    fn set_aim_laser(&mut self, enabled: bool, power_s: u32) -> Result<(), DriverError>;

    fn start_job(&mut self, job: JobInput) -> Result<(), DriverError>;
    fn pause(&mut self) -> Result<(), DriverError>;
    fn resume(&mut self) -> Result<(), DriverError>;
    fn estop(&mut self) -> Result<(), DriverError>;

    fn request_settings(&mut self) -> Result<(), DriverError>;
    fn send_raw(&mut self, cmd: &str) -> Result<(), DriverError>;

    fn poll_events(&mut self) -> Vec<DriverEvent>;
}
