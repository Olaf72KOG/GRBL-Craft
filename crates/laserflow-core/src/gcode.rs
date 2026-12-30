use crate::geom2d::{
    dist, get_layout_bounds, get_part_world_contours, polyline_length, WorldContour,
};
use crate::state::{LaserMode, Layer, LayerMode, ProjectState, Vec2};

pub const RAMP_LEN_MM: f64 = 2.0;

#[derive(Clone, Debug, PartialEq)]
pub struct LayerPlan {
    pub layer: Layer,
    pub contours: Vec<WorldContour>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CutPlan {
    pub layers_plan: Vec<LayerPlan>,
    pub total_cut_mm: f64,
    pub total_rapid_mm: f64,
    pub est_minutes: f64,
}

#[derive(Clone, Copy, Debug)]
struct RampedMove {
    x: f64,
    y: f64,
    s: u32,
}

fn fmt(n: f64) -> String {
    let rounded = (n * 1000.0).round() / 1000.0;
    let clean = if rounded == 0.0 { 0.0 } else { rounded };
    clean.to_string()
}

fn rotate_closed_points_to_nearest(points: &[Vec2], ref_pt: Vec2) -> Vec<Vec2> {
    if points.len() < 2 {
        return points.to_vec();
    }
    let mut best_idx = 0;
    let mut best_dist = f64::INFINITY;
    for (i, &pt) in points.iter().enumerate() {
        let d = dist(ref_pt, pt);
        if d < best_dist {
            best_dist = d;
            best_idx = i;
        }
    }
    let mut rotated = Vec::with_capacity(points.len() + 1);
    rotated.extend_from_slice(&points[best_idx..]);
    rotated.extend_from_slice(&points[..best_idx]);
    rotated
}

fn collect_layer_contours(state: &ProjectState, layer_id: &str) -> Vec<WorldContour> {
    let mut items = Vec::new();
    for part in &state.parts {
        if !part.enabled {
            continue;
        }
        for c in get_part_world_contours(part) {
            if c.layer_id == layer_id && c.points.len() >= 2 {
                items.push(c);
            }
        }
    }
    items
}

fn order_contours_nearest(
    mut pool: Vec<WorldContour>,
    start_pos: Vec2,
) -> (Vec<WorldContour>, Vec2) {
    let mut ordered = Vec::with_capacity(pool.len());
    let mut cur = start_pos;

    while !pool.is_empty() {
        let mut best_idx = 0;
        let mut best_dist = f64::INFINITY;
        let mut best_reverse = false;

        for (i, c) in pool.iter().enumerate() {
            if c.closed {
                for &pt in &c.points {
                    let d = dist(cur, pt);
                    if d < best_dist {
                        best_dist = d;
                        best_idx = i;
                        best_reverse = false;
                    }
                }
            } else {
                let d_start = dist(cur, c.points[0]);
                let d_end = dist(cur, c.points[c.points.len() - 1]);
                if d_start < best_dist {
                    best_dist = d_start;
                    best_idx = i;
                    best_reverse = false;
                }
                if d_end < best_dist {
                    best_dist = d_end;
                    best_idx = i;
                    best_reverse = true;
                }
            }
        }

        let chosen = pool.remove(best_idx);
        let final_pts = if chosen.closed {
            let mut pts = rotate_closed_points_to_nearest(&chosen.points, cur);
            if let Some(&first) = pts.first() {
                pts.push(first);
            }
            pts
        } else if best_reverse {
            chosen.points.iter().rev().copied().collect()
        } else {
            chosen.points
        };

        if let Some(&last) = final_pts.last() {
            cur = last;
        }
        ordered.push(WorldContour {
            id: chosen.id,
            part_id: chosen.part_id,
            layer_id: chosen.layer_id,
            closed: chosen.closed,
            points: final_pts,
        });
    }

    (ordered, cur)
}

pub fn build_plan(state: &ProjectState) -> CutPlan {
    let mut cur_pos = Vec2::ZERO;
    let mut layers_plan = Vec::new();
    let mut total_cut_mm = 0.0;
    let mut total_rapid_mm = 0.0;
    let mut total_seconds = 0.0;

    for layer in &state.layers {
        if !layer.enabled {
            continue;
        }
        let raw_contours = collect_layer_contours(state, &layer.id);
        if raw_contours.is_empty() {
            continue;
        }

        let mut sim_pt = cur_pos;
        let (ordered, end_pos) = order_contours_nearest(raw_contours, cur_pos);
        cur_pos = end_pos;

        let passes = layer.passes.clamp(1, 50);
        let speed = layer.speed.max(10.0);
        let pass_delay = layer.pass_delay.max(0.0);
        let mut layer_cut_total = 0.0;

        for cnt in &ordered {
            let one_pass_len = polyline_length(&cnt.points, false);
            total_rapid_mm += dist(sim_pt, cnt.points[0]);
            if !cnt.closed && passes > 1 {
                total_rapid_mm += one_pass_len * f64::from(passes - 1);
            }
            layer_cut_total += one_pass_len * f64::from(passes);
            total_seconds += f64::from(passes - 1) * pass_delay;
            if let Some(&last) = cnt.points.last() {
                sim_pt = last;
            }
        }

        total_cut_mm += layer_cut_total;
        total_seconds += (layer_cut_total / speed) * 60.0;

        layers_plan.push(LayerPlan {
            layer: layer.clone(),
            contours: ordered,
        });
    }

    if !layers_plan.is_empty() {
        total_rapid_mm += dist(cur_pos, Vec2::ZERO);
    }
    total_seconds += (total_rapid_mm / 4000.0) * 60.0;

    CutPlan {
        layers_plan,
        total_cut_mm: (total_cut_mm * 10.0).round() / 10.0,
        total_rapid_mm: (total_rapid_mm * 10.0).round() / 10.0,
        est_minutes: ((total_seconds / 60.0) * 10.0).round().max(0.0) / 10.0,
    }
}

fn get_corner_power_ratio(layer: &Layer) -> f64 {
    layer.engrave_corner_power_pct.clamp(0.0, 100.0) / 100.0
}

fn build_ramped_pass_moves(pts: &[Vec2], s_low: u32, s_high: u32) -> Vec<RampedMove> {
    if pts.len() < 2 {
        return Vec::new();
    }
    let total_len = polyline_length(pts, false);
    if s_low >= s_high || RAMP_LEN_MM * 2.0 >= total_len {
        return pts[1..]
            .iter()
            .map(|&p| RampedMove {
                x: p.x,
                y: p.y,
                s: s_low,
            })
            .collect();
    }

    let mut moves = Vec::new();
    let cut_start = RAMP_LEN_MM;
    let cut_end = total_len - RAMP_LEN_MM;
    let mut walked = 0.0;

    for pair in pts.windows(2) {
        let p1 = pair[0];
        let p2 = pair[1];
        let seg_len = dist(p1, p2);
        if seg_len <= 1e-6 {
            continue;
        }
        let seg_start = walked;
        let seg_end = walked + seg_len;
        let mut splits = Vec::with_capacity(3);
        if cut_start > seg_start && seg_end > cut_start {
            splits.push((cut_start - seg_start) / seg_len);
        }
        if cut_end > seg_start && seg_end > cut_end {
            splits.push((cut_end - seg_start) / seg_len);
        }
        splits.push(1.0);

        let mut prev_t = 0.0;
        for cur_t in splits {
            if cur_t - prev_t <= 1e-5 {
                continue;
            }
            let mid_dist = seg_start + ((prev_t + cur_t) * 0.5) * seg_len;
            let seg_s = if mid_dist >= cut_start && cut_end >= mid_dist {
                s_high
            } else {
                s_low
            };
            moves.push(RampedMove {
                x: p1.x + (p2.x - p1.x) * cur_t,
                y: p1.y + (p2.y - p1.y) * cur_t,
                s: seg_s,
            });
            prev_t = cur_t;
        }
        walked = seg_end;
    }

    moves
}

#[allow(clippy::too_many_arguments)]
fn append_contour_lines(
    lines: &mut Vec<String>,
    contour: &WorldContour,
    layer: &Layer,
    laser_cmd: &str,
    s_val: u32,
    speed: u32,
    passes: u32,
    pass_delay: f64,
) {
    let pts = &contour.points;
    if pts.len() < 2 {
        return;
    }
    let corner_ratio = get_corner_power_ratio(layer);
    let use_ramp =
        layer.mode == LayerMode::Engrave && laser_cmd == "M3" && s_val > 0 && corner_ratio < 1.0;
    let s_low = if use_ramp {
        (f64::from(s_val) * corner_ratio).round() as u32
    } else {
        s_val
    };
    let pass_moves = if use_ramp {
        Some(build_ramped_pass_moves(pts, s_low, s_val))
    } else {
        None
    };
    let start_s = pass_moves
        .as_ref()
        .and_then(|m| m.first())
        .map_or(s_val, |m| m.s);

    lines.push("M5".to_string());
    lines.push(format!("G0 X{} Y{}", fmt(pts[0].x), fmt(pts[0].y)));
    lines.push(format!("{laser_cmd} S{start_s}"));

    for p in 1..=passes {
        let mut active_s = start_s;
        if p > 1 && !contour.closed {
            lines.push("M5".to_string());
            lines.push(format!("G0 X{} Y{}", fmt(pts[0].x), fmt(pts[0].y)));
            lines.push(format!("{laser_cmd} S{start_s}"));
            active_s = start_s;
        }

        if let Some(moves) = &pass_moves {
            for (m_idx, mv) in moves.iter().enumerate() {
                let f_part = if p == 1 && m_idx == 0 {
                    format!(" F{speed}")
                } else {
                    String::new()
                };
                let s_part = if mv.s != active_s {
                    active_s = mv.s;
                    format!(" S{}", mv.s)
                } else {
                    String::new()
                };
                lines.push(format!("G1 X{} Y{}{f_part}{s_part}", fmt(mv.x), fmt(mv.y)));
            }
        } else {
            for (k, pt) in pts.iter().enumerate().skip(1) {
                let f_part = if p == 1 && k == 1 {
                    format!(" F{speed}")
                } else {
                    String::new()
                };
                lines.push(format!("G1 X{} Y{}{f_part}", fmt(pt.x), fmt(pt.y)));
            }
        }

        if p < passes && pass_delay > 0.0 {
            lines.push("M5".to_string());
            lines.push(format!("G4 P{} ; Pass cooling delay", fmt(pass_delay)));
            if contour.closed {
                lines.push(format!("{laser_cmd} S{start_s}"));
            }
        }
    }

    lines.push("M5".to_string());
}

pub fn generate_gcode(state: &ProjectState, max_spindle_s: f64) -> String {
    let max_s = if max_spindle_s > 0.0 {
        max_spindle_s
    } else {
        1000.0
    };
    let laser_cmd = match state.machine_prefs.laser_mode {
        LaserMode::M3 => "M3",
        LaserMode::M4 => "M4",
    };
    let plan = build_plan(state);

    let mut lines = vec![
        "; ==========================================".to_string(),
        format!("; GRBL-Craft G-code ({laser_cmd})"),
        format!(
            "; Stock: {} x {} mm",
            state.stock.stock_width, state.stock.stock_height
        ),
        format!(
            "; Cut length: {} mm | Est. time: ~{} min",
            plan.total_cut_mm, plan.est_minutes
        ),
        "; ==========================================".to_string(),
        "G21 ; Units: millimeters".to_string(),
        "G90 ; Absolute coordinates".to_string(),
        "M5  ; Laser off".to_string(),
    ];

    if plan.layers_plan.is_empty() {
        lines.push("; No active contours to cut".to_string());
        return lines.join("\n");
    }

    let mut air_is_on = false;
    for entry in &plan.layers_plan {
        let layer = &entry.layer;
        let passes = layer.passes.clamp(1, 50);
        let speed = layer.speed.max(10.0).round() as u32;
        let power_pct = layer.power.clamp(0.0, 100.0);
        let s_val = ((power_pct / 100.0) * max_s).round() as u32;
        let pass_delay = layer.pass_delay.max(0.0);

        lines.push(String::new());
        lines.push(format!(
            "; --- Layer: {} ({:?}, {}, F{}, {}% = S{}, passes: {}) ---",
            layer.name, layer.mode, laser_cmd, speed, power_pct, s_val, passes
        ));

        if layer.air_assist && !air_is_on {
            lines.push("M8 ; Air assist on".to_string());
            air_is_on = true;
        } else if !layer.air_assist && air_is_on {
            lines.push("M9 ; Air assist off".to_string());
            air_is_on = false;
        }

        for contour in &entry.contours {
            if contour.points.len() < 2 {
                continue;
            }
            append_contour_lines(
                &mut lines, contour, layer, laser_cmd, s_val, speed, passes, pass_delay,
            );
        }
    }

    lines.push(String::new());
    if air_is_on {
        lines.push("M9 ; Air assist off".to_string());
    }
    lines.push("M5".to_string());
    lines.push("G0 X0 Y0 ; Return to work zero".to_string());

    lines.join("\n")
}

pub fn generate_frame_gcode(state: &ProjectState, aim_s: u32) -> Vec<String> {
    let bounds = get_layout_bounds(&state.parts, Some(&state.layers));
    if bounds.width <= 0.0 && bounds.height <= 0.0 {
        return Vec::new();
    }
    let safe_s = aim_s.clamp(1, 50);
    let x1 = fmt(bounds.min_x);
    let y1 = fmt(bounds.min_y);
    let x2 = fmt(bounds.max_x);
    let y2 = fmt(bounds.max_y);
    vec![
        "G21".to_string(),
        "G90".to_string(),
        "M5".to_string(),
        format!("G0 X{x1} Y{y1}"),
        format!("M3 S{safe_s}"),
        format!("G1 X{x2} Y{y1} F2500"),
        format!("G1 X{x2} Y{y2}"),
        format!("G1 X{x1} Y{y2}"),
        format!("G1 X{x1} Y{y1}"),
        "M5".to_string(),
        "G0 X0 Y0".to_string(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Contour, Part};

    #[test]
    fn engrave_m3_applies_2mm_corner_power_ramp() {
        let mut state = ProjectState::new();
        state.machine_prefs.laser_mode = LaserMode::M3;
        if let Some(l3) = state.layers.iter_mut().find(|l| l.id == "layer_3") {
            l3.power = 10.0; // S100 at $30=1000
            l3.engrave_corner_power_pct = 10.0; // S10 at 2mm ends
        }
        state.parts.push(Part {
            id: "part_1".to_string(),
            name: "line".to_string(),
            source_file: "line.dxf".to_string(),
            enabled: true,
            x: 0.0,
            y: 0.0,
            rotation: 0.0,
            flip_x: false,
            flip_y: false,
            base_width: 10.0,
            base_height: 0.0,
            contours: vec![Contour {
                id: "c_1".to_string(),
                layer_id: "layer_3".to_string(),
                closed: false,
                points: vec![Vec2::new(0.0, 0.0), Vec2::new(10.0, 0.0)],
            }],
        });

        let gcode = generate_gcode(&state, 1000.0);
        assert!(gcode.contains("M3 S10\n"));
        assert!(gcode.contains("G1 X2 Y0 F2400\n"));
        assert!(gcode.contains("G1 X8 Y0 S100\n"));
        assert!(gcode.contains("G1 X10 Y0 S10\n"));
    }

    #[test]
    fn frame_gcode_generates_bounding_box_moves() {
        let mut state = ProjectState::new();
        state.parts.push(Part {
            id: "part_1".to_string(),
            name: "box".to_string(),
            source_file: "box.dxf".to_string(),
            enabled: true,
            x: 10.0,
            y: 20.0,
            rotation: 0.0,
            flip_x: false,
            flip_y: false,
            base_width: 30.0,
            base_height: 40.0,
            contours: vec![Contour {
                id: "c_1".to_string(),
                layer_id: "layer_2".to_string(),
                closed: true,
                points: vec![
                    Vec2::new(0.0, 0.0),
                    Vec2::new(30.0, 0.0),
                    Vec2::new(30.0, 40.0),
                    Vec2::new(0.0, 40.0),
                ],
            }],
        });

        let frame = generate_frame_gcode(&state, 5);
        assert!(frame.contains(&"G0 X10 Y20".to_string()));
        assert!(frame.contains(&"M3 S5".to_string()));
        assert!(frame.contains(&"G1 X40 Y60".to_string()));
    }
}
