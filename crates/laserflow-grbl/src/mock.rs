use std::collections::VecDeque;
use std::io;
use std::sync::{Arc, Mutex};

pub trait GrblTransport: Send {
    fn read_available(&mut self, buf: &mut [u8]) -> io::Result<usize>;
    fn write_all(&mut self, data: &[u8]) -> io::Result<()>;
}

/// In-memory virtual GRBL controller for automated driver tests.
#[derive(Clone, Default)]
pub struct MockGrblTransport {
    state: Arc<Mutex<MockState>>,
}

struct MockState {
    rx_queue: VecDeque<u8>,
    tx_line_buf: String,
    pub sent_commands: Vec<String>,
    pub reset_count: usize,
    pub paused: bool,
    pub alarm: bool,
}

impl Default for MockState {
    fn default() -> Self {
        let mut rx_queue = VecDeque::new();
        rx_queue.extend(b"Grbl 1.1f ['$' for help]\r\n");
        Self {
            rx_queue,
            tx_line_buf: String::new(),
            sent_commands: Vec::new(),
            reset_count: 0,
            paused: false,
            alarm: false,
        }
    }
}

impl MockGrblTransport {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_alarm(&self, alarm: bool) {
        self.state.lock().unwrap().alarm = alarm;
    }

    pub fn sent_commands(&self) -> Vec<String> {
        self.state.lock().unwrap().sent_commands.clone()
    }

    pub fn reset_count(&self) -> usize {
        self.state.lock().unwrap().reset_count
    }

    fn handle_line(st: &mut MockState, line: &str) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return;
        }
        st.sent_commands.push(trimmed.to_string());
        if trimmed == "$I" {
            st.rx_queue
                .extend(b"[VER:1.1f.2022010801:MKS-DLC32]\r\nok\r\n");
        } else if trimmed == "$$" {
            st.rx_queue.extend(b"$30=1000.000\r\n$32=1\r\nok\r\n");
        } else if trimmed == "$X" {
            st.alarm = false;
            st.rx_queue.extend(b"ok\r\n");
        } else if st.alarm {
            st.rx_queue.extend(b"ALARM:1\r\n");
        } else {
            st.rx_queue.extend(b"ok\r\n");
        }
    }
}

impl GrblTransport for MockGrblTransport {
    fn read_available(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let mut st = self.state.lock().unwrap();
        let mut count = 0;
        while count < buf.len() {
            if let Some(b) = st.rx_queue.pop_front() {
                buf[count] = b;
                count += 1;
            } else {
                break;
            }
        }
        if count == 0 {
            Err(io::Error::new(io::ErrorKind::TimedOut, "no data"))
        } else {
            Ok(count)
        }
    }

    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        let mut st = self.state.lock().unwrap();
        for &b in data {
            match b {
                0x3F => {
                    let status = if st.alarm {
                        "<Alarm|MPos:0.000,0.000,0.000>\r\n"
                    } else if st.paused {
                        "<Hold:0|MPos:10.000,20.000,0.000>\r\n"
                    } else {
                        "<Idle|MPos:10.000,20.000,0.000>\r\n"
                    };
                    st.rx_queue.extend(status.as_bytes());
                }
                0x21 => st.paused = true,
                0x7E => st.paused = false,
                0x18 => {
                    st.reset_count += 1;
                    st.paused = false;
                    st.rx_queue.extend(b"Grbl 1.1f ['$' for help]\r\n");
                }
                b'\n' => {
                    let line = std::mem::take(&mut st.tx_line_buf);
                    Self::handle_line(&mut st, &line);
                }
                b'\r' => {}
                other => {
                    st.tx_line_buf.push(other as char);
                }
            }
        }
        Ok(())
    }
}
