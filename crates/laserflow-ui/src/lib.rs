//! Native ArtCraft-inspired interface for GRBL-Craft.

use eframe::egui::{self, Align, Color32, Layout, RichText, Stroke, Vec2};
use laserflow_core::{parse_dxf_text, ImportUnits, ProjectState};
use std::path::PathBuf;

const BACKGROUND: Color32 = Color32::from_rgb(15, 23, 42);
const PANEL: Color32 = Color32::from_rgb(30, 41, 59);
const CARD: Color32 = Color32::from_rgb(22, 32, 50);
const BORDER: Color32 = Color32::from_rgb(51, 65, 85);
const TEXT: Color32 = Color32::from_rgb(226, 232, 240);
const MUTED: Color32 = Color32::from_rgb(148, 163, 184);
const ACCENT: Color32 = Color32::from_rgb(56, 189, 248);
const GREEN: Color32 = Color32::from_rgb(16, 185, 129);

pub fn run() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 760.0])
            .with_min_inner_size([850.0, 600.0]),
        ..Default::default()
    };

    eframe::run_native(
        "GRBL-Craft",
        options,
        Box::new(|creation_context| Ok(Box::new(GrblCraftApp::new(creation_context)))),
    )
}

#[derive(Default)]
enum Screen {
    #[default]
    Home,
    Editor,
}

struct GrblCraftApp {
    screen: Screen,
    project: ProjectState,
    message: Option<String>,
    message_is_error: bool,
}

impl GrblCraftApp {
    fn new(creation_context: &eframe::CreationContext<'_>) -> Self {
        apply_theme(&creation_context.egui_ctx);
        Self {
            screen: Screen::Home,
            project: ProjectState::new(),
            message: None,
            message_is_error: false,
        }
    }

    fn new_project(&mut self) {
        self.project = ProjectState::new();
        self.screen = Screen::Editor;
        self.message = None;
    }

    fn import_dxf(&mut self, path: PathBuf) {
        let result = std::fs::read_to_string(&path)
            .map_err(|error| format!("Не удалось прочитать файл: {error}"))
            .and_then(|text| {
                let file_name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("drawing.dxf");
                parse_dxf_text(&text, file_name, &self.project.layers, ImportUnits::Auto)
                    .map_err(|error| error.to_string())
            });

        match result {
            Ok(parsed) => {
                self.project.push_history();
                let part = parsed.into_part(&mut self.project, None, None);
                let dimensions = format!("{:.1} × {:.1} мм", part.base_width, part.base_height);
                self.project.parts.push(part);
                self.screen = Screen::Editor;
                self.message = Some(format!("Чертёж добавлен: {dimensions}"));
                self.message_is_error = false;
            }
            Err(error) => {
                self.message = Some(format!("Ошибка импорта DXF: {error}"));
                self.message_is_error = true;
            }
        }
    }

    fn choose_dxf(&mut self) {
        if let Some(path) = rfd::FileDialog::new()
            .add_filter("Чертежи DXF", &["dxf"])
            .pick_file()
        {
            self.import_dxf(path);
        }
    }

    fn top_bar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.add_space(24.0);
            brand_mark(ui);
            ui.add_space(10.0);
            ui.vertical(|ui| {
                ui.label(RichText::new("GRBL-CRAFT").size(15.0).strong().color(TEXT));
                ui.label(
                    RichText::new("LASER WORKSPACE")
                        .size(9.0)
                        .strong()
                        .color(MUTED),
                );
            });

