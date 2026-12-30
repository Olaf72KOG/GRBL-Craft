//! GRBL / MKS-DLC32 / FluidNC / grblHAL machine driver plugin.

pub mod driver;
pub mod mock;
pub mod protocol;

pub use driver::GrblDriver;
pub use mock::{GrblTransport, MockGrblTransport};
pub use protocol::{classify_line, detect_controller_name, parse_status_report, GrblLine};
