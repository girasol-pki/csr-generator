mod commands;
mod generation_error;
mod key;
mod pfx;
mod pkcs11;
mod save_pem;
mod subject;

use tauri::{DragDropEvent, Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(pfx::PfxState::default())
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let app = window.app_handle().clone();
                let paths = paths.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    pfx::handle_drop(&app, &app.state::<pfx::PfxState>(), &paths);
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::generate_csr,
            pkcs11::list_pkcs11_slots,
            pkcs11::generate_csr_pkcs11,
            save_pem::save_pem_file,
            pfx::reset_pfx_inputs,
            pfx::pick_pfx_certificate,
            pfx::pick_pfx_private_key,
            pfx::remove_pfx_input,
            pfx::create_pfx,
            pfx::save_pfx,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