            ui.add_space(34.0);
            let is_home = matches!(self.screen, Screen::Home);
            if nav_button(ui, "Главная", is_home).clicked() {
                self.screen = Screen::Home;
            }
            if nav_button(ui, "Проект", !is_home).clicked() {
                self.screen = Screen::Editor;
            }

            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                let status = egui::Frame::new()
                    .fill(Color32::from_rgb(17, 48, 55))
                    .corner_radius(egui::CornerRadius::same(16))
                    .inner_margin(egui::Margin::symmetric(11, 6));
                status.show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.painter().circle_filled(
                            ui.cursor().left_top() + Vec2::new(3.0, 9.0),
                            3.0,
                            GREEN,
                        );
                        ui.add_space(7.0);
                        ui.label(
                            RichText::new("Станок не подключён")
                                .size(11.0)
                                .color(Color32::from_rgb(167, 243, 208)),
                        );
                    });
                });
            });
        });
        ui.add_space(10.0);
        ui.separator();
    }

    fn home(&mut self, ui: &mut egui::Ui) {
        egui::ScrollArea::vertical()
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.add_space(32.0);
                ui.horizontal(|ui| {
                    ui.add_space(46.0);
                    ui.vertical(|ui| {
                        eyebrow(ui, "ПОДГОТОВКА ЛАЗЕРНОЙ РЕЗКИ");
                        ui.add_space(14.0);
                        ui.label(
                            RichText::new("От чертежа\nдо готового раскроя")
                                .size(38.0)
                                .strong()
                                .color(TEXT),
                        );
                        ui.add_space(12.0);
                        ui.label(
                            RichText::new(
                                "Откройте DXF-чертёж и начните подготовку проекта\n\
                                 в едином нативном рабочем пространстве.",
                            )
                            .size(15.0)
                            .line_height(Some(23.0))
                            .color(MUTED),
                        );
                        ui.add_space(24.0);
                        ui.horizontal(|ui| {
                            if ui
                                .add_sized(
                                    [178.0, 44.0],
                                    egui::Button::new(
                                        RichText::new("＋  Новый проект")
                                            .strong()
                                            .color(BACKGROUND),
                                    )
                                    .fill(ACCENT),
                                )
                                .clicked()
                            {
                                self.new_project();
                            }
                            ui.add_space(10.0);
                            if ui
                                .add_sized(
                                    [178.0, 44.0],
                                    egui::Button::new(
                                        RichText::new("⇧  Импортировать DXF").strong().color(TEXT),
                                    )
                                    .fill(PANEL)
                                    .stroke(Stroke::new(1.0, BORDER)),
                                )
                                .clicked()
                            {
                                self.choose_dxf();
                            }
                        });
                        if let Some(message) = &self.message {
                            ui.add_space(10.0);
                            let color = if self.message_is_error {
                                Color32::from_rgb(248, 113, 113)
                            } else {
                                Color32::from_rgb(110, 231, 183)
                            };
                            ui.label(RichText::new(message).color(color).size(12.0));
                        }
                    });
                    ui.add_space(28.0);
                    design_preview(ui);
                });

                ui.add_space(42.0);
                ui.horizontal(|ui| {
                    ui.add_space(46.0);
                    ui.label(
                        RichText::new("ВАШ РАБОЧИЙ ПРОЦЕСС")
                            .size(10.0)
                            .strong()
                            .color(MUTED),
                    );
                    ui.add_space(8.0);
                    ui.separator();
                });
                ui.add_space(14.0);
                ui.horizontal(|ui| {
                    ui.add_space(46.0);
                    workflow_card(
                        ui,
                        "01",
                        "Импортируйте чертёж",
                        "Импорт DXF и просмотр контуров в миллиметрах.",
                        ACCENT,
                    );
                    ui.add_space(12.0);
                    workflow_card(
                        ui,
                        "02",
                        "Подготовьте раскрой",
                        "Движок Nesting уже входит в проект.",
                        Color32::from_rgb(167, 139, 250),
                    );
                    ui.add_space(12.0);
                    workflow_card(
                        ui,
                        "03",
                        "Запустите станок",
                        "GRBL-драйвер подключается на следующем этапе.",
                        GREEN,
                    );
                });
                ui.add_space(34.0);
            });
    }

    fn editor(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.heading(RichText::new("Рабочая область").color(TEXT));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.button("＋ Импорт DXF").clicked() {
                    self.choose_dxf();
                }
                if ui.button("Новый проект").clicked() {
                    self.new_project();
                }
            });
        });
        ui.add_space(12.0);
        ui.columns(2, |columns| {
            columns[0].vertical(|ui| {
                canvas(ui, &self.project);
            });
            columns[1].vertical(|ui| {
                ui.label(RichText::new("ДЕТАЛИ").size(10.0).strong().color(MUTED));
                ui.add_space(8.0);
                if self.project.parts.is_empty() {
                    card(ui, |ui| {
                        ui.label(RichText::new("Пока нет деталей").strong().color(TEXT));
                        ui.add_space(4.0);
                        ui.label(
                            RichText::new("Импортируйте DXF, чтобы добавить первый контур.")
                                .size(12.0)
                                .color(MUTED),
                        );
                        ui.add_space(10.0);
                        if ui.button("Импортировать DXF").clicked() {
                            self.choose_dxf();
                        }
                    });
                } else {
                    for part in &self.project.parts {
                        card(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.painter().circle_filled(
                                    ui.cursor().left_top() + Vec2::new(4.0, 10.0),
                                    4.0,
                                    ACCENT,
                                );
                                ui.add_space(10.0);
                                ui.vertical(|ui| {
                                    ui.label(RichText::new(&part.name).strong().color(TEXT));
                                    ui.label(
                                        RichText::new(format!(
                                            "{:.1} × {:.1} мм",
                                            part.base_width, part.base_height
                                        ))
                                        .size(11.0)
                                        .color(MUTED),
                                    );
                                });
                            });
                        });
                        ui.add_space(8.0);
                    }
                }
                ui.add_space(18.0);
                ui.label(RichText::new("ЗАГОТОВКА").size(10.0).strong().color(MUTED));
                ui.add_space(8.0);
                card(ui, |ui| {
                    ui.label(
                        RichText::new(format!(
                            "{:.0} × {:.0} мм",
                            self.project.stock.stock_width, self.project.stock.stock_height
                        ))
                        .size(16.0)
                        .strong()
                        .color(TEXT),
                    );
                    ui.label(
                        RichText::new("Рабочее поле проекта")
                            .size(11.0)
                            .color(MUTED),
                    );
                });
            });
        });
    }
}

