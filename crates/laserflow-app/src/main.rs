fn main() {
    if let Err(error) = laserflow_ui::run() {
        eprintln!("Не удалось запустить GRBL-Craft: {error}");
        std::process::exit(1);
    }
}
