# Фаза 1: Архитектура Cargo Workspace и модель состояния

> **Исходники для сверки:** `free/js/core/state.js`, `free/js/core/recovery.js`

---

## 1. Структура Cargo Workspace

```text
laserflow-rs/
├── Cargo.toml                  # [workspace] members = ["crates/*"]
├── crates/
│   ├── laserflow-core/         # Модель данных, DXF, 2D-геометрия, G-code, Recovery
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── state.rs        # ProjectState, Layer, Part, Contour, UndoStack
│   │       ├── geom2d.rs       # 2D-операции, BBox, point-in-polygon
│   │       ├── dxf.rs          # Парсер DXF и очистка контуров
│   │       ├── gcode.rs        # Планировщик и генератор G-code
│   │       └── recovery.rs     # BlackBox автосохранение и восстановление
│   ├── laserflow-nesting/      # Движок 2D-раскроя на jagua-rs + sparrow
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── adapter.rs      # Конвертация Part <-> jagua_rs::geometry
│   │       └── solver.rs       # Фоновый запуск sparrow с прогрессом и отменой
│   ├── laserflow-driver-api/   # Плагинный контракт для станков: trait MachineDriver, Capabilities
│   │   ├── Cargo.toml
│   │   └── src/
│   │       └── lib.rs          # MachineDriver, DriverCapabilities, DriverEvent, ConnectionTarget
│   ├── laserflow-grbl/         # Первая реализация MachineDriver: MKS-DLC32 / GRBL / FluidNC
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── protocol.rs     # Парсинг <Idle|MPos:...|WPos:...>, $$, $I, ok/error
│   │       ├── driver.rs       # Поток чтения/записи serialport + очередь команд
│   │       └── mock.rs         # Виртуальный контроллер для интеграционных тестов
│   ├── laserflow-ui/           # Интерфейс на egui в стиле ArtCraft (без бизнес-логики)
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── theme.rs        # Палитра, скругления, отступы, типографика ArtCraft
│   │       ├── i18n.rs         # Локализация (RU / EN и др., встроенные .ftl / .json)
│   │       ├── viewport.rs     # Кастомный 2D-холст (egui::Painter)
│   │       ├── commands.rs     # Enum AppCommand (события от UI к ядру)
│   │       ├── panels/         # top_bar.rs, left_jog.rs, right_layers.rs, bottom_console.rs
│   │       └── modals/         # grbl_settings.rs, nesting_dialog.rs
│   └── laserflow-app/          # Бинарник: инициализация eframe, связка каналов и потоков
│       ├── Cargo.toml
│       └── src/
│           └── main.rs
```

---

## 2. Ключевые структуры данных (`laserflow-core/src/state.rs`)

Все доменные структуры должны реализовывать `Clone, Debug, Serialize, Deserialize` (для совместимости с `.json` проектами из JS-версии, где это уместно):

* **`Vec2`**: `{ pub x: f64, pub y: f64 }` (координаты в миллиметрах, мир Y-вверх, `(0, 0)` — левый нижний угол заготовки).
* **`LaserMode`**: `enum LaserMode { M3, M4 }` (по умолчанию `M3` для MKS-DLC32).
* **`LayerMode`**: `enum LayerMode { Cut, Engrave }`.
* **`Layer`**:
  * `id: String` (`"layer_1"`, `"layer_2"`, ...)
  * `name: String`
  * `color: [u8; 3]` (дефолтная палитра из `LAYER_COLORS` в `state.js`)
  * `mode: LayerMode`
  * `enabled: bool`
  * `speed: f64` (мм/мин)
  * `power: f64` (0–100%)
  * `passes: u32` (1..50)
  * `pass_delay_sec: f64`
  * `air_assist: bool`
  * `engrave_corner_power_pct: f64` (0–100%, по умолчанию 10.0% — для компенсации углов в режиме `M3`)
* **`Contour`**:
  * `id: String`
  * `layer_id: String`
  * `closed: bool`
  * `points: Vec<Vec2>` (в локальных координатах детали)
* **`Part`**:
  * `id: String`, `name: String`, `source_file: String`
  * `enabled: bool`
  * `x: f64`, `y: f64` (позиция на заготовке, мм)
  * `rotation_deg: f64`
  * `contours: Vec<Contour>`
* **`StockConfig`**:
  * `stock_width: f64` (20..3000, по умолчанию 380.0)
  * `stock_height: f64` (20..3000, по умолчанию 380.0)
  * `margin_x: f64`, `margin_y: f64` (0..200, по умолчанию 3.0)
* **`MachinePrefs`**:
  * `machine_width: f64`, `machine_height: f64`
  * `laser_mode: LaserMode`
  * `language: Option<String>` (BCP-47 код, например `"ru"`, `"en"`, `"de"`, `"zh-CN"`; `None` = автоопределение системного языка при первом запуске)
* **`UndoStack`**:
  * Хранит снимки `(Vec<Part>, Vec<Layer>)` с ограничением `MAX_UNDO_STEPS = 40`.

---

## 3. Персистентность и Crash Recovery (`recovery.rs`)

Заменяет `localStorage` из браузерной версии:
1. **Конфиг-директория:** использовать крейт `directories::ProjectDirs::from("com", "LaserFlow", "LaserFlow")` → файлы `stock.json`, `machine.json`, `layers.json`, `blackbox.json`, а также папку `logs/` для ротируемых логов приложения (`tracing` + `tracing-appender`).
2. **BlackBox (`recovery.rs`):**
   * Автосохранение с debounce (~250 мс) при изменениях и во время резки.
   * Хранит `job_in_progress: bool`, `last_x`, `last_y`, `origin_mpos_x: Option<f64>`, `origin_mpos_y: Option<f64>`, `stock`, `layers`, `parts`.
   * При старте приложения, если `job_in_progress == true`, UI показывает баннер восстановления («Обнаружена прерванная работа — Восстановить / Скрыть»).

---

## 4. Критерии готовности Фазы 1

* `cargo check --workspace` собирается без предупреждений.
* Написаны юнит-тесты на `UndoStack` (лимит 40 шагов), загрузку/сохранение JSON проекта (включая обратную совместимость полей с `raskroy_01.json` из JS-версии) и `BlackBox`.