impl eframe::App for GrblCraftApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let background = ui.max_rect();
        ui.painter()
            .rect_filled(background, egui::CornerRadius::ZERO, BACKGROUND);
        ui.vertical(|ui| {
            self.top_bar(ui);
            match self.screen {
                Screen::Home => self.home(ui),
                Screen::Editor => self.editor(ui),
            }
            ui.separator();
            ui.horizontal(|ui| {
                ui.add_space(24.0);
                ui.label(
                    RichText::new("GRBL-Craft  ·  0.1.0")
                        .size(10.0)
                        .color(MUTED),
                );
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    ui.label(
                        RichText::new("Windows  ·  Linux  ·  macOS")
                            .size(10.0)
                            .color(MUTED),
                    );
                    ui.add_space(24.0);
                });
            });
            ui.add_space(8.0);
        });
    }
}

fn apply_theme(ctx: &egui::Context) {
    let mut visuals = egui::Visuals::dark();
    visuals.panel_fill = BACKGROUND;
    visuals.window_fill = PANEL;
    visuals.faint_bg_color = CARD;
    visuals.extreme_bg_color = BACKGROUND;
    visuals.widgets.noninteractive.bg_fill = PANEL;
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT);
    visuals.widgets.inactive.bg_fill = CARD;
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT);
    visuals.widgets.hovered.bg_fill = Color32::from_rgb(38, 54, 75);
    visuals.widgets.active.bg_fill = Color32::from_rgb(43, 74, 95);
    visuals.selection.bg_fill = ACCENT;
    visuals.selection.stroke = Stroke::new(1.0, BACKGROUND);
    ctx.set_visuals(visuals);

    let mut style = (*ctx.style_of(egui::Theme::Dark)).clone();
    style.spacing.item_spacing = Vec2::new(8.0, 8.0);
    style.spacing.button_padding = Vec2::new(12.0, 8.0);
    ctx.set_style_of(egui::Theme::Dark, style);
    ctx.set_theme(egui::Theme::Dark);
}

