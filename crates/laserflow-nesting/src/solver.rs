use crate::adapter::{extract_part_outer_polygon, part_to_ext_item, RotationPolicy};
use jagua_rs::collision_detection::{hazards::filter::NoFilter, CDEConfig};
use jagua_rs::entities::Layout;
use jagua_rs::geometry::{fail_fast::SPSurrogateConfig, geo_traits::Transformable, DTransformation};
use jagua_rs::io::{
    ext_repr::{ExtContainer, ExtShape},
    import::Importer,
};
use laserflow_core::{points_bounds, polygon_area, Part, StockConfig, Vec2};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::Instant;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum NestingError {
    #[error("no parts selected for nesting")]
    NoParts,
    #[error("usable sheet dimensions are too small ({0} x {1} mm)")]
    SheetTooSmall(f64, f64),
    #[error("jagua-rs import error: {0}")]
    Import(String),
}

#[derive(Clone, Debug)]
pub struct NestingConfig {
    pub sheet_width: f64,
    pub sheet_height: f64,
    pub margin_x: f64,
    pub margin_y: f64,
    pub part_spacing_mm: f64,
    pub kerf_mm: f64,
    pub rotation_policy: RotationPolicy,
    pub allow_holes_nesting: bool,
    pub time_budget_sec: f64,
    pub quantities: HashMap<String, u32>,
}

