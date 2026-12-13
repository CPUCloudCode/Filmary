fn main() {
    // Every app command gets its own `allow-<command>` permission, so the remote page may only
    // call what capabilities/app.json lists.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "app_ready",
            "reachable",
            "open_external",
            "check_update",
            "pending_update",
            "restart_to_update",
        ]),
    ))
    .expect("failed to run tauri-build");
}
