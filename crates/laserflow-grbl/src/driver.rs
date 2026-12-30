use crate::mock::{GrblTransport, MockGrblTransport};
use crate::protocol::{classify_line, detect_controller_name, GrblLine};
use laserflow_core::generate_gcode;
use laserflow_driver_api::{
    ConnectionTarget, DriverCapabilities, DriverError, DriverEvent, JobInput, MachineDriver,
    MachineStatus, PortInfo,
};
use serialport::SerialPort;
use std::collections::{BTreeMap, VecDeque};
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

struct SerialPortTransport {
    port: Box<dyn SerialPort>,
}

impl GrblTransport for SerialPortTransport {
    fn read_available(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.port.read(buf)
    }

    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        self.port.write_all(data)?;
        self.port.flush()
    }
}

enum WorkerCmd {
    SendLine(String),
    StreamLines(Vec<String>),
    Pause,
    Resume,
    SoftReset,
    Shutdown,
}

pub struct GrblDriver {
    connected: Arc<AtomicBool>,
    streaming: Arc<AtomicBool>,
    settings: Arc<Mutex<BTreeMap<String, String>>>,
    cmd_tx: Option<mpsc::Sender<WorkerCmd>>,
    event_rx: Option<mpsc::Receiver<DriverEvent>>,
    worker_handle: Option<JoinHandle<()>>,
    mock_transport: Option<MockGrblTransport>,
}

impl Default for GrblDriver {
    fn default() -> Self {
        Self::new()
    }
}

impl GrblDriver {
    pub fn new() -> Self {
        Self {
            connected: Arc::new(AtomicBool::new(false)),
            streaming: Arc::new(AtomicBool::new(false)),
            settings: Arc::new(Mutex::new(BTreeMap::new())),
            cmd_tx: None,
            event_rx: None,
            worker_handle: None,
            mock_transport: None,
        }
    }

    /// Attach a pre-constructed `MockGrblTransport` for testing.
    pub fn connect_mock(&mut self, mock: MockGrblTransport) -> Result<(), DriverError> {
        self.disconnect();
        self.mock_transport = Some(mock.clone());
        self.start_worker(Box::new(mock));
        Ok(())
    }

    pub fn settings_snapshot(&self) -> BTreeMap<String, String> {
        self.settings.lock().unwrap().clone()
    }