fn brand_mark(ui: &mut egui::Ui) {
    let (rect, _) = ui.allocate_exact_size(Vec2::splat(38.0), egui::Sense::hover());
    ui.painter().rect_filled(
        rect,
        egui::CornerRadius::same(10),
        Color32::from_rgb(14, 116, 144),
    );
    ui.painter().text(
        rect.center(),
        egui::Align2::CENTER_CENTER,
        "LF",
        egui::FontId::proportional(15.0),
        Color32::WHITE,
    );
}

fn nav_button(ui: &mut egui::Ui, title: &str, selected: bool) -> egui::Response {
    let text = RichText::new(title)
        .size(12.0)
        .color(if selected { ACCENT } else { MUTED });
    let button = egui::Button::new(text)
        .fill(if selected { CARD } else { Color32::TRANSPARENT })
        .stroke(if selected {
            Stroke::new(1.0, BORDER)
        } else {
            Stroke::NONE
        });
    ui.add(button)
}

fn eyebrow(ui: &mut egui::Ui, text: &str) {
    ui.horizontal(|ui| {
        ui.painter().line_segment(
            [
                ui.cursor().left_top() + Vec2::new(0.0, 7.0),
                ui.cursor().left_top() + Vec2::new(20.0, 7.0),
            ],
            Stroke::new(2.0, ACCENT),
        );
        ui.add_space(26.0);
        ui.label(RichText::new(text).size(10.0).strong().color(ACCENT));
    });
}

fn design_preview(ui: &mut egui::Ui) {
    egui::Frame::new()
        .fill(PANEL)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(egui::CornerRadius::same(16))
        .inner_margin(14.0)
        .show(ui, |ui| {
            ui.set_min_size(Vec2::new(340.0, 266.0));
            let (rect, _) = ui.allocate_exact_size(Vec2::new(340.0, 218.0), egui::Sense::hover());
            ui.painter().rect_filled(
                rect,
                egui::CornerRadius::same(10),
                Color32::from_rgb(12, 19, 33),
            );

            let sheet = egui::Rect::from_min_size(
                rect.min + Vec2::new(42.0, 22.0),
                Vec2::new(256.0, 174.0),
            );
            ui.painter().rect_filled(
                sheet,
                egui::CornerRadius::same(2),
                Color32::from_rgb(24, 38, 55),
            );
            for i in 1..10 {
                let x = sheet.left() + sheet.width() * i as f32 / 10.0;
                ui.painter().line_segment(
                    [egui::pos2(x, sheet.top()), egui::pos2(x, sheet.bottom())],
                    Stroke::new(0.5, Color32::from_rgb(39, 57, 76)),
                );
            }
            for i in 1..7 {
                let y = sheet.top() + sheet.height() * i as f32 / 7.0;
                ui.painter().line_segment(
                    [egui::pos2(sheet.left(), y), egui::pos2(sheet.right(), y)],
                    Stroke::new(0.5, Color32::from_rgb(39, 57, 76)),
                );
            }
            draw_preview_part(ui, sheet, Vec2::new(38.0, 34.0), ACCENT);
            draw_preview_part(
                ui,
                sheet,
                Vec2::new(145.0, 35.0),
                Color32::from_rgb(245, 158, 11),
            );
            draw_preview_part(
                ui,
                sheet,
                Vec2::new(88.0, 112.0),
                Color32::from_rgb(16, 185, 129),
            );
            ui.label(
                RichText::new("Точный раскрой. Полный контроль.")
                    .size(11.0)
                    .color(MUTED),
            );
        });
}

fn draw_preview_part(ui: &egui::Ui, sheet: egui::Rect, offset: Vec2, color: Color32) {
    let origin = sheet.min + offset;
    let points = [
        origin + Vec2::new(0.0, 0.0),
        origin + Vec2::new(56.0, 0.0),
        origin + Vec2::new(56.0, 36.0),
        origin + Vec2::new(38.0, 36.0),
        origin + Vec2::new(38.0, 51.0),
        origin + Vec2::new(18.0, 51.0),
        origin + Vec2::new(18.0, 36.0),
        origin + Vec2::new(0.0, 36.0),
    ];
    let shape = points
        .iter()
        .map(|point| egui::pos2(point.x, point.y))
        .collect::<Vec<_>>();
    ui.painter()
        .add(egui::Shape::closed_line(shape, Stroke::new(1.8, color)));
}

