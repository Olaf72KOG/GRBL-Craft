use laserflow_driver_api::MachineStatus;

#[derive(Clone, Debug, PartialEq)]
pub enum GrblLine {
    Status(MachineStatus),
    VersionTag(String),
    Greeting(String),
    Setting { code: String, value: String },
    Ok,
    Error(String),
    Alarm(String),
    Other(String),
}

pub fn detect_controller_name(raw_text: &str) -> String {
    let src = raw_text.trim();
    if src.is_empty() {
        return "GRBL".to_string();
    }
    let upper = src.to_uppercase();
    if upper.contains("DLC32") || upper.contains("ESP32") || upper.contains("2022010801") {
        return "MKS-DLC32".to_string();
    }
    if upper.contains("FLUIDNC") {
        return "FluidNC".to_string();
    }
    if upper.contains("GRBLHAL") {
        return "grblHAL".to_string();
    }
    if let Some(rest) = src.strip_prefix("[VER:") {
        let ver = rest.split(':').next().unwrap_or("").trim();
        if !ver.is_empty() {
            return format!("GRBL {ver}");
        }
    }
    if let Some(idx) = upper.find("GRBL ") {
        let ver = src[idx + 5..].split_whitespace().next().unwrap_or("");
        if !ver.is_empty() {
            return format!("GRBL {ver}");
        }
    }
    "GRBL".to_string()
}

pub fn parse_status_report(line: &str, prev: &MachineStatus) -> Option<MachineStatus> {
    if !(line.starts_with('<') && line.ends_with('>')) {
        return None;
    }
    let clean = &line[1..line.len() - 1];
    let mut parts = clean.split('|');
    let state = parts
        .next()
        .and_then(|s| s.split(':').next())
        .unwrap_or("Unknown")
        .to_string();

    let mut m_pos: Option<(f64, f64)> = None;
    let mut w_pos: Option<(f64, f64)> = None;
    let mut wco: Option<(f64, f64)> = None;

    for item in parts {
        if let Some(rest) = item.strip_prefix("MPos:") {
            m_pos = parse_xy(rest);
        } else if let Some(rest) = item.strip_prefix("WPos:") {
            w_pos = parse_xy(rest);
        } else if let Some(rest) = item.strip_prefix("WCO:") {
            wco = parse_xy(rest);
        }
    }

    let mut x = prev.x;
    let mut y = prev.y;
    let mut mx = prev.mpos_x;
    let mut my = prev.mpos_y;

    if let Some((px, py)) = m_pos {
        mx = px;
        my = py;
    }
    if let Some((wx, wy)) = w_pos {
        x = wx;
        y = wy;
        if m_pos.is_none() {
            if let Some((ox, oy)) = wco {
                mx = wx + ox;
                my = wy + oy;
            } else {
                mx = wx;
                my = wy;
            }
        }
    } else if let Some((px, py)) = m_pos {
        if let Some((ox, oy)) = wco {
            x = px - ox;
            y = py - oy;
        } else {
            x = px;
            y = py;
        }
    }

    Some(MachineStatus {
        state,
        x: (x * 1000.0).round() / 1000.0,
        y: (y * 1000.0).round() / 1000.0,
        mpos_x: (mx * 1000.0).round() / 1000.0,
        mpos_y: (my * 1000.0).round() / 1000.0,
    })
}

fn parse_xy(csv: &str) -> Option<(f64, f64)> {
    let mut it = csv.split(',');
    let x = it.next()?.trim().parse::<f64>().ok()?;
    let y = it.next()?.trim().parse::<f64>().ok()?;
    if x.is_finite() && y.is_finite() {
        Some((x, y))
    } else {
        None
    }
}

pub fn classify_line(raw: &str, prev_status: &MachineStatus) -> Option<GrblLine> {
    let line = raw.trim();
    if line.is_empty() {
        return None;
    }
    if let Some(status) = parse_status_report(line, prev_status) {
        return Some(GrblLine::Status(status));
    }
    if line.starts_with("[VER:") {
        return Some(GrblLine::VersionTag(line.to_string()));
    }
    if line.starts_with("Grbl ") || line.starts_with("GrblHAL") || line.starts_with("FluidNC") {
        return Some(GrblLine::Greeting(line.to_string()));
    }
    if line.starts_with('$') {
        if let Some(eq) = line.find('=') {
            if eq > 1 {
                return Some(GrblLine::Setting {
                    code: line[..eq].trim().to_string(),
                    value: line[eq + 1..].trim().to_string(),
                });
            }
        }
    }
    if line == "ok" {
        return Some(GrblLine::Ok);
    }
    if line.starts_with("error:") {
        return Some(GrblLine::Error(line.to_string()));
    }
    if line.starts_with("ALARM:") {
        return Some(GrblLine::Alarm(line.to_string()));
    }
    Some(GrblLine::Other(line.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mpos_with_wco_and_detects_mks_dlc32() {
        let prev = MachineStatus::default();
        let st = parse_status_report(
            "<Idle|MPos:120.500,80.250,0.000|WCO:100.000,50.000,0.000>",
            &prev,
        )
        .expect("valid status");
        assert_eq!(st.state, "Idle");
        assert_eq!(st.mpos_x, 120.5);
        assert_eq!(st.mpos_y, 80.25);
        assert_eq!(st.x, 20.5);
        assert_eq!(st.y, 30.25);

        assert_eq!(
            detect_controller_name("[VER:1.1f.2022010801:MKS-DLC32]"),
            "MKS-DLC32"
        );
        assert_eq!(detect_controller_name("Grbl 1.1f ['$' for help]"), "GRBL 1.1f");
    }

    #[test]
    fn classifies_settings_ok_and_alarm() {
        let prev = MachineStatus::default();
        assert_eq!(
            classify_line("$30=1000.000", &prev),
            Some(GrblLine::Setting {
                code: "$30".to_string(),
                value: "1000.000".to_string()
            })
        );
        assert_eq!(classify_line("ok", &prev), Some(GrblLine::Ok));
        assert_eq!(
            classify_line("ALARM:1", &prev),
            Some(GrblLine::Alarm("ALARM:1".to_string()))
        );
    }
}
