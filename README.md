# GRBL-Craft

Open-source кроссплатформенное приложение для подготовки раскроя `.dxf`, плотного 2D-нестинга и управления лазерными станками (MKS-DLC32, GRBL, FluidNC, grblHAL) на **Pure Rust**.

## Структура репозитория

* `free/` — исходная референсная веб-версия (Vanilla JS / SVG / Web Serial API).
* `plan/` — подробный пофазный план переноса на Rust для ИИ-агентов:
  * [00_MASTER_PLAN.md](plan/00_MASTER_PLAN.md) — общий стек, карта переноса и правила.
  * [01_ARCHITECTURE_AND_STATE.md](plan/01_ARCHITECTURE_AND_STATE.md) — Cargo Workspace, состояние, `UndoStack`, `BlackBox`.
  * [02_CORE_DXF_GEOM_GCODE.md](plan/02_CORE_DXF_GEOM_GCODE.md) — 2D-геометрия, парсер DXF (`$INSUNITS`), генератор G-code с компенсацией углов `M3`.
  * [03_NESTING_JAGUA_SPARROW.md](plan/03_NESTING_JAGUA_SPARROW.md) — 2D Nesting на базе `jagua-rs` + `sparrow`.
  * [04_GRBL_SERIAL_DRIVER.md](plan/04_GRBL_SERIAL_DRIVER.md) — плагинный контракт `laserflow-driver-api` (`trait MachineDriver`) и первая реализация `laserflow-grbl`.
  * [05_ARTCRAFT_EGUI_UI.md](plan/05_ARTCRAFT_EGUI_UI.md) — кроссплатформенный UI на `eframe`/`egui` в стиле ArtCraft (`storytold/stencilcraft`), мультиязычность (i18n).
* `Инструкция пользователя_v.2.pdf` — руководство пользователя исходной версии.

## Сборка и релизы

Запустите нативное приложение командой `cargo run -p laserflow-app`. GitHub Actions проверяет сборку и тесты на Windows, Linux и macOS. Теги вида `v*` собирают релизные архивы для Windows и Linux x64, а также macOS x64 и Apple Silicon; опубликованные файлы доступны на странице **Releases**.
