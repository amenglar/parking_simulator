//! Pure Rust Ackermann kinematics & 2D clearance evaluation core.
//! Mirrors the TypeScript geometry engine so the Tauri desktop runtime can
//! perform high-speed native trajectory safety audits.

use std::f64::consts::PI;

const EPSILON: f64 = 1e-9;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct VehicleSpec {
    pub width: f64,
    pub wheelbase: f64,
    pub front_overhang: f64,
    pub rear_overhang: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct VehiclePose {
    pub x: f64,
    pub y: f64,
    pub heading: f64,
    pub steering_deg: f64,
}

#[derive(Debug, Clone)]
pub enum ObstacleShape {
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        rotation: f64,
    },
    Circle {
        x: f64,
        y: f64,
        radius: f64,
    },
}

#[derive(Debug, Clone)]
pub struct AuditReport {
    pub collided: bool,
    pub first_collision_index: Option<usize>,
    pub min_clearance: f64,
    pub samples_checked: usize,
}

pub fn deg_to_rad(deg: f64) -> f64 {
    deg * PI / 180.0
}

pub fn normalize_angle(mut angle: f64) -> f64 {
    while angle <= -PI {
        angle += 2.0 * PI;
    }
    while angle > PI {
        angle -= 2.0 * PI;
    }
    angle
}

pub fn rotate_point(p: Point, angle: f64) -> Point {
    let (sin, cos) = angle.sin_cos();
    Point {
        x: p.x * cos - p.y * sin,
        y: p.x * sin + p.y * cos,
    }
}

pub fn step_ackermann(pose: VehiclePose, spec: VehicleSpec, signed_distance: f64) -> VehiclePose {
    let tan_delta = deg_to_rad(pose.steering_deg).tan();
    if tan_delta.abs() < 1e-6 {
        return VehiclePose {
            x: pose.x + signed_distance * pose.heading.cos(),
            y: pose.y + signed_distance * pose.heading.sin(),
            ..pose
        };
    }

    let radius = spec.wheelbase / tan_delta;
    let delta_heading = signed_distance / radius;
    let next_heading = pose.heading + delta_heading;

    VehiclePose {
        x: pose.x + radius * (next_heading.sin() - pose.heading.sin()),
        y: pose.y - radius * (next_heading.cos() - pose.heading.cos()),
        heading: normalize_angle(next_heading),
        steering_deg: pose.steering_deg,
    }
}

pub fn car_polygon(spec: VehicleSpec, pose: VehiclePose) -> [Point; 4] {
    let front = spec.wheelbase + spec.front_overhang;
    let rear = spec.rear_overhang;
    let half_w = spec.width / 2.0;
    let local = [
        Point { x: front, y: -half_w },
        Point { x: front, y: half_w },
        Point { x: -rear, y: half_w },
        Point { x: -rear, y: -half_w },
    ];
    local.map(|pt| {
        let r = rotate_point(pt, pose.heading);
        Point {
            x: pose.x + r.x,
            y: pose.y + r.y,
        }
    })
}

fn rect_polygon(x: f64, y: f64, width: f64, height: f64, rotation: f64) -> [Point; 4] {
    let hw = width / 2.0;
    let hh = height / 2.0;
    let local = [
        Point { x: -hw, y: -hh },
        Point { x: hw, y: -hh },
        Point { x: hw, y: hh },
        Point { x: -hw, y: hh },
    ];
    local.map(|pt| {
        let r = rotate_point(pt, rotation);
        Point { x: x + r.x, y: y + r.y }
    })
}

