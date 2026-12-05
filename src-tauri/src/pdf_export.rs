use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use tauri::{AppHandle, Manager};

/// Keeps only characters that are safe in a Windows file name.
pub fn sanitize_file_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect();
    let stem = cleaned.trim_matches('.').trim_end_matches(".pdf").to_string();
    let stem = if stem.is_empty() { "Bollourian-quote".to_string() } else { stem };
    format!("{stem}.pdf")
}

/// Folders to try, best first. A company PC may redirect or lock Documents, so there are several.
fn candidate_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let path = app.path();
    let mut dirs = Vec::new();
    // The Desktop comes first: that is where the user expects to find the exported quote.
    if let Ok(dir) = path.desktop_dir() {
        dirs.push(dir);
    }
    if let Ok(dir) = path.document_dir() {
        dirs.push(dir.join("Bollourian Quotes"));
    }
    if let Ok(dir) = path.download_dir() {
        dirs.push(dir.join("Bollourian Quotes"));
    }
    if let Ok(dir) = path.app_data_dir() {
        dirs.push(dir.join("quotes"));
    }
    dirs.push(std::env::temp_dir());
    dirs
}

pub fn save_pdf(app: &AppHandle, file_name: &str, bytes: &[u8]) -> Result<String, String> {
    if !bytes.starts_with(b"%PDF") {
        return Err("INVALID_PDF".to_string());
    }
    let file_name = sanitize_file_name(file_name);
    let mut last_error = String::from("NO_WRITABLE_FOLDER");
    for dir in candidate_dirs(app) {
        if let Err(error) = fs::create_dir_all(&dir) {
            last_error = error.to_string();
            continue;
        }
        let target = dir.join(&file_name);
        match fs::write(&target, bytes) {
            Ok(()) => {
                open_file(&target);
                return Ok(target.display().to_string());
            }
            Err(error) => last_error = error.to_string(),
        }
    }
    Err(last_error)
}

/// Shows the saved PDF in the default viewer; failure to open is not an error (the file exists).
fn open_file(path: &Path) {
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe").arg(path).spawn();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(path).spawn();
    let _ = result;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn file_names_are_safe() {
        assert_eq!(sanitize_file_name("Bollourian-quote-1405.pdf"), "Bollourian-quote-1405.pdf");
        assert_eq!(sanitize_file_name("..\\..\\evil name.pdf"), "evilname.pdf");
        assert_eq!(sanitize_file_name("پیش"), "Bollourian-quote.pdf");
    }
}
