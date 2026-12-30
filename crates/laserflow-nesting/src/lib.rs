//! 2D irregular nesting engine built on `jagua-rs`.

pub mod adapter;
pub mod solver;

pub use adapter::{
    extract_part_outer_polygon, offset_polygon_outward, part_to_ext_item, RotationPolicy,
};
pub use solver::{
    run_nesting, start_nesting_async, NestingConfig, NestingError, NestingHandle, NestingPlacement,
    NestingProgress, NestingResult,
};