    fn start_worker(&mut self, mut transport: Box<dyn GrblTransport>) {
        let (cmd_tx, cmd_rx) = mpsc::channel::<WorkerCmd>();
        let (event_tx, event_rx) = mpsc::channel::<DriverEvent>();

        let connected = Arc::clone(&self.connected);
        let streaming = Arc::clone(&self.streaming);
        let settings = Arc::clone(&self.settings);

        connected.store(true, Ordering::SeqCst);
        let _ = event_tx.send(DriverEvent::Connected);

        let handle = thread::spawn(move || {
            let mut rx_buf = String::new();
            let mut raw_buf = [0_u8; 512];
            let mut prev_status = MachineStatus::default();
            let mut controller_name = "GRBL".to_string();
            let mut controller_version = String::new();

            let mut stream_queue: VecDeque<String> = VecDeque::new();
            let mut waiting_ack = false;
            let mut stream_total = 0_usize;
            let mut stream_sent = 0_usize;
            let mut _awake_guard: Option<keepawake::KeepAwake> = None;

            let mut last_poll = Instant::now();
            let init_time = Instant::now();
            let mut init_queried = false;
            let mut seen_initial_greeting = false;

            loop {
                // 1. Handle incoming commands from UI/app.
                let mut should_exit = false;
                while let Ok(cmd) = cmd_rx.try_recv() {
                    match cmd {
                        WorkerCmd::Shutdown => {
                            should_exit = true;
                            break;
                        }
                        WorkerCmd::SendLine(line) => {
                            let clean = line.trim();
                            if !clean.is_empty() {
                                let payload = format!("{clean}\n");
                                if let Err(e) = transport.write_all(payload.as_bytes()) {
                                    let _ = event_tx.send(DriverEvent::Error(e.to_string()));
                                }
                            }
                        }
                        WorkerCmd::StreamLines(lines) => {
                            stream_queue.clear();
                            for raw in lines {
                                let stripped = raw.split(';').next().unwrap_or("").trim();
                                if !stripped.is_empty() {
                                    stream_queue.push_back(stripped.to_string());
                                }
                            }
                            stream_total = stream_queue.len();
                            stream_sent = 0;
                            waiting_ack = false;
                            if stream_total > 0 {
                                streaming.store(true, Ordering::SeqCst);
                                _awake_guard = keepawake::Builder::default()
                                    .display(true)
                                    .idle(true)
                                    .reason("Laser cutting in progress")
                                    .app_name("GRBL-Craft")
                                    .create()
                                    .ok();
                            } else {
                                let _ = event_tx.send(DriverEvent::StreamFinished);
                            }
                        }
                        WorkerCmd::Pause => {
                            let _ = transport.write_all(&[0x21]);
                            _awake_guard = None;
                        }
                        WorkerCmd::Resume => {
                            let _ = transport.write_all(&[0x7E]);
                            if streaming.load(Ordering::SeqCst) {
                                _awake_guard = keepawake::Builder::default()
                                    .display(true)
                                    .idle(true)
                                    .reason("Laser cutting resumed")
                                    .app_name("GRBL-Craft")
                                    .create()
                                    .ok();
                            }
                        }
                        WorkerCmd::SoftReset => {
                            stream_queue.clear();
                            waiting_ack = false;
                            streaming.store(false, Ordering::SeqCst);
                            _awake_guard = None;
                            let _ = transport.write_all(&[0x21]);
                            thread::sleep(Duration::from_millis(120));
                            let _ = transport.write_all(&[0x18]);
                            let _ = event_tx.send(DriverEvent::ConsoleLine(
                                "[E-STOP] Soft reset (0x18) sent".to_string(),
                            ));
                        }
                    }
                }
                if should_exit {
                    break;
                }

                // 2. Initial $I / $$ query 500ms after connect.
                if !init_queried && init_time.elapsed() >= Duration::from_millis(500) {
                    init_queried = true;
                    let _ = transport.write_all(&[0x3F]);
                    let _ = transport.write_all(b"$I\n");
                    let _ = transport.write_all(b"$$\n");
                }

                // 3. Poll real-time status (?) every 200ms.
                if last_poll.elapsed() >= Duration::from_millis(200) {
                    last_poll = Instant::now();
                    let _ = transport.write_all(&[0x3F]);
                }

                // 4. Send next G-code line if streaming and not waiting for ok.
                if streaming.load(Ordering::SeqCst) && !waiting_ack {
                    if let Some(next_line) = stream_queue.pop_front() {
                        let payload = format!("{next_line}\n");
                        if let Err(e) = transport.write_all(payload.as_bytes()) {
                            streaming.store(false, Ordering::SeqCst);
                            _awake_guard = None;
                            let _ = event_tx.send(DriverEvent::Error(e.to_string()));
                        } else {
                            waiting_ack = true;
                        }
                    } else {
                        streaming.store(false, Ordering::SeqCst);
                        _awake_guard = None;
                        let _ = event_tx.send(DriverEvent::StreamFinished);
                    }
                }

                // 5. Read available bytes from controller.
                match transport.read_available(&mut raw_buf) {
                    Ok(n) if n > 0 => {
                        let chunk = String::from_utf8_lossy(&raw_buf[..n]);
                        rx_buf.push_str(&chunk);
                        while let Some(pos) = rx_buf.find('\n') {
                            let line = rx_buf[..pos].trim_end_matches('\r').to_string();
                            rx_buf.drain(..=pos);
                            if let Some(parsed) = classify_line(&line, &prev_status) {
                                match parsed {
                                    GrblLine::Status(st) => {
                                        prev_status = st.clone();
                                        let _ = event_tx.send(DriverEvent::StatusUpdate(st));
                                    }
                                    GrblLine::VersionTag(tag) => {
                                        controller_name = detect_controller_name(&tag);
                                        controller_version = tag.clone();
                                        let _ = event_tx.send(DriverEvent::ControllerInfo {
                                            name: controller_name.clone(),
                                            version: controller_version.clone(),
                                        });
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(tag));
                                    }
                                    GrblLine::Greeting(g) => {
                                        if seen_initial_greeting {
                                            // Subsequent greeting means unexpected controller reboot.
                                            stream_queue.clear();
                                            waiting_ack = false;
                                            streaming.store(false, Ordering::SeqCst);
                                            _awake_guard = None;
                                        } else {
                                            seen_initial_greeting = true;
                                        }
                                        if controller_name == "GRBL" {
                                            controller_name = detect_controller_name(&g);
                                        }
                                        if controller_version.is_empty() {
                                            controller_version = g.clone();
                                        }
                                        let _ = event_tx.send(DriverEvent::ControllerInfo {
                                            name: controller_name.clone(),
                                            version: controller_version.clone(),
                                        });
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(g));
                                    }
                                    GrblLine::Setting { code, value } => {
                                        settings.lock().unwrap().insert(code.clone(), value.clone());
                                        let _ = event_tx.send(DriverEvent::SettingUpdate {
                                            code,
                                            value,
                                        });
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(line));
                                    }
                                    GrblLine::Ok => {
                                        if streaming.load(Ordering::SeqCst) && waiting_ack {
                                            waiting_ack = false;
                                            stream_sent += 1;
                                            let _ = event_tx.send(DriverEvent::StreamProgress {
                                                sent: stream_sent,
                                                total: stream_total,
                                            });
                                            if stream_queue.is_empty() {
                                                streaming.store(false, Ordering::SeqCst);
                                                _awake_guard = None;
                                                let _ = event_tx.send(DriverEvent::StreamFinished);
                                            }
                                        }
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(line));
                                    }
                                    GrblLine::Error(err) | GrblLine::Alarm(err) => {
                                        if streaming.load(Ordering::SeqCst) {
                                            stream_queue.clear();
                                            waiting_ack = false;
                                            streaming.store(false, Ordering::SeqCst);
                                            _awake_guard = None;
                                            let _ = event_tx.send(DriverEvent::Error(err.clone()));
                                        }
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(err));
                                    }
                                    GrblLine::Other(txt) => {
                                        let _ = event_tx.send(DriverEvent::ConsoleLine(txt));
                                    }
                                }
                            }
                        }
                    }
                    Ok(_) => {}
                    Err(e)
                        if e.kind() == io::ErrorKind::TimedOut
                            || e.kind() == io::ErrorKind::WouldBlock => {}
                    Err(e) => {
                        let _ = event_tx.send(DriverEvent::Error(format!("Serial read error: {e}")));
                        break;
                    }
                }

                thread::sleep(Duration::from_millis(5));
            }

            streaming.store(false, Ordering::SeqCst);
            connected.store(false, Ordering::SeqCst);
            let _ = event_tx.send(DriverEvent::Disconnected);
        });

        self.cmd_tx = Some(cmd_tx);
        self.event_rx = Some(event_rx);
        self.worker_handle = Some(handle);
    }

    fn send_cmd(&self, cmd: WorkerCmd) -> Result<(), DriverError> {
        let tx = self.cmd_tx.as_ref().ok_or(DriverError::NotConnected)?;
        tx.send(cmd)
            .map_err(|_| DriverError::NotConnected)
    }
}

