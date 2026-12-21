//! TaleShelf desktop shell. The window shows the live web app (TALESHELF_APP_ORIGIN at build time,
//! production by default), so content and features update without a new app release. The shell
//! adds what a browser tab cannot: its own window and icon, sign-in through the system browser with
//! a return via `app.taleshelf:` deep links, and signed self-updates of the shell (direct builds).

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use url::Url;

/// Live origin the window loads. Local builds pass `TALESHELF_APP_ORIGIN=http://localhost:4180`.
const ORIGIN: &str = match option_env!("TALESHELF_APP_ORIGIN") {
    Some(origin) => origin,
    None => "https://taleshelf.app",
};
const SCHEME: &str = "app.taleshelf";
const DARK_BACKGROUND: tauri::window::Color = tauri::window::Color(0x0e, 0x0f, 0x12, 0xff);
#[cfg(feature = "updater")]
const CHANNEL: &str = "direct";
#[cfg(not(feature = "updater"))]
const CHANNEL: &str = "store";

#[cfg(target_os = "windows")]
const PLATFORM: (&str, &str) = (
    "windows",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
);
#[cfg(target_os = "macos")]
const PLATFORM: (&str, &str) = (
    "macos",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
);
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const PLATFORM: (&str, &str) = (
    "linux",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
);

fn origin() -> Url {
    Url::parse(ORIGIN).expect("TALESHELF_APP_ORIGIN must be a URL")
}

/// Pages of the live origin and the bundled start/offline pages stay in the window.
fn is_own(url: &Url) -> bool {
    let live = origin();
    url.origin() == live.origin()
        || url.scheme() == "tauri"
        || url.host_str() == Some("tauri.localhost")
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn reveal(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Deep link back from the system browser (`app.taleshelf:/auth/callback?…`): handed to the page.
fn forward_link(app: &AppHandle, link: &str) {
    if !link.starts_with(&format!("{SCHEME}:")) {
        return;
    }
    reveal(app);
    let _ = app.emit_to("main", "app-url", link.to_string());
}

/// The page calls this once its first real view is rendered (no white flash at start).
#[tauri::command]
fn app_ready(app: AppHandle) {
    reveal(&app);
}

/// The start page asks before opening the live origin. A fetch from that page cannot tell: the API
/// blocks cross-origin reads (CORP), which looks exactly like a network error.
#[tauri::command]
async fn reachable() -> bool {
    let live = origin();
    let (Some(host), Some(port)) = (live.host_str(), live.port_or_known_default()) else {
        return false;
    };
    let connect = tokio::net::TcpStream::connect((host, port));
    matches!(tokio::time::timeout(Duration::from_secs(8), connect).await, Ok(Ok(_)))
}

/// Opens http(s) links in the default browser (sign-in, other websites).
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "invalid url".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("only http(s) links".into());
    }
    tauri_plugin_opener::open_url(parsed.as_str(), None::<&str>).map_err(|error| error.to_string())
}

#[derive(Clone, Serialize)]
struct ShellUpdate {
    version: String,
}

#[derive(Default)]
struct PendingUpdate(Mutex<Option<Ready>>);

#[cfg(feature = "updater")]
struct Ready {
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
}
#[cfg(not(feature = "updater"))]
struct Ready;

/// Checks the update endpoint, downloads a newer signed shell and keeps it for the next restart.
#[cfg(feature = "updater")]
async fn fetch_update(app: &AppHandle) -> Result<Option<ShellUpdate>, String> {
    use tauri_plugin_updater::UpdaterExt;
    if let Some(ready) = app.state::<PendingUpdate>().0.lock().unwrap().as_ref() {
        return Ok(Some(ShellUpdate { version: ready.update.version.clone() }));
    }
    let updater = app.updater().map_err(|error| error.to_string())?;
    let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    // The signature is verified against the public key in tauri.conf.json before install.
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|error| error.to_string())?;
    let info = ShellUpdate { version: update.version.clone() };
    *app.state::<PendingUpdate>().0.lock().unwrap() = Some(Ready { update, bytes });
    let _ = app.emit_to("main", "update-ready", info.clone());
    Ok(Some(info))
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<ShellUpdate>, String> {
    #[cfg(feature = "updater")]
    return fetch_update(&app).await;
    #[cfg(not(feature = "updater"))]
    {
        let _ = app;
        Ok(None)
    }
}

#[tauri::command]
fn pending_update(app: AppHandle) -> Option<ShellUpdate> {
    #[cfg(feature = "updater")]
    return app
        .state::<PendingUpdate>()
        .0
        .lock()
        .unwrap()
        .as_ref()
        .map(|ready| ShellUpdate { version: ready.update.version.clone() });
    #[cfg(not(feature = "updater"))]
    {
        let _ = app;
        None
    }
}

#[tauri::command]
fn restart_to_update(app: AppHandle) -> Result<(), String> {
    #[cfg(feature = "updater")]
    {
        let ready = app.state::<PendingUpdate>().0.lock().unwrap().take();
        if let Some(Ready { update, bytes }) = ready {
            update.install(bytes).map_err(|error| error.to_string())?;
        }
        app.restart();
    }
    #[cfg(not(feature = "updater"))]
    {
        let _ = app;
        Ok(())
    }
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let user_agent = format!(
        "{} TaleShelfApp/{} ({}; {})",
        PLATFORM.1,
        app.package_info().version,
        PLATFORM.0,
        CHANNEL
    );
    // The bundled start page checks the connection, then opens the live origin (or offline.html).
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("TaleShelf")
        .inner_size(1280.0, 820.0)
        .min_inner_size(380.0, 560.0)
        .background_color(DARK_BACKGROUND)
        .visible(false)
        .user_agent(&user_agent)
        .on_navigation(move |url| {
            if is_own(url) {
                return true;
            }
            if matches!(url.scheme(), "http" | "https") {
                let _ = open_external(url.to_string());
            }
            false
        })
        .on_page_load(|window, payload| {
            // Local pages (start, offline) show at once; the live app calls app_ready itself.
            if payload.event() == PageLoadEvent::Finished
                && payload.url().origin() != origin().origin()
            {
                let _ = window.show();
            }
        })
        .build()?;
    // Never stay invisible, even if the page never reports back.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(6)).await;
        reveal(&app);
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        // A second start (or a deep link while running) focuses the running window instead.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            reveal(app);
            for arg in args {
                forward_link(app, &arg);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(PendingUpdate::default());
    #[cfg(feature = "updater")]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .invoke_handler(tauri::generate_handler![
            app_ready,
            reachable,
            open_external,
            check_update,
            pending_update,
            restart_to_update
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // Installers register the scheme; AppImage and development builds do it at runtime.
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            let _ = app.deep_link().register_all();
            let links = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    forward_link(&links, url.as_str());
                }
            });
            open_window(&handle)?;
            #[cfg(feature = "updater")]
            tauri::async_runtime::spawn(async move {
                // First check shortly after start, then every six hours.
                tokio::time::sleep(Duration::from_secs(15)).await;
                loop {
                    let _ = fetch_update(&handle).await;
                    tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TaleShelf");
}
