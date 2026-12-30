use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const MAX_UNDO_STEPS: usize = 40;

pub const LAYER_COLORS: [&str; 8] = [
    "#38bdf8", "#ef4444", "#f59e0b", "#10b981", "#a855f7", "#ec4899", "#14b8a6", "#eab308",
];

fn default_true() -> bool {
    true
}

fn default_corner_power_pct() -> f64 {
    10.0
}

fn default_pass_delay() -> f64 {
    0.0
}

/// 2D point in millimeters (world coordinates: +X right, +Y up, origin at bottom-left of stock).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Vec2 {
    pub x: f64,
    pub y: f64,
}

impl Vec2 {
    pub const ZERO: Self = Self { x: 0.0, y: 0.0 };

    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum LaserMode {
    #[default]
    #[serde(rename = "M3")]
    M3,
    #[serde(rename = "M4")]
    M4,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LayerMode {
    #[default]
    Cut,
    Engrave,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    pub id: String,
    pub name: String,
    pub color: String,
    pub mode: LayerMode,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub speed: f64,
    pub power: f64,
    pub passes: u32,
    #[serde(default = "default_pass_delay")]
    pub pass_delay: f64,
    #[serde(default)]
    pub air_assist: bool,
    #[serde(default = "default_corner_power_pct", alias = "cornerPowerPct")]
    pub engrave_corner_power_pct: f64,
}

impl Layer {
    /// Parse `#RRGGBB` hex color into `[r, g, b]`, falling back to sky blue.
    pub fn color_rgb(&self) -> [u8; 3] {
        parse_hex_rgb(&self.color).unwrap_or([0x38, 0xbd, 0xf8])
    }
}

pub fn parse_hex_rgb(hex: &str) -> Option<[u8; 3]> {
    let clean = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if clean.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
    let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
    let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
    Some([r, g, b])
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Contour {
    pub id: String,
    pub layer_id: String,
    #[serde(default = "default_true")]
    pub closed: bool,
    pub points: Vec<Vec2>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub source_file: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub x: f64,
    pub y: f64,
    #[serde(default, alias = "rotation_deg")]
    pub rotation: f64,
    #[serde(default)]
    pub flip_x: bool,
    #[serde(default)]
    pub flip_y: bool,
    #[serde(default)]
    pub base_width: f64,
    #[serde(default)]
    pub base_height: f64,
    #[serde(default)]
    pub contours: Vec<Contour>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockConfig {
    pub stock_width: f64,
    pub stock_height: f64,
    pub margin_x: f64,
    pub margin_y: f64,
}

impl Default for StockConfig {
    fn default() -> Self {
        Self {
            stock_width: 380.0,
            stock_height: 380.0,
            margin_x: 3.0,
            margin_y: 3.0,
        }
    }
}

impl StockConfig {
    pub fn clamped(mut self) -> Self {
        self.stock_width = self.stock_width.clamp(20.0, 3000.0);
        self.stock_height = self.stock_height.clamp(20.0, 3000.0);
        self.margin_x = self.margin_x.clamp(0.0, 200.0);
        self.margin_y = self.margin_y.clamp(0.0, 200.0);
        self
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MachinePrefs {
    pub machine_width: f64,
    pub machine_height: f64,
    #[serde(default)]
    pub laser_mode: LaserMode,
    /// Optional BCP-47 language tag (e.g. "en", "ru", "de"); `None` means auto-detect OS locale.
    #[serde(default)]
    pub language: Option<String>,
}

impl Default for MachinePrefs {
    fn default() -> Self {
        Self {
            machine_width: 380.0,
            machine_height: 380.0,
            laser_mode: LaserMode::M3,
            language: None,
        }
    }
}

impl MachinePrefs {
    pub fn clamped(mut self) -> Self {
        self.machine_width = self.machine_width.clamp(50.0, 3000.0);
        self.machine_height = self.machine_height.clamp(50.0, 3000.0);
        self
    }
}

pub fn create_default_layers() -> Vec<Layer> {
    vec![
        Layer {
            id: "layer_1".to_string(),
            name: "Вырез внутр.".to_string(),
            color: "#38bdf8".to_string(),
            mode: LayerMode::Cut,
            enabled: true,
            speed: 600.0,
            power: 80.0,
            passes: 2,
            pass_delay: 0.0,
            air_assist: true,
            engrave_corner_power_pct: 10.0,
        },
        Layer {
            id: "layer_2".to_string(),
            name: "Контур внешн.".to_string(),
            color: "#ef4444".to_string(),
            mode: LayerMode::Cut,
            enabled: true,
            speed: 500.0,
            power: 90.0,
            passes: 2,
            pass_delay: 0.0,
            air_assist: true,
            engrave_corner_power_pct: 10.0,
        },
        Layer {
            id: "layer_3".to_string(),
            name: "Гравировка".to_string(),
            color: "#f59e0b".to_string(),
            mode: LayerMode::Engrave,
            enabled: true,
            speed: 2400.0,
            power: 25.0,
            passes: 1,
            pass_delay: 0.0,
            air_assist: false,
            engrave_corner_power_pct: 10.0,
        },
    ]
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistorySnapshot {
    pub parts: Vec<Part>,
    pub layers: Vec<Layer>,
    pub active_layer_id: String,
}

#[derive(Clone, Debug, Default)]
pub struct UndoStack {
    entries: VecDeque<HistorySnapshot>,
}

impl UndoStack {
    pub fn push(&mut self, snapshot: HistorySnapshot) {
        if self.entries.back() == Some(&snapshot) {
            return;
        }
        self.entries.push_back(snapshot);
        while self.entries.len() > MAX_UNDO_STEPS {
            self.entries.pop_front();
        }
    }

    pub fn pop(&mut self) -> Option<HistorySnapshot> {
        self.entries.pop_back()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

/// Complete serializable `.json` project format compatible with LaserFlow v2 files.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    #[serde(default = "default_app_name")]
    pub app: String,
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub saved_at: String,
    pub stock_width: f64,
    pub stock_height: f64,
    pub margin_x: f64,
    pub margin_y: f64,
    pub layers: Vec<Layer>,
    pub parts: Vec<Part>,
}

fn default_app_name() -> String {
    "LaserFlow".to_string()
}

fn default_version() -> u32 {
    2
}

#[derive(Clone, Debug)]
pub struct ProjectState {
    pub stock: StockConfig,
    pub machine_prefs: MachinePrefs,
    pub layers: Vec<Layer>,
    pub active_layer_id: String,
    pub parts: Vec<Part>,
    pub selected_part_ids: Vec<String>,
    pub undo_stack: UndoStack,
    pub is_zero_set: bool,
    next_layer_num: u32,
    next_part_num: u32,
}

impl Default for ProjectState {
    fn default() -> Self {
        Self::new()
    }
}

impl ProjectState {
    pub fn new() -> Self {
        let layers = create_default_layers();
        let active_layer_id = layers
            .first()
            .map(|l| l.id.clone())
            .unwrap_or_else(|| "layer_1".to_string());
        let next_layer_num = compute_next_layer_num(&layers);
        Self {
            stock: StockConfig::default(),
            machine_prefs: MachinePrefs::default(),
            layers,
            active_layer_id,
            parts: Vec::new(),
            selected_part_ids: Vec::new(),
            undo_stack: UndoStack::default(),
            is_zero_set: false,
            next_layer_num,
            next_part_num: 1,
        }
    }

    pub fn push_history(&mut self) {
        self.undo_stack.push(HistorySnapshot {
            parts: self.parts.clone(),
            layers: self.layers.clone(),
            active_layer_id: self.active_layer_id.clone(),
        });
    }

    pub fn undo(&mut self) -> bool {
        let Some(snap) = self.undo_stack.pop() else {
            return false;
        };
        self.parts = snap.parts;
        self.layers = if snap.layers.is_empty() {
            create_default_layers()
        } else {
            snap.layers
        };
        self.active_layer_id = snap.active_layer_id;
        self.selected_part_ids.clear();
        self.is_zero_set = false;
        self.next_layer_num = compute_next_layer_num(&self.layers);
        true
    }

    pub fn next_part_id(&mut self) -> String {
        let id = format!("part_{}", self.next_part_num);
        self.next_part_num += 1;
        id
    }

    pub fn next_layer_id(&mut self) -> String {
        let id = format!("layer_{}", self.next_layer_num);
        self.next_layer_num += 1;
        id
    }

    pub fn to_project_file(&self, saved_at: impl Into<String>) -> ProjectFile {
        ProjectFile {
            app: "LaserFlow".to_string(),
            version: 2,
            saved_at: saved_at.into(),
            stock_width: self.stock.stock_width,
            stock_height: self.stock.stock_height,
            margin_x: self.stock.margin_x,
            margin_y: self.stock.margin_y,
            layers: self.layers.clone(),
            parts: self.parts.clone(),
        }
    }

    pub fn load_project_file(&mut self, file: ProjectFile) {
        if !self.parts.is_empty() {
            self.push_history();
        }
        self.stock = StockConfig {
            stock_width: file.stock_width,
            stock_height: file.stock_height,
            margin_x: file.margin_x,
            margin_y: file.margin_y,
        }
        .clamped();
        self.layers = if file.layers.is_empty() {
            create_default_layers()
        } else {
            file.layers
        };
        self.active_layer_id = self
            .layers
            .first()
            .map(|l| l.id.clone())
            .unwrap_or_else(|| "layer_1".to_string());
        self.parts = file.parts;
        self.selected_part_ids.clear();
        self.is_zero_set = false;
        self.next_layer_num = compute_next_layer_num(&self.layers);
        self.next_part_num = compute_next_part_num(&self.parts);
    }
}

fn compute_next_layer_num(layers: &[Layer]) -> u32 {
    layers
        .iter()
        .filter_map(|l| l.id.rsplit('_').next()?.parse::<u32>().ok())
        .max()
        .unwrap_or(0)
        + 1
}

fn compute_next_part_num(parts: &[Part]) -> u32 {
    parts
        .iter()
        .filter_map(|p| p.id.rsplit('_').next()?.parse::<u32>().ok())
        .max()
        .unwrap_or(0)
        + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn undo_stack_respects_max_steps_and_deduplicates() {
        let mut stack = UndoStack::default();
        let base_layers = create_default_layers();

        let snap = HistorySnapshot {
            parts: vec![],
            layers: base_layers.clone(),
            active_layer_id: "layer_1".to_string(),
        };
        stack.push(snap.clone());
        stack.push(snap);
        assert_eq!(stack.len(), 1);

        for i in 0..50 {
            stack.push(HistorySnapshot {
                parts: vec![Part {
                    id: format!("part_{i}"),
                    name: format!("p{i}"),
                    source_file: "test.dxf".to_string(),
                    enabled: true,
                    x: i as f64,
                    y: 0.0,
                    rotation: 0.0,
                    flip_x: false,
                    flip_y: false,
                    base_width: 10.0,
                    base_height: 10.0,
                    contours: vec![],
                }],
                layers: base_layers.clone(),
                active_layer_id: "layer_1".to_string(),
            });
        }
        assert_eq!(stack.len(), MAX_UNDO_STEPS);

        let last = stack.pop().expect("latest snapshot");
        assert_eq!(last.parts[0].id, "part_49");
    }

    #[test]
    fn deserializes_legacy_laserflow_js_project_json() {
        let legacy_json = r##"{
            "app": "LaserFlow",
            "version": 2,
            "savedAt": "2026-12-28T00:00:00.000Z",
            "stockWidth": 300,
            "stockHeight": 200,
            "marginX": 5,
            "marginY": 5,
            "layers": [
                {
                    "id": "layer_1",
                    "name": "Вырез внутр.",
                    "color": "#38bdf8",
                    "mode": "cut",
                    "enabled": true,
                    "speed": 600,
                    "power": 80,
                    "passes": 2,
                    "passDelay": 0,
                    "airAssist": true
                }
            ],
            "parts": [
                {
                    "id": "part_1",
                    "name": "bracket",
                    "sourceFile": "bracket.dxf",
                    "enabled": true,
                    "x": 12.5,
                    "y": 15.0,
                    "rotation": 90,
                    "flipX": false,
                    "flipY": false,
                    "baseWidth": 40,
                    "baseHeight": 20,
                    "contours": [
                        {
                            "id": "c_1",
                            "layerId": "layer_1",
                            "closed": true,
                            "points": [{"x": 0, "y": 0}, {"x": 40, "y": 0}, {"x": 40, "y": 20}]
                        }
                    ]
                }
            ]
        }"##;

        let parsed: ProjectFile = serde_json::from_str(legacy_json).expect("valid legacy JSON");
        assert_eq!(parsed.stock_width, 300.0);
        assert_eq!(parsed.layers[0].color_rgb(), [0x38, 0xbd, 0xf8]);
        assert_eq!(parsed.layers[0].engrave_corner_power_pct, 10.0);
        assert_eq!(parsed.parts[0].rotation, 90.0);
        assert_eq!(parsed.parts[0].contours[0].points.len(), 3);

        let mut state = ProjectState::new();
        state.load_project_file(parsed);
        assert_eq!(state.next_part_id(), "part_2");
        assert_eq!(state.next_layer_id(), "layer_2");
    }
}
