use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::generation_error::GenerationError;

const LAST_DIRECTORY_FILE: &str = "ultima-carpeta.txt";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PemKind {
    PrivateKey,
    Csr,
}

impl PemKind {
    const fn suffix(self) -> &'static str {
        match self {
            Self::PrivateKey => "-llave-privada.key",
            Self::Csr => "-csr.csr",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveOutcome {
    Saved,
    Cancelled,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "outcome", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PemSaveOutcome {
    // El nombre con que quedó, sin el sufijo: el CSR lo sigue para que la pareja coincida.
    Saved { file_stem: Option<String> },
    Cancelled,
}

// La primera opción es el nombre tal cual; después «-2», «-3»… Una llave nueva tampoco toma el
// nombre de un CSR que ya está en la carpeta: parecerían pareja sin serlo.
fn available_stem(stem: &str, kind: PemKind, exists: impl Fn(&str) -> bool) -> String {
    let taken = |candidate: &str| match kind {
        PemKind::PrivateKey => {
            exists(&format!("{candidate}{}", PemKind::PrivateKey.suffix()))
                || exists(&format!("{candidate}{}", PemKind::Csr.suffix()))
        }
        PemKind::Csr => exists(&format!("{candidate}{}", PemKind::Csr.suffix())),
    };
    std::iter::once(stem.to_string())
        .chain((2..).map(|number| format!("{stem}-{number}")))
        .find(|candidate| !taken(candidate))
        .unwrap_or_else(|| stem.to_string())
}

fn stem_of(file_name: &str, kind: PemKind) -> Option<String> {
    file_name.strip_suffix(kind.suffix()).filter(|stem| !stem.is_empty()).map(str::to_string)
}

fn last_directory_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|folder| folder.join(LAST_DIRECTORY_FILE))
}

// Sin carpeta recordada, el diálogo abre donde Windows decida y no se puede saber qué nombres hay.
fn last_directory(app: &AppHandle) -> Option<PathBuf> {
    let saved = fs::read_to_string(last_directory_file(app)?).ok()?;
    Some(PathBuf::from(saved.trim())).filter(|folder| folder.is_dir())
}

// Que no se pueda recordar la carpeta no impide guardar: solo se pierde la sugerencia.
fn remember_directory(app: &AppHandle, folder: &Path) {
    if let Some(file) = last_directory_file(app) {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(file, folder.to_string_lossy().as_bytes());
    }
}

// El diálogo se abre desde Rust para que la ruta la elija la persona y nunca llegue
// desde el webview: un comando que escribiera en una ruta recibida sería un riesgo.
#[tauri::command(async)]
pub fn save_pem_file(
    app: AppHandle,
    kind: PemKind,
    file_stem: String,
    contents: String,
) -> Result<PemSaveOutcome, GenerationError> {
    let (title, filter_name, extension) = match kind {
        PemKind::PrivateKey => ("Guardar la llave privada", "Llave privada (PEM)", "key"),
        PemKind::Csr => ("Guardar el CSR", "Solicitud de certificado (PEM)", "csr"),
    };

    let folder = last_directory(&app);
    let stem = folder.as_ref().map_or_else(
        || file_stem.clone(),
        |folder| available_stem(&file_stem, kind, |name| folder.join(name).exists()),
    );
    let mut dialog = app
        .dialog()
        .file()
        .set_title(title)
        .set_file_name(format!("{stem}{}", kind.suffix()))
        .add_filter(filter_name, &[extension]);
    if let Some(folder) = folder {
        dialog = dialog.set_directory(folder);
    }
    let Some(selected) = dialog.blocking_save_file() else {
        return Ok(PemSaveOutcome::Cancelled);
    };

    let path =
        selected.into_path().map_err(|e| GenerationError::general(format!("La ruta elegida no es válida: {e}")))?;
    fs::write(&path, contents).map_err(|e| GenerationError::general(format!("No se pudo guardar el archivo: {e}")))?;

    if let Some(folder) = path.parent() {
        remember_directory(&app, folder);
    }
    let saved_stem = path.file_name().and_then(|name| name.to_str()).and_then(|name| stem_of(name, kind));
    Ok(PemSaveOutcome::Saved { file_stem: saved_stem })
}

#[cfg(test)]
mod tests {
    use super::{available_stem, stem_of, PemKind, PemSaveOutcome};

    const STEM: &str = "20605042512-agente-planillas-mi-empresa-sac-20261207";

    fn a_folder_with<'a>(files: &'a [&'a str]) -> impl Fn(&str) -> bool + 'a {
        move |name| files.contains(&name)
    }

    #[test]
    fn keeps_the_name_when_the_folder_has_no_file_with_it() {
        assert_eq!(available_stem(STEM, PemKind::PrivateKey, a_folder_with(&[])), STEM);
    }

    #[test]
    fn numbers_a_key_that_would_replace_another_from_the_same_day() {
        let folder = a_folder_with(&[
            "20605042512-agente-planillas-mi-empresa-sac-20261207-llave-privada.key",
            "20605042512-agente-planillas-mi-empresa-sac-20261207-2-llave-privada.key",
        ]);

        assert_eq!(available_stem(STEM, PemKind::PrivateKey, folder), format!("{STEM}-3"));
    }

    #[test]
    fn does_not_give_a_new_key_the_name_of_a_csr_already_saved() {
        let folder = a_folder_with(&["20605042512-agente-planillas-mi-empresa-sac-20261207-csr.csr"]);

        assert_eq!(available_stem(STEM, PemKind::PrivateKey, folder), format!("{STEM}-2"));
    }

    #[test]
    fn the_csr_takes_the_name_of_its_key() {
        let folder = a_folder_with(&["20605042512-agente-planillas-mi-empresa-sac-20261207-llave-privada.key"]);

        assert_eq!(available_stem(STEM, PemKind::Csr, folder), STEM);
    }

    #[test]
    fn reads_the_stem_back_from_the_saved_name() {
        assert_eq!(stem_of(&format!("{STEM}-2-llave-privada.key"), PemKind::PrivateKey), Some(format!("{STEM}-2")));
        assert_eq!(stem_of("mi-llave.key", PemKind::PrivateKey), None);
    }

    #[test]
    fn tells_the_webview_the_saved_stem_in_camel_case() {
        let outcome = PemSaveOutcome::Saved { file_stem: Some(STEM.to_string()) };

        assert_eq!(
            serde_json::to_value(outcome).expect("JSON"),
            serde_json::json!({ "outcome": "saved", "fileStem": STEM })
        );
    }
}
