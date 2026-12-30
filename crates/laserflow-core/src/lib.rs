//! Core domain model, persistence, and crash recovery for GRBL-Craft.

pub mod recovery;
pub mod state;

pub use recovery::{init_logging, AppPaths, BlackBoxSnapshot, RecoveryStore};
pub use state::{
    Contour, HistorySnapshot, LaserMode, Layer, LayerMode, MachinePrefs, Part, ProjectFile,
    ProjectState, StockConfig, UndoStack, Vec2, LAYER_COLORS, MAX_UNDO_STEPS,
};