impl Drop for GrblDriver {
    fn drop(&mut self) {
        self.disconnect();
    }
}

impl MachineDriver for GrblDriver {
    fn capabilities(&self) -> DriverCapabilities {
        DriverCapabilities {
            id: "grbl_usb".to_string(),
            display_name: "GRBL / MKS-DLC32 (USB)".to_string(),
            supports_serial_ports: true,
            supports_network: false,
            supports_laser_mode_switch: true,
            supports_settings_table: true,
            supports_homing: true,
            supports_aim_laser: true,
            supports_pause_resume: true,
        }
    }

    fn is_connected(&self) -> bool {
        self.connected.load(Ordering::SeqCst)
    }

    fn is_streaming(&self) -> bool {
        self.streaming.load(Ordering::SeqCst)
    }

    fn list_ports(&self) -> Vec<PortInfo> {
        let Ok(ports) = serialport::available_ports() else {
            return Vec::new();
        };

        let mut list: Vec<PortInfo> = ports
            .into_iter()
            // On macOS, prefer /dev/cu.* over /dev/tty.* to avoid DCD blocking on open.
            .filter(|p| !p.port_name.starts_with("/dev/tty."))
            .map(|p| {
                let description = match p.port_type {
                    serialport::SerialPortType::UsbPort(info) => {
                        let prod = info.product.unwrap_or_else(|| "USB Serial".to_string());
                        format!("{prod} ({:04x}:{:04x})", info.vid, info.pid)
                    }
                    _ => "Serial Port".to_string(),
                };
                PortInfo {
                    port_name: p.port_name,
                    description,
                }
            })
            .collect();

        list.sort_by(|a, b| a.port_name.cmp(&b.port_name));
        list
    }

    fn connect(&mut self, target: ConnectionTarget) -> Result<(), DriverError> {
        self.disconnect();
        match target {
            ConnectionTarget::Mock => {
                self.connect_mock(MockGrblTransport::new())?;
                Ok(())
            }
            ConnectionTarget::Serial { port, baud } => {
                let opened = serialport::new(&port, baud)
                    .timeout(Duration::from_millis(20))
                    .open()
                    .map_err(|e| {
                        if e.kind() == serialport::ErrorKind::Io(io::ErrorKind::PermissionDenied) {
                            DriverError::PermissionDenied {
                                port: port.clone(),
                                hint: "On Linux, add your user to the 'dialout' group: sudo usermod -aG dialout $USER".to_string(),
                            }
                        } else {
                            DriverError::Connection(e.to_string())
                        }
                    })?;
                self.start_worker(Box::new(SerialPortTransport { port: opened }));
                Ok(())
            }
            ConnectionTarget::Network { .. } => Err(DriverError::Connection(
                "Network transport is not supported by USB GRBL driver".to_string(),
            )),
        }
    }

