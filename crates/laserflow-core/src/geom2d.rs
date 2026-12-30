use crate::state::{Layer, Part, Vec2};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BBox {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct WorldContour {
    pub id: String,
    pub part_id: String,
    pub layer_id: String,
    pub closed: bool,
    pub points: Vec<Vec2>,
}

pub fn dist(p1: Vec2, p2: Vec2) -> f64 {
    let dx = p2.x - p1.x;
    let dy = p2.y - p1.y;
    (dx * dx + dy * dy).sqrt()
}

pub fn polyline_length(points: &[Vec2], closed: bool) -> f64 {
    if points.len() < 2 {
        return 0.0;
    }
    let mut total = 0.0;
    for pair in points.windows(2) {
        total += dist(pair[0], pair[1]);
    }
    if closed && points.len() > 2 {
        total += dist(points[points.len() - 1], points[0]);
    }
    total
}

pub fn signed_area(points: &[Vec2]) -> f64 {
    if points.len() < 3 {
        return 0.0;
    }
    let mut area = 0.0;
    let n = points.len();
    for i in 0..n {
        let p1 = points[i];
        let p2 = points[(i + 1) % n];
        area += p1.x * p2.y - p2.x * p1.y;
    }
    area * 0.5
}

pub fn polygon_area(points: &[Vec2]) -> f64 {
    signed_area(points).abs()
}

pub fn points_bounds(points: &[Vec2]) -> BBox {
    if points.is_empty() {
        return BBox::default();
    }
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for &p in points {
        if p.x < min_x {
            min_x = p.x;
        }
        if p.y < min_y {
            min_y = p.y;
        }
        if p.x > max_x {
            max_x = p.x;
        }
        if p.y > max_y {
            max_y = p.y;
        }
    }
    BBox {
        min_x,
        min_y,
        max_x,
        max_y,
        width: max_x - min_x,
        height: max_y - min_y,
    }
}

pub fn point_in_polygon(pt: Vec2, polygon: &[Vec2]) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    let mut inside = false;
    let n = polygon.len();
    let mut j = n - 1;
    for i in 0..n {
        let xi = polygon[i].x;
        let yi = polygon[i].y;
        let xj = polygon[j].x;
        let yj = polygon[j].y;

        let dy = yj - yi;
        let denom = if dy.abs() < 1e-12 { 1e-12 } else { dy };
        let intersect = ((yi > pt.y) != (yj > pt.y)) && ((xj - xi) * (pt.y - yi) / denom + xi > pt.x);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

pub fn is_contour_inside_contour(inner_pts: &[Vec2], outer_pts: &[Vec2]) -> bool {
    if inner_pts.is_empty() || outer_pts.len() < 3 {
        return false;
    }
    let b_in = points_bounds(inner_pts);
    let b_out = points_bounds(outer_pts);
    if b_out.min_x > b_in.min_x
        || b_in.max_x > b_out.max_x
        || b_out.min_y > b_in.min_y
        || b_in.max_y > b_out.max_y
    {
        return false;
    }
    let sample_step = (inner_pts.len() / 6).max(1);
    for &pt in inner_pts.iter().step_by(sample_step) {
        if !point_in_polygon(pt, outer_pts) {
            return false;
        }
    }
    true
}

pub fn transform_local_point(pt: Vec2, part: &Part) -> Vec2 {
    let cx = part.base_width * 0.5;
    let cy = part.base_height * 0.5;
    let mut lx = pt.x - cx;
    let mut ly = pt.y - cy;
    if part.flip_x {
        lx = -lx;
    }
    if part.flip_y {
        ly = -ly;
    }
    if part.rotation != 0.0 {
        let rad = part.rotation.to_radians();
        let cos_a = rad.cos();
        let sin_a = rad.sin();
        let rx = lx * cos_a - ly * sin_a;
        let ry = lx * sin_a + ly * cos_a;
        lx = rx;
        ly = ry;
    }
    Vec2::new(part.x + cx + lx, part.y + cy + ly)
}

pub fn get_part_world_contours(part: &Part) -> Vec<WorldContour> {
    part.contours
        .iter()
        .map(|c| WorldContour {
            id: c.id.clone(),
            part_id: part.id.clone(),
            layer_id: c.layer_id.clone(),
            closed: c.closed,
            points: c
                .points
                .iter()
                .map(|&pt| transform_local_point(pt, part))
                .collect(),
        })
        .collect()
}

pub fn get_part_world_bounds(part: &Part) -> BBox {
    let contours = get_part_world_contours(part);
    let all_pts: Vec<Vec2> = contours.into_iter().flat_map(|c| c.points).collect();
    points_bounds(&all_pts)
}

pub fn get_layout_bounds(parts: &[Part], layers: Option<&[Layer]>) -> BBox {
    let mut all_pts = Vec::new();
    for part in parts {
        if !part.enabled {
            continue;
        }
        for c in get_part_world_contours(part) {
            if let Some(layer_list) = layers {
                if let Some(layer) = layer_list.iter().find(|l| l.id == c.layer_id) {
                    if !layer.enabled {
                        continue;
                    }
                }
            }
            all_pts.extend(c.points);
        }
    }
    points_bounds(&all_pts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::Contour;

    #[test]
    fn polygon_area_and_point_in_polygon_work() {
        let rect = vec![
            Vec2::new(0.0, 0.0),
            Vec2::new(10.0, 0.0),
            Vec2::new(10.0, 20.0),
            Vec2::new(0.0, 20.0),
        ];
        assert!((polygon_area(&rect) - 200.0).abs() < 1e-9);
        assert!((polyline_length(&rect, true) - 60.0).abs() < 1e-9);
        assert!(point_in_polygon(Vec2::new(5.0, 10.0), &rect));
        assert!(!point_in_polygon(Vec2::new(15.0, 10.0), &rect));
    }

    #[test]
    fn transform_rotates_and_translates_part() {
        let part = Part {
            id: "part_1".to_string(),
            name: "rect".to_string(),
            source_file: "rect.dxf".to_string(),
            enabled: true,
            x: 10.0,
            y: 20.0,
            rotation: 90.0,
            flip_x: false,
            flip_y: false,
            base_width: 20.0,
            base_height: 10.0,
            contours: vec![Contour {
                id: "c_1".to_string(),
                layer_id: "layer_2".to_string(),
                closed: true,
                points: vec![
                    Vec2::new(0.0, 0.0),
                    Vec2::new(20.0, 0.0),
                    Vec2::new(20.0, 10.0),
                    Vec2::new(0.0, 10.0),
                ],
            }],
        };
        let b = get_part_world_bounds(&part);
        assert!((b.width - 10.0).abs() < 1e-6);
        assert!((b.height - 20.0).abs() < 1e-6);
        assert!((b.min_x - 15.0).abs() < 1e-6);
        assert!((b.min_y - 15.0).abs() < 1e-6);
    }
}