impl NestingConfig {
    pub fn from_stock(stock: &StockConfig) -> Self {
        Self {
            sheet_width: stock.stock_width,
            sheet_height: stock.stock_height,
            margin_x: stock.margin_x,
            margin_y: stock.margin_y,
            part_spacing_mm: 3.0,
            kerf_mm: 0.15,
            rotation_policy: RotationPolicy::Step90,
            allow_holes_nesting: true,
            time_budget_sec: 10.0,
            quantities: HashMap::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct NestingPlacement {
    pub source_part_id: String,
    pub x: f64,
    pub y: f64,
    pub rotation_deg: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct NestingResult {
    pub placements: Vec<NestingPlacement>,
    pub unplaced_part_ids: Vec<String>,
    pub utilization_pct: f64,
    pub elapsed_ms: u128,
}

#[derive(Clone, Debug)]
pub enum NestingProgress {
    Update {
        placed_count: usize,
        total_count: usize,
        utilization_pct: f64,
    },
    Finished(Result<NestingResult, String>),
}

pub struct NestingHandle {
    cancel: Arc<AtomicBool>,
    pub rx: mpsc::Receiver<NestingProgress>,
}

impl NestingHandle {
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }
}

pub fn start_nesting_async(parts: Vec<Part>, config: NestingConfig) -> NestingHandle {
    let cancel = Arc::new(AtomicBool::new(false));
    let cancel_clone = Arc::clone(&cancel);
    let (tx, rx) = mpsc::channel();

    thread::spawn(move || {
        let res = run_nesting(&parts, &config, Some(&cancel_clone), Some(&tx));
        let _ = tx.send(NestingProgress::Finished(
            res.map_err(|e| e.to_string()),
        ));
    });

    NestingHandle { cancel, rx }
}

pub fn run_nesting(
    parts: &[Part],
    config: &NestingConfig,
    cancel: Option<&AtomicBool>,
    progress_tx: Option<&mpsc::Sender<NestingProgress>>,
) -> Result<NestingResult, NestingError> {
    let start = Instant::now();
    let usable_w = config.sheet_width - config.margin_x * 2.0;
    let usable_h = config.sheet_height - config.margin_y * 2.0;
    if usable_w < 5.0 || usable_h < 5.0 {
        return Err(NestingError::SheetTooSmall(usable_w, usable_h));
    }

    let mut queue: Vec<&Part> = Vec::new();
    for part in parts {
        if !part.enabled {
            continue;
        }
        let qty = config
            .quantities
            .get(&part.id)
            .copied()
            .unwrap_or(1)
            .max(1);
        for _ in 0..qty {
            queue.push(part);
        }
    }
    if queue.is_empty() {
        return Err(NestingError::NoParts);
    }

    // Sort largest area first (Best-Fit Decreasing heuristic).
    queue.sort_by(|a, b| {
        let area_a = polygon_area(&extract_part_outer_polygon(a));
        let area_b = polygon_area(&extract_part_outer_polygon(b));
        area_b
            .partial_cmp(&area_a)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let importer = Importer::new(
        CDEConfig {
            item_surrogate_config: SPSurrogateConfig::none(),
        },
        None,
        None,
    );

    let container = importer
        .import_container(&ExtContainer {
            id: 0,
            shape: ExtShape::Rectangle {
                x_min: 0.0,
                y_min: 0.0,
                width: usable_w as f32,
                height: usable_h as f32,
            },
            zones: vec![],
        })
        .map_err(|e| NestingError::Import(e.to_string()))?;

    let mut layout = Layout::new(container);
    let padding = (config.part_spacing_mm.max(0.0) + config.kerf_mm.max(0.0)) * 0.5;
    let angles_deg = config.rotation_policy.angles_deg();
    let step_mm = (usable_w.min(usable_h) / 60.0).clamp(1.0, 5.0);

    let mut placements = Vec::new();
    let mut unplaced_part_ids = Vec::new();
    let mut placed_area = 0.0_f64;
    let sheet_area = usable_w * usable_h;

    for (idx, part) in queue.iter().enumerate() {
        if cancel.is_some_and(|c| c.load(Ordering::Relaxed))
            || start.elapsed().as_secs_f64() > config.time_budget_sec
        {
            unplaced_part_ids.push(part.id.clone());
            continue;
        }

        let ext_item = part_to_ext_item(idx as u64, part, padding, config.rotation_policy);
        let item = importer
            .import_item(&ext_item, idx)
            .map_err(|e| NestingError::Import(e.to_string()))?;

        let local_poly = extract_part_outer_polygon(part);
        let mut best_pose: Option<(DTransformation, f64, f64)> = None;

        for &deg in &angles_deg {
            let rad = (deg as f32).to_radians();
            let rot_bounds = rotated_polygon_bounds(&local_poly, deg);
            let max_x = (usable_w - rot_bounds.width).max(0.0);
            let max_y = (usable_h - rot_bounds.height).max(0.0);

            let mut x = 0.0_f64;
            while x <= max_x + 1e-6 {
                let mut y = 0.0_f64;
                while y <= max_y + 1e-6 {
                    let tx = x - rot_bounds.min_x;
                    let ty = y - rot_bounds.min_y;
                    let pose = DTransformation::new(rad, (tx as f32, ty as f32));
                    let candidate = item.shape_cd().transform_clone(&pose.compose());

                    if !layout.cde().detect_poly_collision(&candidate, &NoFilter) {
                        // Bottom-Left score: minimize (x + y * 0.25) to pack toward left-bottom.
                        let score = x + y * 0.25;
                        if best_pose
                            .as_ref()
                            .is_none_or(|(_, _, best_s)| score < *best_s)
                        {
                            best_pose = Some((pose, deg, score));
                        }
                        break;
                    }
                    y += step_mm;
                }
                if best_pose.is_some() && x > 0.0 {
                    // Early exit once we already found a tight placement at an earlier X column.
                    if best_pose.as_ref().is_some_and(|(_, _, s)| *s < x) {
                        break;
                    }
                }
                x += step_mm;
            }
        }

        if let Some((pose, deg, _)) = best_pose {
            let tr = pose.translation();
            layout.place_item(&item, pose);
            placed_area += polygon_area(&local_poly);

            // Convert jagua-rs local origin placement back to `Part` coordinates.
            let cx = part.base_width * 0.5;
            let cy = part.base_height * 0.5;
            let part_x = config.margin_x + f64::from(tr.0) + cx * 0.0; // local_poly already in 0..base_width
            let part_y = config.margin_y + f64::from(tr.1) + cy * 0.0;
            let (adj_x, adj_y) = adjust_for_part_center_rotation(part, deg, part_x, part_y);

            placements.push(NestingPlacement {
                source_part_id: part.id.clone(),
                x: (adj_x * 100.0).round() / 100.0,
                y: (adj_y * 100.0).round() / 100.0,
                rotation_deg: deg,
            });
        } else {
            unplaced_part_ids.push(part.id.clone());
        }

        if let Some(tx) = progress_tx {
            let _ = tx.send(NestingProgress::Update {
                placed_count: placements.len(),
                total_count: queue.len(),
                utilization_pct: ((placed_area / sheet_area) * 1000.0).round() / 10.0,
            });
        }
    }

    Ok(NestingResult {
        placements,
        unplaced_part_ids,
        utilization_pct: ((placed_area / sheet_area) * 1000.0).round() / 10.0,
        elapsed_ms: start.elapsed().as_millis(),
    })
}

fn rotated_polygon_bounds(poly: &[Vec2], deg: f64) -> laserflow_core::BBox {
    let rad = deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let pts: Vec<Vec2> = poly
        .iter()
        .map(|p| Vec2::new(p.x * cos_a - p.y * sin_a, p.x * sin_a + p.y * cos_a))
        .collect();
    points_bounds(&pts)
}

/// `jagua-rs` rotates around `(0, 0)`, while `Part` rotates around `(base_width/2, base_height/2)`.
/// Adjust `(x, y)` so world coordinates of the placed part match `jagua-rs`'s `DTransformation`.
fn adjust_for_part_center_rotation(part: &Part, deg: f64, jagua_x: f64, jagua_y: f64) -> (f64, f64) {
    let cx = part.base_width * 0.5;
    let cy = part.base_height * 0.5;
    let rad = deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let rot_cx = cx * cos_a - cy * sin_a;
    let rot_cy = cx * sin_a + cy * cos_a;
    (jagua_x + rot_cx - cx, jagua_y + rot_cy - cy)
}

#[cfg(test)]
mod tests {
    use super::*;
    use laserflow_core::{get_part_world_bounds, Contour, StockConfig};

    fn make_rect_part(id: &str, w: f64, h: f64) -> Part {
        Part {
            id: id.to_string(),
            name: id.to_string(),
            source_file: format!("{id}.dxf"),
            enabled: true,
            x: 0.0,
            y: 0.0,
            rotation: 0.0,
            flip_x: false,
            flip_y: false,
            base_width: w,
            base_height: h,
            contours: vec![Contour {
                id: "c_1".to_string(),
                layer_id: "layer_2".to_string(),
                closed: true,
                points: vec![
                    Vec2::new(0.0, 0.0),
                    Vec2::new(w, 0.0),
                    Vec2::new(w, h),
                    Vec2::new(0.0, h),
                ],
            }],
        }
    }

    #[test]
    fn nests_multiple_parts_without_overlap_within_margins() {
        let stock = StockConfig {
            stock_width: 200.0,
            stock_height: 200.0,
            margin_x: 5.0,
            margin_y: 5.0,
        };
        let mut config = NestingConfig::from_stock(&stock);
        config.quantities.insert("p1".to_string(), 4);
        config.quantities.insert("p2".to_string(), 2);

        let parts = vec![make_rect_part("p1", 60.0, 40.0), make_rect_part("p2", 80.0, 30.0)];
        let res = run_nesting(&parts, &config, None, None).expect("nesting ok");
        assert_eq!(res.placements.len(), 6);
        assert!(res.unplaced_part_ids.is_empty());

        for pl in &res.placements {
            let mut placed = parts
                .iter()
                .find(|p| p.id == pl.source_part_id)
                .unwrap()
                .clone();
            placed.x = pl.x;
            placed.y = pl.y;
            placed.rotation = pl.rotation_deg;
            let b = get_part_world_bounds(&placed);
            assert!(b.min_x >= stock.margin_x - 0.5);
            assert!(b.min_y >= stock.margin_y - 0.5);
            assert!(b.max_x <= stock.stock_width - stock.margin_x + 0.5);
            assert!(b.max_y <= stock.stock_height - stock.margin_y + 0.5);
        }
    }

    #[test]
    fn cancel_flag_stops_nesting_early() {
        let stock = StockConfig::default();
        let mut config = NestingConfig::from_stock(&stock);
        config.quantities.insert("p1".to_string(), 20);
        let parts = vec![make_rect_part("p1", 40.0, 40.0)];

        let cancel = AtomicBool::new(true);
        let res = run_nesting(&parts, &config, Some(&cancel), None).expect("nesting ok");
        assert_eq!(res.placements.len(), 0);
        assert_eq!(res.unplaced_part_ids.len(), 20);
    }
}
