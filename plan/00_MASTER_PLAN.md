# LaserFlow Rust — Мастер-план переработки проекта для ИИ-агентов

> **Цель:** перенести локальное приложение [LaserFlow Free](../free/index.html) с Vanilla JS/SVG/Web Serial на **Pure Rust**, сохранив ясную модульность исходного проекта, добавив модуль плотного 2D-раскроя (**Nesting**) на базе **`jagua-rs` + `sparrow`** и переработав интерфейс на **`egui` / `eframe`** в лучших практиках экосистемы **ArtCraft** (строгое отделение движка от immediate-mode UI, нативный кастомный 2D-холст, высокая производительность).
>
> **Референс стиля и архитектуры ArtCraft:** [`storytold/stencilcraft`](https://github.com/storytold/stencilcraft) (MIT OR Apache-2.0, `egui` + `craft-libs`) — использовать как образец организации Cargo Workspace, темы UI, 2D-вьюпорта и `xtask`/CI-сборки (с фиксацией стабильного коммита при заимствовании).

---

## 1. Технологический стек (Target Stack)

| Слой | Было (JS) | Станет (Rust) |
| :--- | :--- | :--- |
| Язык и сборка | Vanilla JS (IIFE) + `index.html` | **Rust (Edition 2021/2024)**, Cargo Workspace |
| GUI и 2D-холст | HTML/CSS + SVG (`#editor-svg`) | **`eframe` / `egui`** (`egui::Painter` для 2D-сцены, кастомная тема в стиле ArtCraft) |
| Геометрия и DXF | `geom2d.js`, `dxf_importer.js` | `glam` / `geo` / `i_overlay` + собственный парсер DXF (или крейт `dxf` + постобработка) |
| G-code генератор | `gcode_gen.js` | Чистый Rust-модуль `laserflow-core::gcode` |
| 2D Nesting | Заглушка в `pro_stub.js` | **`jagua-rs` + `sparrow`** в отдельном крейте `laserflow-nesting` |
| Драйвер станка | `grbl_driver.js` (Web Serial API) | **`laserflow-driver-api`** (`trait MachineDriver`) + **`laserflow-grbl`** (`serialport`, поток + каналы) |
| Хранение настроек | `localStorage` | JSON-файлы в системной папке конфигов (`directories` + `serde_json`) |
| Диалоги файлов | `<input type="file">`, File System Access | **`rfd`** (Rusty File Dialogs) |

---

## 2. Карта переноса модулей (Source → Target)

Сохраняем логическое деление исходного проекта, превращая каждую группу в отдельный крейт или модуль:

* `free/js/core/state.js` + `recovery.js` → **`laserflow-core/src/state.rs`**, **`recovery.rs`**
* `free/js/core/geom2d.js` → **`laserflow-core/src/geom2d.rs`**
* `free/js/core/dxf_importer.js` → **`laserflow-core/src/dxf.rs`**
* `free/js/core/gcode_gen.js` → **`laserflow-core/src/gcode.rs`**
* `free/js/ui/pro_stub.js` (Nesting) → **`laserflow-nesting/src/`** (новый модуль на базе `jagua-rs` + `sparrow`)
* Абстракция станка (новый слой) → **`laserflow-driver-api/src/`** (`trait MachineDriver`, `DriverCapabilities`, `DriverEvent`)
* `free/js/drivers/grbl_driver.js` → **`laserflow-grbl/src/`** (`driver.rs`, `protocol.rs`, `mock.rs` — первая реализация `MachineDriver`)
* `free/js/canvas/*` + `free/js/ui/*` + `free/css/style.css` → **`laserflow-ui/src/`** (`theme.rs`, `viewport.rs`, `panels/`, `modals/`)
* Точка входа, связывание потоков и цикл приложения → **`laserflow-app/src/main.rs`**

---

## 3. Порядок выполнения (Фазы для ИИ-агентов)

1. **Фаза 1 — Каркас и состояние** ([01_ARCHITECTURE_AND_STATE.md](./01_ARCHITECTURE_AND_STATE.md))
   Создать Cargo Workspace, определить чистые структуры данных (`Project`, `Layer`, `Part`, `Contour`, `MachineState`, `UndoStack`), реализовать сериализацию и систему восстановления (`BlackBox`).
2. **Фаза 2 — Ядро геометрии, DXF и G-code** ([02_CORE_DXF_GEOM_GCODE.md](./02_CORE_DXF_GEOM_GCODE.md))
   Перенести `geom2d`, `dxf_importer` и `gcode_gen`. Написать **эталонные тесты** сравнения вывода Rust с эталонными `.nc` файлами, сгенерированными текущей JS-версией.
3. **Фаза 3 — Модуль Nesting (`jagua-rs` + `sparrow`)** ([03_NESTING_JAGUA_SPARROW.md](./03_NESTING_JAGUA_SPARROW.md))
   Интегрировать `jagua-rs` и `sparrow`, добавить учёт отступов листа (`marginX/Y`), зазора реза (`kerf`), допустимых углов поворота и запуск в фоновом потоке с отменой.
4. **Фаза 4 — API драйверов и GRBL / MKS-DLC32** ([04_GRBL_SERIAL_DRIVER.md](./04_GRBL_SERIAL_DRIVER.md))
   Определить общий трейт `MachineDriver` и `DriverCapabilities` в `laserflow-driver-api`, затем реализовать первый драйвер `laserflow-grbl` (`serialport` 115200 бод, статус-отчёты, `ack`-очередь, real-time команды `0x3F`/`0x21`/`0x7E`/`0x18`, `$H`, `$X`, `$$` и mock-эмулятор).
5. **Фаза 5 — Интерфейс на `egui` в стиле ArtCraft** ([05_ARTCRAFT_EGUI_UI.md](./05_ARTCRAFT_EGUI_UI.md))
   Собрать тёмную тему в духе ArtCraft, кастомный 2D-вьюпорт на `egui::Painter` (Y вверх, зум к курсору, панорамирование, рамка выделения), панели управления, палитру слоёв, Jog-пульт, консоль и модальные окна.

---

## 4. Строгие правила для ИИ-агентов

1. **Никакой бизнес-логики в UI:** `laserflow-ui` только рисует состояние и отправляет команды (`AppCommand`) в ядро/драйвер. Геометрия, парсинг DXF, генерация G-code и сериализация не должны зависеть от `egui`.
2. **Неблокирующий UI:** парсинг тяжёлых DXF, расчёт Nesting и стриминг G-code в станок выполняются строго в фоновых потоках (`std::thread` / `rayon`) с передачей прогресса через каналы.
3. **Тесты после каждого шага:** каждый агент обязан прогонять `cargo test --workspace` и `cargo clippy --workspace` перед завершением своей задачи.
4. **Математическая эквивалентность:** допуски (`WELD_TOL = 0.15`, `DUP_TOL = 0.05`, `MIN_AREA_MM2 = 0.05`, `RAMP_LEN_MM = 2.0`) должны быть сохранены или вынесены в явную конфигурацию.
5. **Кроссплатформенность (Windows / Linux / macOS):**
   * Не завязываться на пути и API конкретной ОС (`C:\...`, Win32, `COM*`). Использовать `directories`, `rfd` и `serialport::available_ports()`.
   * Встраивать шрифты с кириллицей (`include_bytes!`) и использовать `egui::Modifiers::COMMAND` для горячих клавиш.
   * Сборку и прогон тестов желательно дублировать в CI (GitHub Actions matrix: `windows-latest`, `ubuntu-latest`, `macos-latest`).
