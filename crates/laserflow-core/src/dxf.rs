use crate::geom2d::{
    dist, is_contour_inside_contour, points_bounds, polygon_area, polyline_length,
};
use crate::state::{Contour, Layer, Part, ProjectState, Vec2};
use std::f64::consts::PI;
use thiserror::Error;

pub const WELD_TOL: f64 = 0.15;
pub const DUP_TOL: f64 = 0.05;
pub const MIN_AREA_MM2: f64 = 0.05;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ImportUnits {
    #[default]
    Auto,
    Mm,
    Cm,
    Inch,
    Meter,
}

impl ImportUnits {
    fn scale_to_mm(self, header_insunits: Option<i32>) -> f64 {
        match self {
            ImportUnits::Mm => 1.0,
            ImportUnits::Cm => 10.0,
            ImportUnits::Inch => 25.4,
            ImportUnits::Meter => 1000.0,
            ImportUnits::Auto => match header_insunits {
                Some(1) => 25.4,   // Inches
                Some(5) => 10.0,   // Centimeters
                Some(6) => 1000.0, // Meters
                _ => 1.0,          // Millimeters (4) or unitless (0)
            },
        }
    }
}

#[derive(Debug, Error)]
pub enum DxfError {
    #[error("no valid contours found in DXF file '{0}'")]
    NoContours(String),
}

#[derive(Clone, Debug, PartialEq)]
pub struct ParsedDxf {
    pub file_name: String,
    pub width: f64,
    pub height: f64,
    pub detected_insunits: Option<i32>,
    pub scale_applied: f64,
    pub contours: Vec<Contour>,
}

