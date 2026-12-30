//! Core domain model, 2D geometry, DXF import, G-code generation, and crash recovery.

pub mod dxf;
pub mod gcode;
pub mod geom2d;
pub mod recovery;
pub mod state;

pub use dxf::{parse_dxf_text, DxfError, ImportUnits, ParsedDxf};
pub use gcode::{build_plan, generate_frame_gcode, generate_gcode, CutPlan, LayerPlan};
pub use geom2d::{
    dist, get_layout_bounds, get_part_world_bounds, get_part_world_contours,
    is_contour_inside_contour, point_in_polygon, points_bounds, polygon_area, polyline_length,
    signed_area, transform_local_point, BBox, WorldContour,
};
pub use recovery::{init_logging, AppPaths, BlackBoxSnapshot, RecoveryStore};
pub use state::{
    Contour, HistorySnapshot, LaserMode, Layer, LayerMode, MachinePrefs, Part, ProjectFile,
    ProjectState, StockConfig, UndoStack, Vec2, LAYER_COLORS, MAX_UNDO_STEPS,
};
