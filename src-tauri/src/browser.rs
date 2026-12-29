use serde::Deserialize;
use tauri::ipc::Invoke;
use tauri::webview::{NewWindowResponse, PermissionResponse, WebviewBuilder};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Runtime, Url, Webview,
    WebviewUrl,
};

pub const BROWSER_LABEL: &str = "browser-panel";

const MAIN_LABEL: &str = "main";

const PAGE_EVENT: &str = "browser-page";

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn validated(self) -> Result<Self, String> {
        let is_finite = [self.x, self.y, self.width, self.height]
            .iter()
            .all(|value| value.is_finite());

        (is_finite && self.width >= 1.0 && self.height >= 1.0)
            .then_some(self)
            .ok_or_else(|| "browser.failed".to_string())
    }

    fn position(self) -> LogicalPosition<f64> {
        LogicalPosition::new(self.x, self.y)
    }

    fn size(self) -> LogicalSize<f64> {
        LogicalSize::new(self.width, self.height)
    }
}

pub fn guard<R: Runtime>(
    handler: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() == BROWSER_LABEL {
            invoke.resolver.reject("browser.ipc_denied");

            return true;
        }

        handler(invoke)
    }
}

fn has_scheme(input: &str) -> bool {
    let Some((scheme, rest)) = input.split_once(':') else {
        return false;
    };
    let is_port = rest.starts_with(|character: char| character.is_ascii_digit());

    !is_port
        && scheme.starts_with(|character: char| character.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "+-.".contains(character))
}

fn is_local_host(input: &str) -> bool {
    let authority = input.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority
        .rsplit_once(':')
        .map_or(authority, |(host, _)| host);

    host.eq_ignore_ascii_case("localhost") || host.starts_with("127.") || host == "[::1]"
}

fn is_web_page(url: &Url, app_url: Option<&Url>) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }

    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.');

    if host.ends_with(".localhost") {
        return false;
    }

    !app_url.is_some_and(|app_url| {
        app_url.host_str() == Some(host)
            && app_url.port_or_known_default() == url.port_or_known_default()
    })
}

fn app_url<R: Runtime>(app: &AppHandle<R>) -> Option<Url> {
    tauri::is_dev()
        .then(|| app.config().build.dev_url.clone())
        .flatten()
}

fn parse_address(input: &str, app_url: Option<&Url>) -> Result<Url, String> {
    let input = input.trim();
    let address = if input.contains("://") || (has_scheme(input) && !is_local_host(input)) {
        input.to_string()
    } else if is_local_host(input) {
        format!("http://{input}")
    } else {
        format!("https://{input}")
    };

    Url::parse(&address)
        .ok()
        .filter(|url| is_web_page(url, app_url))
        .ok_or_else(|| "browser.invalid_url".to_string())
}

fn require_main<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
    (webview.label() == MAIN_LABEL)
        .then_some(())
        .ok_or_else(|| "browser.ipc_denied".to_string())
}

fn browser_of<R: Runtime>(webview: &Webview<R>) -> Result<Option<Webview<R>>, String> {
    require_main(webview)?;

    Ok(webview.app_handle().get_webview(BROWSER_LABEL))
}

fn failed(error: tauri::Error) -> String {
    tracing::warn!(%error, "browser panel action failed");

    "browser.failed".to_string()
}

fn report_page<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if is_web_page(url, app_url(app).as_ref()) {
        let _ = app.emit_to(MAIN_LABEL, PAGE_EVENT, url.as_str());
    }
}

fn create<R: Runtime>(app: &AppHandle<R>, url: Url, bounds: Bounds) -> Result<(), String> {
    let window = app
        .get_window(MAIN_LABEL)
        .ok_or_else(|| "browser.failed".to_string())?;
    let own_url = app_url(app);
    let popup_app = app.clone();
    let builder = WebviewBuilder::new(BROWSER_LABEL, WebviewUrl::External(url))
        .on_navigation(move |url| {
            matches!(url.as_str(), "about:blank" | "about:srcdoc")
                || is_web_page(url, own_url.as_ref())
        })
        .on_new_window(move |url, _features| {
            let app = popup_app.clone();

            tauri::async_runtime::spawn(async move {
                if !is_web_page(&url, app_url(&app).as_ref()) {
                    return;
                }

                if let Some(browser) = app.get_webview(BROWSER_LABEL) {
                    if let Err(error) = browser.navigate(url) {
                        tracing::warn!(%error, "browser panel could not follow a new window");
                    }
                }
            });

            NewWindowResponse::Deny
        })
        .on_page_load(|webview, payload| report_page(webview.app_handle(), payload.url()))
        .on_permission_request(|_webview, _kind| PermissionResponse::Deny)
        .on_download(|_webview, _event| false)
        .disable_drag_drop_handler();

    window
        .add_child(builder, bounds.position(), bounds.size())
        .map(|_| ())
        .map_err(failed)
}

#[tauri::command]
pub async fn browser_show(webview: Webview, url: String, bounds: Bounds) -> Result<(), String> {
    let bounds = bounds.validated()?;

    match browser_of(&webview)? {
        Some(browser) => {
            browser
                .set_bounds(Rect {
                    position: bounds.position().into(),
                    size: bounds.size().into(),
                })
                .map_err(failed)?;
            browser.show().map_err(failed)
        }
        None => {
            let app = webview.app_handle();
            let url = parse_address(&url, app_url(app).as_ref())?;

            create(app, url, bounds)
        }
    }
}

#[tauri::command]
pub async fn browser_hide(webview: Webview) -> Result<(), String> {
    match browser_of(&webview)? {
        Some(browser) => browser.hide().map_err(failed),
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn browser_navigate(webview: Webview, url: String) -> Result<String, String> {
    let browser = browser_of(&webview)?;
    let url = parse_address(&url, app_url(webview.app_handle()).as_ref())?;
    let address = url.to_string();

    if let Some(browser) = browser {
        browser.navigate(url).map_err(failed)?;
    }

    Ok(address)
}

#[tauri::command]
pub async fn browser_back(webview: Webview) -> Result<(), String> {
    match browser_of(&webview)? {
        Some(browser) => browser.eval("history.back()").map_err(failed),
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn browser_forward(webview: Webview) -> Result<(), String> {
    match browser_of(&webview)? {
        Some(browser) => browser.eval("history.forward()").map_err(failed),
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn browser_reload(webview: Webview) -> Result<(), String> {
    match browser_of(&webview)? {
        Some(browser) => browser.reload().map_err(failed),
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn browser_poll(webview: Webview) -> Result<(), String> {
    let Some(browser) = browser_of(&webview)? else {
        return Ok(());
    };
    let app = webview.app_handle().clone();

    browser
        .eval_with_callback("location.href", move |answer| {
            let url = serde_json::from_str::<String>(&answer)
                .ok()
                .and_then(|address| Url::parse(&address).ok());

            if let Some(url) = url {
                report_page(&app, &url);
            }
        })
        .map_err(failed)
}

#[tauri::command]
pub async fn browser_open_external(webview: Webview, url: String) -> Result<(), String> {
    require_main(&webview)?;

    let url = parse_address(&url, app_url(webview.app_handle()).as_ref())?;

    crate::commands::git::open_external_url(url.as_str())
}
