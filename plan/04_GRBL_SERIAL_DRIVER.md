# Фаза 4: API драйверов (`laserflow-driver-api`) и драйвер GRBL (`laserflow-grbl`)

> **Исходники для сверки:** `free/js/drivers/grbl_driver.js`, `free/js/ui/jog_panel.js`, `free/js/ui/modal.js`

---

## 0. Контракт плагина-драйвера (`crates/laserflow-driver-api`)

Чтобы в будущем подключать другие станки (GRBL по Wi-Fi, Marlin, Ruida и др.) без переделки ядра и UI, вводится статический плагинный контракт на базе трейта:

1. **`DriverCapabilities`:**
   * `name: &'static str` (например, `"GRBL / MKS-DLC32 (USB)"`)
   * `supports_serial_ports: bool`, `supports_network: bool`
   * `supports_laser_mode_switch: bool` (`M3` / `M4`)
   * `supports_settings_table: bool` (например, окно `$$` для GRBL)
   * `supports_homing: bool`, `supports_aim_laser: bool`, `supports_pause_resume: bool`
2. **`ConnectionTarget`:** `Serial { port: String, baud: u32 }` | `Network { host: String, port: u16 }` | `Mock`.
3. **`JobInput`:**
   * Передаётся **`CutPlan`** из `laserflow-core` (либо готовые строки G-code), чтобы каждый драйвер сам формировал команды под свой протокол (GRBL — текстовый G-code, будущий Ruida — свой бинарный формат).
4. **`trait MachineDriver: Send`:**
   * `capabilities(&self) -> DriverCapabilities`
   * `connect(&mut self, target: ConnectionTarget) -> Result<(), DriverError>`
   * `disconnect(&mut self)`
   * `jog(&mut self, dx: f64, dy: f64, feed: f64) -> Result<(), DriverError>`
   * `set_zero(&mut self) -> Result<(), DriverError>`
   * `home(&mut self) -> Result<(), DriverError>`
   * `unlock(&mut self) -> Result<(), DriverError>`
   * `set_aim_laser(&mut self, enabled: bool, power_s: u32) -> Result<(), DriverError>`
   * `start_job(&mut self, job: JobInput) -> Result<(), DriverError>`
   * `pause(&mut self)`, `resume(&mut self)`, `estop(&mut self)`
   * `send_raw(&mut self, cmd: &str) -> Result<(), DriverError>`
   * `poll_events(&mut self) -> Vec<DriverEvent>` (или передача `mpsc::Sender<DriverEvent>` при создании)

`laserflow-grbl` реализует `MachineDriver` как первый (и основной) драйвер в реестре `DriverRegistry`.

---

## 1. Протокол и парсер (`protocol.rs`)

Реализовать чистые функции без привязки к ОС/порту:

1. **Определение контроллера (`detect_controller_name`):**
   * По строкам приветствия (`Grbl 1.1f`, `FluidNC`, `GrblHAL`) и тегу `[VER:...]` (`DLC32`, `ESP32`, `2022010801` → `"MKS-DLC32"`).
2. **Парсер статус-отчётов (`parse_status_report`):**
   * Разбор строк вида `<Idle|MPos:0.000,0.000,0.000|WCO:0.000,0.000,0.000>` или `<Run|WPos:10.5,20.0,0.0>`.
   * Корректный пересчёт `WPos = MPos - WCO` (и обратно, если пришло только `WPos`), сохранение `status` (`Idle`, `Run`, `Hold`, `Alarm`, `Home`, `Check`, `Door`).
3. **Парсер параметров `$$`:**
   * Разбор строк `$30=1000.000` в `BTreeMap<String, String>`. Сами описания параметров `$0`–`$132` (из `modal.js`) вынести в словарь локализации (`i18n` по коду `"$30"`), чтобы не зашивать русский текст внутрь драйвера.