fn workflow_card(ui: &mut egui::Ui, number: &str, title: &str, detail: &str, accent: Color32) {
    egui::Frame::new()
        .fill(CARD)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(egui::CornerRadius::same(10))
        .inner_margin(16.0)
        .show(ui, |ui| {
            ui.set_min_size(Vec2::new(260.0, 103.0));
            ui.horizontal(|ui| {
                ui.label(RichText::new(number).size(11.0).strong().color(accent));
                ui.add_space(8.0);
                ui.label(RichText::new(title).size(13.0).strong().color(TEXT));
            });
            ui.add_space(8.0);
            ui.label(
                RichText::new(detail)
                    .size(11.0)
                    .line_height(Some(16.0))
                    .color(MUTED),
            );
        });
}

fn card(ui: &mut egui::Ui, add_contents: impl FnOnce(&mut egui::Ui)) {
    egui::Frame::new()
        .fill(CARD)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(egui::CornerRadius::same(10))
        .inner_margin(14.0)
        .show(ui, add_contents);
}

fn canvas(ui: &mut egui::Ui, project: &ProjectState) {
    let available = ui.available_size();
    let (rect, _) = ui.allocate_exact_size(
        Vec2::new(available.x.max(320.0), available.y.max(420.0)),
        egui::Sense::hover(),
    );
    ui.painter()
        .rect_filled(rect, egui::CornerRadius::same(12), CARD);
    let bounds = rect.shrink(28.0);
    let aspect = (project.stock.stock_width / project.stock.stock_height) as f32;
    let stock_size = if bounds.width() / bounds.height() > aspect {
        Vec2::new(bounds.height() * aspect, bounds.height())
    } else {
        Vec2::new(bounds.width(), bounds.width() / aspect)
    };
    let stock = egui::Rect::from_center_size(bounds.center(), stock_size);
    ui.painter().rect_filled(
        stock,
        egui::CornerRadius::same(2),
        Color32::from_rgb(17, 28, 43),
    );
    ui.painter().rect_stroke(
        stock,
        egui::CornerRadius::same(2),
        Stroke::new(1.2, BORDER),
        egui::StrokeKind::Inside,
    );

    if project.parts.is_empty() {
        ui.painter().text(
            stock.center(),
            egui::Align2::CENTER_CENTER,
            "Импортируйте DXF, чтобы увидеть раскрой",
            egui::FontId::proportional(13.0),
            MUTED,
        );
    } else {
        let scale_x = stock.width() / project.stock.stock_width as f32;
        let scale_y = stock.height() / project.stock.stock_height as f32;
        for part in &project.parts {
            let layer_color = project
                .layers
                .iter()
                .find(|layer| {
                    part.contours
                        .first()
                        .is_some_and(|contour| contour.layer_id == layer.id)
                })
                .map(|layer| layer.color_rgb())
                .unwrap_or([56, 189, 248]);
            let color = Color32::from_rgb(layer_color[0], layer_color[1], layer_color[2]);
            for contour in &part.contours {
                let points = contour
                    .points
                    .iter()
                    .map(|point| {
                        egui::pos2(
                            stock.left() + ((part.x + point.x) as f32 * scale_x),
                            stock.bottom() - ((part.y + point.y) as f32 * scale_y),
                        )
                    })
                    .collect::<Vec<_>>();
                if points.len() >= 2 {
                    if contour.closed {
                        ui.painter()
                            .add(egui::Shape::closed_line(points, Stroke::new(1.5, color)));
                    } else {
                        ui.painter()
                            .add(egui::Shape::line(points, Stroke::new(1.5, color)));
                    }
                }
            }
        }
    }
}