impl ParsedDxf {
    pub fn into_part(self, state: &mut ProjectState, x: Option<f64>, y: Option<f64>) -> Part {
        let id = state.next_part_id();
        let name = self
            .file_name
            .strip_suffix(".dxf")
            .or_else(|| self.file_name.strip_suffix(".DXF"))
            .unwrap_or(&self.file_name)
            .to_string();
        let px = x.unwrap_or(state.stock.margin_x + 2.0);
        let py = y.unwrap_or(state.stock.margin_y + 2.0);
        Part {
            id,
            name,
            source_file: self.file_name,
            enabled: true,
            x: (px * 10.0).round() / 10.0,
            y: (py * 10.0).round() / 10.0,
            rotation: 0.0,
            flip_x: false,
            flip_y: false,
            base_width: self.width,
            base_height: self.height,
            contours: self.contours,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct BulgeVertex {
    x: f64,
    y: f64,
    bulge: f64,
}

#[derive(Clone, Debug)]
struct DxfPair {
    code: i32,
    val: String,
}

#[derive(Clone, Debug)]
struct CandidateContour {
    points: Vec<Vec2>,
    closed: bool,
}

fn parse_pairs(text: &str) -> Vec<DxfPair> {
    let lines: Vec<&str> = text.lines().collect();
    let mut pairs = Vec::with_capacity(lines.len() / 2);
    let mut i = 0;
    while i + 1 < lines.len() {
        if let Ok(code) = lines[i].trim().parse::<i32>() {
            pairs.push(DxfPair {
                code,
                val: lines[i + 1].trim().to_string(),
            });
        }
        i += 2;
    }
    pairs
}

fn detect_insunits(pairs: &[DxfPair]) -> Option<i32> {
    let mut in_header = false;
    let mut i = 0;
    while i < pairs.len() {
        let p = &pairs[i];
        if p.code == 0 && p.val == "SECTION" {
            if pairs.get(i + 1).is_some_and(|n| n.code == 2 && n.val == "HEADER") {
                in_header = true;
            }
            i += 2;
            continue;
        }
        if p.code == 0 && p.val == "ENDSEC" {
            if in_header {
                break;
            }
            i += 1;
            continue;
        }
        if in_header && p.code == 9 && p.val == "$INSUNITS" {
            if let Some(next) = pairs.get(i + 1) {
                if next.code == 70 {
                    return next.val.parse::<i32>().ok();
                }
            }
        }
        i += 1;
    }
    None
}

fn arc_points_from_bulge(p1: BulgeVertex, p2: BulgeVertex, bulge: f64) -> Vec<Vec2> {
    let end_pt = Vec2::new(p2.x, p2.y);
    if bulge.abs() < 1e-6 {
        return vec![end_pt];
    }
    let dx = p2.x - p1.x;
    let dy = p2.y - p1.y;
    let chord = (dx * dx + dy * dy).sqrt();
    if chord < 1e-6 {
        return vec![end_pt];
    }
    let theta = 4.0 * bulge.atan();
    let sin_half = (theta.abs() * 0.5).sin();
    if sin_half < 1e-6 {
        return vec![end_pt];
    }
    let radius = chord / (2.0 * sin_half);
    let sagitta = bulge.abs() * chord * 0.5;
    let dist_to_center = radius - sagitta;
    let sign = if bulge > 0.0 { 1.0 } else { -1.0 };
    let mx = (p1.x + p2.x) * 0.5;
    let my = (p1.y + p2.y) * 0.5;
    let nx = (-dy / chord) * sign;
    let ny = (dx / chord) * sign;
    let cx = mx + nx * dist_to_center;
    let cy = my + ny * dist_to_center;
    let a1 = (p1.y - cy).atan2(p1.x - cx);
    let steps = ((theta.abs() * radius) / 0.8).ceil().clamp(4.0, 64.0) as usize;

    let mut pts = Vec::with_capacity(steps);
    for i in 1..=steps {
        let a = a1 + (theta * (i as f64)) / (steps as f64);
        pts.push(Vec2::new(cx + radius * a.cos(), cy + radius * a.sin()));
    }
    if let Some(last) = pts.last_mut() {
        *last = end_pt;
    }
    pts
}

fn build_poly_from_bulge_vertices(verts: &[BulgeVertex], closed: bool) -> Vec<Vec2> {
    if verts.len() < 2 {
        return Vec::new();
    }
    let mut out = vec![Vec2::new(verts[0].x, verts[0].y)];
    let count = if closed { verts.len() } else { verts.len() - 1 };
    for i in 0..count {
        let v1 = verts[i];
        let v2 = verts[(i + 1) % verts.len()];
        out.extend(arc_points_from_bulge(v1, v2, v1.bulge));
    }
    out
}

fn sample_circle_or_arc(
    cx: f64,
    cy: f64,
    r: f64,
    start_deg: f64,
    end_deg: f64,
    is_circle: bool,
) -> Vec<Vec2> {
    if r <= 0.0 {
        return Vec::new();
    }
    let a1 = if is_circle { 0.0 } else { start_deg.to_radians() };
    let mut a2 = if is_circle {
        PI * 2.0
    } else {
        end_deg.to_radians()
    };
    if !is_circle && a1 >= a2 {
        a2 += PI * 2.0;
    }
    let sweep = a2 - a1;
    let steps = ((sweep * r) / 0.8).ceil().clamp(12.0, 128.0) as usize;
    let mut pts = Vec::with_capacity(steps + 1);
    for i in 0..=steps {
        let a = a1 + (sweep * (i as f64)) / (steps as f64);
        pts.push(Vec2::new(cx + r * a.cos(), cy + r * a.sin()));
    }
    pts
}

fn parse_entities(pairs: &[DxfPair], scale: f64) -> (Vec<Vec<Vec2>>, Vec<Vec<Vec2>>) {
    let mut open_chains = Vec::new();
    let mut closed_polys = Vec::new();
    let mut in_entities = false;
    let mut i = 0;

    while i < pairs.len() {
        let p = &pairs[i];
        if p.code == 0 && p.val == "SECTION" {
            if pairs
                .get(i + 1)
                .is_some_and(|n| n.code == 2 && n.val == "ENTITIES")
            {
                in_entities = true;
            }
            i += 2;
            continue;
        }
        if p.code == 0 && p.val == "ENDSEC" {
            if in_entities {
                break;
            }
            i += 1;
            continue;
        }
        if !in_entities || p.code != 0 {
            i += 1;
            continue;
        }

        let entity_type = p.val.as_str();
        i += 1;

        match entity_type {
            "LINE" => {
                let (mut x1, mut y1, mut x2, mut y2) = (0.0, 0.0, 0.0, 0.0);
                while i < pairs.len() && pairs[i].code != 0 {
                    let v = pairs[i].val.parse::<f64>().unwrap_or(0.0) * scale;
                    match pairs[i].code {
                        10 => x1 = v,
                        20 => y1 = v,
                        11 => x2 = v,
                        21 => y2 = v,
                        _ => {}
                    }
                    i += 1;
                }
                open_chains.push(vec![Vec2::new(x1, y1), Vec2::new(x2, y2)]);
            }
            "LWPOLYLINE" => {
                let mut verts = Vec::new();
                let mut cur_v: Option<BulgeVertex> = None;
                let mut flags = 0;
                while i < pairs.len() && pairs[i].code != 0 {
                    match pairs[i].code {
                        70 => flags = pairs[i].val.parse::<i32>().unwrap_or(0),
                        10 => {
                            if let Some(prev) = cur_v.take() {
                                verts.push(prev);
                            }
                            cur_v = Some(BulgeVertex {
                                x: pairs[i].val.parse::<f64>().unwrap_or(0.0) * scale,
                                y: 0.0,
                                bulge: 0.0,
                            });
                        }
                        20 => {
                            if let Some(v) = cur_v.as_mut() {
                                v.y = pairs[i].val.parse::<f64>().unwrap_or(0.0) * scale;
                            }
                        }
                        42 => {
                            if let Some(v) = cur_v.as_mut() {
                                v.bulge = pairs[i].val.parse::<f64>().unwrap_or(0.0);
                            }
                        }
                        _ => {}
                    }
                    i += 1;
                }
                if let Some(last) = cur_v {
                    verts.push(last);
                }
                let is_closed = (flags & 1) == 1;
                let poly_pts = build_poly_from_bulge_vertices(&verts, is_closed);
                if poly_pts.len() >= 2 {
                    if is_closed {
                        closed_polys.push(poly_pts);
                    } else {
                        open_chains.push(poly_pts);
                    }
                }
            }
            "POLYLINE" => {
                let mut p_flags = 0;
                while i < pairs.len() && pairs[i].code != 0 {
                    if pairs[i].code == 70 {
                        p_flags = pairs[i].val.parse::<i32>().unwrap_or(0);
                    }
                    i += 1;
                }
                let mut p_verts = Vec::new();
                while i < pairs.len() {
                    if pairs[i].code == 0 && pairs[i].val == "SEQEND" {
                        i += 1;
                        break;
                    }
                    if pairs[i].code == 0 && pairs[i].val == "VERTEX" {
                        i += 1;
                        let (mut vx, mut vy, mut vb) = (0.0, 0.0, 0.0);
                        while i < pairs.len() && pairs[i].code != 0 {
                            match pairs[i].code {
                                10 => vx = pairs[i].val.parse::<f64>().unwrap_or(0.0) * scale,
                                20 => vy = pairs[i].val.parse::<f64>().unwrap_or(0.0) * scale,
                                42 => vb = pairs[i].val.parse::<f64>().unwrap_or(0.0),
                                _ => {}
                            }
                            i += 1;
                        }
                        p_verts.push(BulgeVertex {
                            x: vx,
                            y: vy,
                            bulge: vb,
                        });
                    } else {
                        i += 1;
                    }
                }
                let p_closed = (p_flags & 1) == 1;
                let pts = build_poly_from_bulge_vertices(&p_verts, p_closed);
                if pts.len() >= 2 {
                    if p_closed {
                        closed_polys.push(pts);
                    } else {
                        open_chains.push(pts);
                    }
                }
            }
            "CIRCLE" | "ARC" => {
                let is_circle = entity_type == "CIRCLE";
                let (mut cx, mut cy, mut r, mut sa, mut ea) = (0.0, 0.0, 0.0, 0.0, 360.0);
                while i < pairs.len() && pairs[i].code != 0 {
                    let raw = pairs[i].val.parse::<f64>().unwrap_or(0.0);
                    match pairs[i].code {
                        10 => cx = raw * scale,
                        20 => cy = raw * scale,
                        40 => r = raw * scale,
                        50 => sa = raw,
                        51 => ea = raw,
                        _ => {}
                    }
                    i += 1;
                }
                let arc_pts = sample_circle_or_arc(cx, cy, r, sa, ea, is_circle);
                if arc_pts.len() >= 3 {
                    if is_circle {
                        closed_polys.push(arc_pts);
                    } else {
                        open_chains.push(arc_pts);
                    }
                }
            }
            _ => {}
        }
    }

    (open_chains, closed_polys)
}

fn weld_chains(chains: Vec<Vec<Vec2>>) -> Vec<Vec<Vec2>> {
    let mut pool = chains;
    let mut merged = true;
    while merged {
        merged = false;
        'outer: for i in 0..pool.len() {
            if pool[i].len() < 2 {
                continue;
            }
            let a_start = pool[i][0];
            let a_end = pool[i][pool[i].len() - 1];
            if dist(a_start, a_end) <= WELD_TOL && pool[i].len() > 3 {
                continue;
            }
            for j in (i + 1)..pool.len() {
                if pool[j].len() < 2 {
                    continue;
                }
                let b_start = pool[j][0];
                let b_end = pool[j][pool[j].len() - 1];
                let new_chain = if dist(a_end, b_start) <= WELD_TOL {
                    let mut c = pool[i].clone();
                    c.extend_from_slice(&pool[j][1..]);
                    c
                } else if dist(a_end, b_end) <= WELD_TOL {
                    let mut c = pool[i].clone();
                    c.extend(pool[j][..pool[j].len() - 1].iter().rev().copied());
                    c
                } else if dist(a_start, b_end) <= WELD_TOL {
                    let mut c = pool[j].clone();
                    c.extend_from_slice(&pool[i][1..]);
                    c
                } else if dist(a_start, b_start) <= WELD_TOL {
                    let mut c: Vec<Vec2> = pool[j][1..].iter().rev().copied().collect();
                    c.extend_from_slice(&pool[i]);
                    c
                } else {
                    continue;
                };
                pool[i] = new_chain;
                pool.remove(j);
                merged = true;
                break 'outer;
            }
        }
    }
    pool
}

fn clean_consecutive_points(pts: &[Vec2], closed: bool) -> Vec<Vec2> {
    if pts.len() < 2 {
        return Vec::new();
    }
    let mut out = vec![pts[0]];
    for &p in &pts[1..] {
        if dist(*out.last().unwrap(), p) > 1e-4 {
            out.push(p);
        }
    }
    if closed && out.len() > 2 && dist(out[0], *out.last().unwrap()) <= 1e-4 {
        out.pop();
    }
    out
}

fn are_contours_duplicate(a: &CandidateContour, b: &CandidateContour) -> bool {
    if a.closed != b.closed || a.points.len() != b.points.len() || a.points.len() < 2 {
        return false;
    }
    let ba = points_bounds(&a.points);
    let bb = points_bounds(&b.points);
    if (ba.min_x - bb.min_x).abs() > DUP_TOL
        || (ba.max_x - bb.max_x).abs() > DUP_TOL
        || (ba.min_y - bb.min_y).abs() > DUP_TOL
        || (ba.max_y - bb.max_y).abs() > DUP_TOL
    {
        return false;
    }
    let n = a.points.len();
    if !a.closed {
        let fwd_ok = (0..n).all(|i| dist(a.points[i], b.points[i]) <= DUP_TOL);
        let rev_ok = (0..n).all(|i| dist(a.points[i], b.points[n - 1 - i]) <= DUP_TOL);
        return fwd_ok || rev_ok;
    }
    for shift in 0..n {
        if dist(a.points[0], b.points[shift]) <= DUP_TOL {
            let mut match_fwd = true;
            let mut match_rev = true;
            for k in 1..n {
                let idx_fwd = (shift + k) % n;
                let idx_rev = (shift + n - k) % n;
                if dist(a.points[k], b.points[idx_fwd]) > DUP_TOL {
                    match_fwd = false;
                }
                if dist(a.points[k], b.points[idx_rev]) > DUP_TOL {
                    match_rev = false;
                }
                if !match_fwd && !match_rev {
                    break;
                }
            }
            if match_fwd || match_rev {
                return true;
            }
        }
    }
    false
}

fn deduplicate_contours(list: Vec<CandidateContour>) -> Vec<CandidateContour> {
    let mut unique: Vec<CandidateContour> = Vec::new();
    for item in list {
        if !unique.iter().any(|u| are_contours_duplicate(&item, u)) {
            unique.push(item);
        }
    }
    unique
}

fn resolve_default_layer_ids(layers: &[Layer]) -> (String, String) {
    if layers.is_empty() {
        return ("layer_1".to_string(), "layer_2".to_string());
    }
    let inner_id = layers
        .iter()
        .find(|l| l.id == "layer_1")
        .unwrap_or(&layers[0])
        .id
        .clone();
    let outer_id = layers
        .iter()
        .find(|l| l.id == "layer_2")
        .unwrap_or_else(|| layers.get(1).unwrap_or(&layers[0]))
        .id
        .clone();
    (inner_id, outer_id)
}

pub fn parse_dxf_text(
    dxf_text: &str,
    file_name: &str,
    layers: &[Layer],
    units: ImportUnits,
) -> Result<ParsedDxf, DxfError> {
    let pairs = parse_pairs(dxf_text);
    let detected_insunits = detect_insunits(&pairs);
    let scale = units.scale_to_mm(detected_insunits);
    let (open_chains, closed_polys) = parse_entities(&pairs, scale);
    let welded = weld_chains(open_chains);

    let mut candidates = Vec::new();
    for poly in closed_polys {
        let cp = clean_consecutive_points(&poly, true);
        if cp.len() >= 3 {
            candidates.push(CandidateContour {
                points: cp,
                closed: true,
            });
        }
    }
    for ch in welded {
        if ch.len() < 2 {
            continue;
        }
        let closed = ch.len() > 3 && dist(ch[0], *ch.last().unwrap()) <= WELD_TOL;
        let clean_ch = clean_consecutive_points(&ch, closed);
        if (closed && clean_ch.len() >= 3) || (!closed && clean_ch.len() >= 2) {
            candidates.push(CandidateContour {
                points: clean_ch,
                closed,
            });
        }
    }

    let unique = deduplicate_contours(candidates);
    let mut filtered = Vec::new();
    let mut all_pts = Vec::new();
    for item in unique {
        if item.closed {
            if polygon_area(&item.points) < MIN_AREA_MM2 {
                continue;
            }
        } else if polyline_length(&item.points, false) < 0.5 {
            continue;
        }
        all_pts.extend_from_slice(&item.points);
        filtered.push(item);
    }

    if filtered.is_empty() {
        return Err(DxfError::NoContours(file_name.to_string()));
    }

    let bounds = points_bounds(&all_pts);
    for item in &mut filtered {
        for pt in &mut item.points {
            pt.x = ((pt.x - bounds.min_x) * 1000.0).round() / 1000.0;
            pt.y = ((pt.y - bounds.min_y) * 1000.0).round() / 1000.0;
        }
    }

    let (inner_id, outer_id) = resolve_default_layer_ids(layers);
    let mut contours = Vec::with_capacity(filtered.len());
    for (idx, cur) in filtered.iter().enumerate() {
        let mut depth = 0usize;
        if cur.closed {
            for (other_idx, other) in filtered.iter().enumerate() {
                if idx == other_idx || !other.closed {
                    continue;
                }
                if is_contour_inside_contour(&cur.points, &other.points) {
                    depth += 1;
                }
            }
        }
        let is_inner_hole = cur.closed && (depth % 2 == 1);
        contours.push(Contour {
            id: format!("c_{}", idx + 1),
            layer_id: if is_inner_hole {
                inner_id.clone()
            } else {
                outer_id.clone()
            },
            closed: cur.closed,
            points: cur.points.clone(),
        });
    }

    Ok(ParsedDxf {
        file_name: file_name.to_string(),
        width: (bounds.width * 100.0).round() / 100.0,
        height: (bounds.height * 100.0).round() / 100.0,
        detected_insunits,
        scale_applied: scale,
        contours,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::create_default_layers;

    #[test]
    fn parses_welded_outer_rect_and_inner_circle_hole() {
        let dxf = "\
0
SECTION
2
HEADER
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
10
10
20
10
11
60
21
10
0
LINE
10
60
20
10
11
60
21
40
0
LINE
10
60
20
40
11
10
21
40
0
LINE
10
10
20
40
11
10
21
10
0
CIRCLE
10
35
20
25
40
5
0
ENDSEC
0
EOF";

        let layers = create_default_layers();
        let parsed = parse_dxf_text(dxf, "plate.dxf", &layers, ImportUnits::Auto).expect("parse ok");
        assert_eq!(parsed.width, 50.0);
        assert_eq!(parsed.height, 30.0);
        assert_eq!(parsed.contours.len(), 2);

        let hole = parsed
            .contours
            .iter()
            .find(|c| c.layer_id == "layer_1")
            .expect("inner hole on layer_1");
        let outer = parsed
            .contours
            .iter()
            .find(|c| c.layer_id == "layer_2")
            .expect("outer contour on layer_2");
        assert!(hole.closed);
        assert!(outer.closed);
    }

    #[test]
    fn respects_inch_insunits_and_deduplicates() {
        let dxf = "\
0
SECTION
2
HEADER
9
$INSUNITS
70
1
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
70
1
10
0
20
0
10
2
20
0
10
2
20
1
10
0
20
1
0
LWPOLYLINE
70
1
10
0
20
0
10
2
20
0
10
2
20
1
10
0
20
1
0
ENDSEC
0
EOF";
        let layers = create_default_layers();
        let parsed = parse_dxf_text(dxf, "inch.dxf", &layers, ImportUnits::Auto).expect("parse ok");
        assert_eq!(parsed.scale_applied, 25.4);
        assert_eq!(parsed.width, 50.8);
        assert_eq!(parsed.height, 25.4);
        assert_eq!(parsed.contours.len(), 1);
    }
}