4. **Классификация ответов:**
   * `ok` → подтверждение текущей команды из очереди `ack_queue`.
   * `error:N` / `ALARM:N` → ошибка/блокировка с отклонением текущей команды и уведомлением UI.

---

## 2. Потоковый драйвер (`driver.rs` — реализация `MachineDriver`)

Использовать крейт `serialport` (115200 бод, 8N1, таймаут чтения ~20 мс):

1. **Изолированный I/O поток:**
   * При подключении к COM-порту запускается фоновый поток обмена данными.
   * Общение с `laserflow-app` / UI через каналы:
     * Входящие команды (`GrblCommand`): `Connect(port_name)`, `Disconnect`, `SendLine(String)`, `StreamGcode(Vec<String>)`, `Pause` (`0x21`), `Resume` (`0x7E`), `SoftReset` (`0x21` + через 120 мс `0x18`), `Homing` (`$H`), `Unlock` (`$X`), `RequestSettings` (`$$`).
     * Исходящие события (`GrblEvent`): `Connected`, `Disconnected`, `StatusUpdate(MachineStatus)`, `ControllerInfo`, `SettingUpdate(code, val)`, `ConsoleLine(String)`, `StreamProgress { sent, total }`, `StreamFinished`, `Error(String)`.
2. **Опрос статуса:**
   * Каждые **200 мс** отправлять real-time байт `?` (`0x3F`) без добавления `\n`.
   * После открытия порта (через 500 мс) автоматически запрашивать `?`, `$I` и `$$`.
3. **Потоковая отправка G-code (`StreamGcode`):**
   * Удаление комментариев `;...` и пустых строк.
   * Отправка построчно с ожиданием `ok` (таймаут команды до 900 сек на длинных проходах, либо прерывание по `SoftReset` / `Disconnect`).
   * Поддержка `Pause` / `Resume` без сброса очереди.
4. **Кроссплатформенность портов (`serialport::available_ports()`):**
   * Никакого хардкода `"COM..."` — список портов формируется динамически с отображением USB VID/PID и описания устройства.
   * **Linux:** при `PermissionDenied` возвращать понятную ошибку с подсказкой добавить пользователя в группу `dialout` (`sudo usermod -aG dialout $USER`).
   * **macOS:** фильтровать или отдавать приоритет устройствам `/dev/cu.*` вместо `/dev/tty.*`, чтобы избежать зависания при открытии порта.

---

## 3. Сценарии пульта и безопасности (в `laserflow-core` / `laserflow-grbl`)

* **Привязка нуля (`G92 X0 Y0`):** фиксация `origin_mpos_x/y` в `BlackBox` + авто-ноль перед Рамкой и Стартом (если включён чекбокс).
* **Безопасный луч прицела (`AimLaser`):** включение `M3 S<aim_power>` (1..50) с таймером автоотключения (1–300 сек, отправка `M5` по истечении).
* **Поиск дома (`$H`):** проверка `$22` (если `0` — предупреждение в консоль), при активном `Alarm` автоматическая отправка `$X` перед `$H`.
* **Рамка (`Frame`):** объезд габаритного прямоугольника раскладки на малой мощности прицела.
* **Блокировка сна ОС (`keepawake`):** на время активного задания (`StreamGcode`) удерживать систему от засыпания и отключать блокировку при завершении, паузе или `SoftReset`.
* **Звуковые сигналы (`rodio`):** программный синтез короткого бипа (без внешних `.wav`) для обратного отсчёта `start_delay` («3 сек + звук») перед включением лазера и сигнала завершения резки.

---

## 4. Mock-контроллер (`mock.rs`) и тесты

* Реализовать `MockGrblTransport` (имитация ответов `Grbl 1.1f`, `ok`, `<Idle|...>`, `$30=1000`, ошибок `ALARM:1`).
* Проверить в автотестах:
  * Корректный разбор `MPos`/`WPos`/`WCO`.
  * Прерывание стриминга по `SoftReset` (`0x18`) с очисткой `ack_queue`.
  * Поведение при `error:` во время стриминга.
