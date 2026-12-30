use laserflow_core::ProjectState;

fn main() {
    let state = ProjectState::new();
    tracing::info!(
        "GRBL-Craft initialized (stock: {}x{} mm, layers: {})",
        state.stock.stock_width,
        state.stock.stock_height,
        state.layers.len()
    );
}