fn dist(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn orientation(a: Point, b: Point, c: Point) -> f64 {
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

fn on_segment(a: Point, b: Point, p: Point) -> bool {
    a.x.min(b.x) - EPSILON <= p.x
        && p.x <= a.x.max(b.x) + EPSILON
        && a.y.min(b.y) - EPSILON <= p.y
        && p.y <= a.y.max(b.y) + EPSILON
}

fn segments_intersect(a1: Point, a2: Point, b1: Point, b2: Point) -> bool {
    let o1 = orientation(a1, a2, b1);
    let o2 = orientation(a1, a2, b2);
    let o3 = orientation(b1, b2, a1);
    let o4 = orientation(b1, b2, a2);

    if o1.abs() < EPSILON && on_segment(a1, a2, b1) {
        return true;
    }
    if o2.abs() < EPSILON && on_segment(a1, a2, b2) {
        return true;
    }
    if o3.abs() < EPSILON && on_segment(b1, b2, a1) {
        return true;
    }
    if o4.abs() < EPSILON && on_segment(b1, b2, a2) {
        return true;
    }
    (o1 > 0.0) != (o2 > 0.0) && (o3 > 0.0) != (o4 > 0.0)
}

fn point_in_polygon(point: Point, poly: &[Point]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = (poly[i].x, poly[i].y);
        let (xj, yj) = (poly[j].x, poly[j].y);
        let intersect =
            (yi > point.y) != (yj > point.y) && point.x < (xj - xi) * (point.y - yi) / (yj - yi + EPSILON) + xi;
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn point_to_segment_distance(p: Point, a: Point, b: Point) -> f64 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < EPSILON {
        return dist(p, a);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / len_sq).clamp(0.0, 1.0);
    let proj = Point {
        x: a.x + t * dx,
        y: a.y + t * dy,
    };
    dist(p, proj)
}

fn polygons_distance(a: &[Point], b: &[Point]) -> f64 {
    for i in 0..a.len() {
        let a1 = a[i];
        let a2 = a[(i + 1) % a.len()];
        for j in 0..b.len() {
            let b1 = b[j];
            let b2 = b[(j + 1) % b.len()];
            if segments_intersect(a1, a2, b1, b2) {
                return 0.0;
            }
        }
    }
    if point_in_polygon(a[0], b) || point_in_polygon(b[0], a) {
        return 0.0;
    }

    let mut best = f64::INFINITY;
    for &pt in a {
        for j in 0..b.len() {
            best = best.min(point_to_segment_distance(pt, b[j], b[(j + 1) % b.len()]));
        }
    }
    for &pt in b {
        for i in 0..a.len() {
            best = best.min(point_to_segment_distance(pt, a[i], a[(i + 1) % a.len()]));
        }
    }
    best
}

pub fn polygon_obstacle_distance(poly: &[Point], obstacle: &ObstacleShape) -> f64 {
    match *obstacle {
        ObstacleShape::Rect {
            x,
            y,
            width,
            height,
            rotation,
        } => {
            let obs_poly = rect_polygon(x, y, width, height, rotation);
            polygons_distance(poly, &obs_poly)
        }
        ObstacleShape::Circle { x, y, radius } => {
            let center = Point { x, y };
            if point_in_polygon(center, poly) {
                return 0.0;
            }
            let mut best = f64::INFINITY;
            for i in 0..poly.len() {
                let d = point_to_segment_distance(center, poly[i], poly[(i + 1) % poly.len()]);
                best = best.min((d - radius).max(0.0));
            }
            best
        }
    }
}

pub fn audit_trajectory(spec: VehicleSpec, poses: &[VehiclePose], obstacles: &[ObstacleShape]) -> AuditReport {
    let mut min_clearance = f64::INFINITY;
    let mut first_collision_index = None;

    for (idx, &pose) in poses.iter().enumerate() {
        let poly = car_polygon(spec, pose);
        for obs in obstacles {
            let d = polygon_obstacle_distance(&poly, obs);
            if d < min_clearance {
                min_clearance = d;
            }
            if d <= EPSILON && first_collision_index.is_none() {
                first_collision_index = Some(idx);
            }
        }
    }

    AuditReport {
        collided: first_collision_index.is_some(),
        first_collision_index,
        min_clearance: if min_clearance.is_finite() { min_clearance } else { -1.0 },
        samples_checked: poses.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_spec() -> VehicleSpec {
        VehicleSpec {
            width: 1.8,
            wheelbase: 2.7,
            front_overhang: 0.96,
            rear_overhang: 0.92,
        }
    }

    #[test]
    fn ackermann_straight_motion() {
        let spec = sample_spec();
        let start = VehiclePose {
            x: 0.0,
            y: 0.0,
            heading: 0.0,
            steering_deg: 0.0,
        };
        let end = step_ackermann(start, spec, 2.5);
        assert!((end.x - 2.5).abs() < 1e-6);
        assert!(end.y.abs() < 1e-6);
    }

    #[test]
    fn ackermann_full_circle_returns_to_origin() {
        let spec = sample_spec();
        let steer_deg = 30.0;
        let radius = spec.wheelbase / deg_to_rad(steer_deg).tan();
        let circumference = 2.0 * PI * radius;
        let start = VehiclePose {
            x: 1.0,
            y: -2.0,
            heading: 0.3,
            steering_deg: steer_deg,
        };
        let end = step_ackermann(start, spec, circumference);
        assert!((end.x - start.x).abs() < 1e-6);
        assert!((end.y - start.y).abs() < 1e-6);
    }

    #[test]
    fn audit_detects_pillar_collision() {
        let spec = sample_spec();
        let poses = vec![
            VehiclePose { x: 0.0, y: 0.0, heading: 0.0, steering_deg: 0.0 },
            VehiclePose { x: 3.0, y: 0.0, heading: 0.0, steering_deg: 0.0 },
        ];
        let obstacles = vec![ObstacleShape::Rect {
            x: 5.5,
            y: 0.0,
            width: 0.5,
            height: 0.5,
            rotation: 0.0,
        }];
        let report = audit_trajectory(spec, &poses, &obstacles);
        assert!(report.collided);
        assert_eq!(report.first_collision_index, Some(1));
    }

    #[test]
    fn audit_clears_distant_cone() {
        let spec = sample_spec();
        let poses = vec![VehiclePose {
            x: 0.0,
            y: 0.0,
            heading: 0.0,
            steering_deg: 0.0,
        }];
        let obstacles = vec![ObstacleShape::Circle {
            x: 10.0,
            y: 0.0,
            radius: 0.3,
        }];
        let report = audit_trajectory(spec, &poses, &obstacles);
        assert!(!report.collided);
        assert!(report.min_clearance > 5.0);
    }
}