    fn disconnect(&mut self) {
        if let Some(tx) = self.cmd_tx.take() {
            let _ = tx.send(WorkerCmd::Shutdown);
        }
        if let Some(handle) = self.worker_handle.take() {
            let _ = handle.join();
        }
        self.connected.store(false, Ordering::SeqCst);
        self.streaming.store(false, Ordering::SeqCst);
    }

    fn jog(&mut self, dx: f64, dy: f64, feed: f64) -> Result<(), DriverError> {
        if self.is_streaming() {
            return Err(DriverError::BusyStreaming);
        }
        let f = feed.clamp(50.0, 10000.0).round() as u32;
        self.send_cmd(WorkerCmd::SendLine(format!("$J=G91 G21 X{dx:.3} Y{dy:.3} F{f}")))
    }

    fn set_zero(&mut self) -> Result<(), DriverError> {
        if self.is_streaming() {
            return Err(DriverError::BusyStreaming);
        }
        self.send_cmd(WorkerCmd::SendLine("G92 X0 Y0".to_string()))
    }

    fn home(&mut self) -> Result<(), DriverError> {
        if self.is_streaming() {
            return Err(DriverError::BusyStreaming);
        }
        self.send_cmd(WorkerCmd::SendLine("$H".to_string()))
    }

    fn unlock(&mut self) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::SendLine("$X".to_string()))
    }

    fn set_aim_laser(&mut self, enabled: bool, power_s: u32) -> Result<(), DriverError> {
        if self.is_streaming() {
            return Err(DriverError::BusyStreaming);
        }
        let cmd = if enabled {
            let s = power_s.clamp(1, 50);
            format!("M3 S{s}")
        } else {
            "M5".to_string()
        };
        self.send_cmd(WorkerCmd::SendLine(cmd))
    }

    fn start_job(&mut self, job: JobInput) -> Result<(), DriverError> {
        if !self.is_connected() {
            return Err(DriverError::NotConnected);
        }
        if self.is_streaming() {
            return Err(DriverError::BusyStreaming);
        }
        let lines = match job {
            JobInput::GcodeLines(lines) => lines,
            JobInput::Project {
                state,
                max_spindle_s,
            } => generate_gcode(&state, max_spindle_s)
                .lines()
                .map(ToString::to_string)
                .collect(),
        };
        self.send_cmd(WorkerCmd::StreamLines(lines))
    }

    fn pause(&mut self) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::Pause)
    }

    fn resume(&mut self) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::Resume)
    }

    fn estop(&mut self) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::SoftReset)
    }

    fn request_settings(&mut self) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::SendLine("$$".to_string()))
    }

    fn send_raw(&mut self, cmd: &str) -> Result<(), DriverError> {
        self.send_cmd(WorkerCmd::SendLine(cmd.to_string()))
    }

    fn poll_events(&mut self) -> Vec<DriverEvent> {
        let Some(rx) = &self.event_rx else {
            return Vec::new();
        };
        let mut events = Vec::new();
        while let Ok(ev) = rx.try_recv() {
            events.push(ev);
        }
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mock_driver_streams_gcode_and_handles_estop() {
        let mock = MockGrblTransport::new();
        let mut driver = GrblDriver::new();
        driver.connect_mock(mock.clone()).expect("mock connect");

        driver
            .start_job(JobInput::GcodeLines(vec![
                "G21".to_string(),
                "G90".to_string(),
                "; comment ignored".to_string(),
                "G0 X10 Y10".to_string(),
            ]))
            .expect("start job");

        let mut finished = false;
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline {
            for ev in driver.poll_events() {
                if matches!(ev, DriverEvent::StreamFinished) {
                    finished = true;
                }
            }
            if finished {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        assert!(finished);

        let sent = mock.sent_commands();
        assert!(sent.contains(&"G21".to_string()));
        assert!(sent.contains(&"G90".to_string()));
        assert!(sent.contains(&"G0 X10 Y10".to_string()));

        driver.estop().expect("estop");
        thread::sleep(Duration::from_millis(180));
        assert!(mock.reset_count() >= 1);
    }
}
