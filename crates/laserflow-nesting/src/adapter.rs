use jagua_rs::io::ext_repr::{ExtItem, ExtOrientation, ExtRotation, ExtSPolygon, ExtShape};
use laserflow_core::{points_bounds, polygon_area, signed_area, Part, Vec2};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RotationPolicy {
    Fixed0,
    Step90,
    Step45,
    Step15,
}

impl RotationPolicy {
    pub fn angles_deg(self) -> Vec<f64> {
        match self {
            RotationPolicy::Fixed0 => vec![0.0],
            RotationPolicy::Step90 => vec![0.0, 90.0, 180.0, 270.0],
            RotationPolicy::Step45 => (0..8).map(|i| f64::from(i) * 45.0).collect(),
            RotationPolicy::Step15 => (0..24).map(|i| f64::from(i) * 15.0).collect(),
        }
    }

    pub fn angles_rad(self) -> Vec<f32> {
        self.angles_deg()
            .into_iter()
            .map(|d| (d as f32).to_radians())
            .collect()
    }
}

/// Extract the primary outer polygon of a `Part` in local coordinates (0..width, 0..height).
/// If the part has no closed contours (e.g. open engraving paths), falls back to its bounding box.
pub fn extract_part_outer_polygon(part: &Part) -> Vec<Vec2> {
    let mut best_closed: Option<&[Vec2]> = None;
    let mut best_area = 0.0_f64;

    for c in &part.contours {
        if c.closed && c.points.len() >= 3 {
            let area = polygon_area(&c.points);
            if area > best_area {
                best_area = area;
                best_closed = Some(&c.points);
            }
        }
    }

    let mut poly = if let Some(pts) = best_closed {
        pts.to_vec()
    } else {
        let all_pts: Vec<Vec2> = part
            .contours
            .iter()
            .flat_map(|c| c.points.iter().copied())
            .collect();
        let b = points_bounds(&all_pts);
        let w = b.width.max(1.0);
        let h = b.height.max(1.0);
        vec![
            Vec2::new(b.min_x, b.min_y),
            Vec2::new(b.min_x + w, b.min_y),
            Vec2::new(b.min_x + w, b.min_y + h),
            Vec2::new(b.min_x, b.min_y + h),
        ]
    };

    // Ensure counter-clockwise winding for consistent outward offsetting and jagua-rs import.
    if signed_area(&poly) < 0.0 {
        poly.reverse();
    }
    poly
}

/// Offset a CCW polygon outward by `dist_mm` (used for `(part_spacing_mm + kerf_mm) / 2.0`).
/// Sharp spikes at acute corners are miter-clamped to `2.0 * dist_mm`.
pub fn offset_polygon_outward(poly: &[Vec2], dist_mm: f64) -> Vec<Vec2> {
    if poly.len() < 3 || dist_mm <= 1e-6 {
        return poly.to_vec();
    }
    let n = poly.len();
    let mut out = Vec::with_capacity(n);
    let max_miter = dist_mm * 2.0;

    for i in 0..n {
        let prev = poly[(i + n - 1) % n];
        let curr = poly[i];
        let next = poly[(i + 1) % n];

        let e1 = normalize_or_zero(curr.x - prev.x, curr.y - prev.y);
        let e2 = normalize_or_zero(next.x - curr.x, next.y - curr.y);

        // Outward normals for CCW polygon: (dy, -dx)
        let n1 = Vec2::new(e1.y, -e1.x);
        let n2 = Vec2::new(e2.y, -e2.x);

        let bx = n1.x + n2.x;
        let by = n1.y + n2.y;
        let b_len = (bx * bx + by * by).sqrt();

        if b_len < 1e-6 {
            out.push(Vec2::new(curr.x + n1.x * dist_mm, curr.y + n1.y * dist_mm));
        } else {
            let ux = bx / b_len;
            let uy = by / b_len;
            let cos_half = (ux * n1.x + uy * n1.y).max(0.25);
            let miter_len = (dist_mm / cos_half).min(max_miter);
            out.push(Vec2::new(curr.x + ux * miter_len, curr.y + uy * miter_len));
        }
    }
    out
}

fn normalize_or_zero(dx: f64, dy: f64) -> Vec2 {
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-9 {
        Vec2::ZERO
    } else {
        Vec2::new(dx / len, dy / len)
    }
}

/// Convert a `Part` into a `jagua_rs` `ExtItem` with spacing/kerf padding and rotation policy.
pub fn part_to_ext_item(
    item_id: usize,
    part: &Part,
    padding_mm: f64,
    rotation_policy: RotationPolicy,
) -> ExtItem {
    let outer = extract_part_outer_polygon(part);
    let padded = offset_polygon_outward(&outer, padding_mm);
    let pts: Vec<(f32, f32)> = padded
        .into_iter()
        .map(|p| (p.x as f32, p.y as f32))
        .collect();

    ExtItem {
        id: item_id,
        shape: ExtShape::SimplePolygon(ExtSPolygon(pts)),
        orientation: ExtOrientation {
            rotation: ExtRotation::Discrete {
                angles: rotation_policy.angles_rad(),
            },
            reflection_axes: vec![],
        },
        min_quality: None,
    }
}
