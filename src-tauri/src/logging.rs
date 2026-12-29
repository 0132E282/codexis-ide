use tracing::Level;
use tracing_subscriber::filter::Targets;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

pub fn init() {
    let installed = tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_max_level(Level::WARN)
        .finish()
        .with(Targets::new().with_target(env!("CARGO_CRATE_NAME"), Level::WARN))
        .try_init();

    if installed.is_err() {
        tracing::warn!("a log subscriber is already installed");
    }
}
