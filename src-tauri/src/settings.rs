use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::RwLock;

use serde::{Deserialize, Serialize};

use crate::models::ConflictAction;
use crate::xdg::xdg_config_home;

static DEBUG_LOGGING: AtomicBool = AtomicBool::new(false);

pub fn debug_logging_enabled() -> bool {
    DEBUG_LOGGING.load(Ordering::Relaxed)
}

/// Prints only when the user has turned on Advanced > Enable debug logging.
#[macro_export]
macro_rules! debug_log {
    ($($arg:tt)*) => {
        if $crate::settings::debug_logging_enabled() {
            eprintln!("[Overfiles:debug] {}", format!($($arg)*));
        }
    };
}

const SCHEMA_VERSION: u32 = 1;

fn config_dir() -> PathBuf {
    xdg_config_home().join("overfiles")
}

pub fn settings_path() -> PathBuf {
    config_dir().join("settings.json")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StartupLocation {
    Home,
    HomeDirectory,
    LastVisited,
    Custom,
}
impl Default for StartupLocation {
    fn default() -> Self {
        Self::Home
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClickMode {
    Single,
    Double,
}
impl Default for ClickMode {
    fn default() -> Self {
        Self::Double
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    Light,
    Dark,
    System,
}
impl Default for ThemeMode {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Density {
    Compact,
    Comfortable,
    Spacious,
}
impl Default for Density {
    fn default() -> Self {
        Self::Comfortable
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DefaultView {
    Large,
    Medium,
    Small,
    List,
    Details,
}
impl Default for DefaultView {
    fn default() -> Self {
        Self::Details
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SortField {
    Name,
    Size,
    Modified,
    Type,
}
impl Default for SortField {
    fn default() -> Self {
        Self::Name
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SortDirection {
    Asc,
    Desc,
}
impl Default for SortDirection {
    fn default() -> Self {
        Self::Asc
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssociationMode {
    Internal,
    External,
}
impl Default for AssociationMode {
    fn default() -> Self {
        Self::Internal
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FileAssociation {
    pub mode: AssociationMode,
    pub desktop_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FileAssociationSettings {
    pub images: FileAssociation,
    pub text: FileAssociation,
    pub pdf: FileAssociation,
    pub videos: FileAssociation,
    pub archives: FileAssociation,
}

/// "ask" shows the conflict dialog (today's behavior); any other value
/// auto-resolves every conflict with that action and never shows the dialog.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictDefault {
    Ask,
    Overwrite,
    Skip,
    KeepBoth,
}
impl Default for ConflictDefault {
    fn default() -> Self {
        Self::Ask
    }
}

impl ConflictDefault {
    pub fn to_action(self) -> Option<ConflictAction> {
        match self {
            ConflictDefault::Ask => None,
            ConflictDefault::Overwrite => Some(ConflictAction::Overwrite),
            ConflictDefault::Skip => Some(ConflictAction::Skip),
            ConflictDefault::KeepBoth => Some(ConflictAction::KeepBoth),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GeneralSettings {
    pub startup_location: StartupLocation,
    pub custom_startup_path: Option<String>,
    pub last_visited_path: Option<String>,
    pub click_mode: ClickMode,
}
impl Default for GeneralSettings {
    fn default() -> Self {
        Self {
            startup_location: StartupLocation::default(),
            custom_startup_path: None,
            last_visited_path: None,
            click_mode: ClickMode::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceSettings {
    pub theme: ThemeMode,
    pub accent_color: String,
    pub ui_scale: f32,
    pub density: Density,
    pub sidebar_width: f32,
    pub custom_font: Option<String>,
}
impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            theme: ThemeMode::default(),
            accent_color: "#0ea5e9".to_string(),
            ui_scale: 1.0,
            density: Density::default(),
            sidebar_width: 236.0,
            custom_font: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileExplorerSettings {
    pub default_view: DefaultView,
    pub default_sort_field: SortField,
    pub default_sort_direction: SortDirection,
    pub show_hidden: bool,
    pub thumbnails_enabled: bool,
}
impl Default for FileExplorerSettings {
    fn default() -> Self {
        Self {
            default_view: DefaultView::default(),
            default_sort_field: SortField::default(),
            default_sort_direction: SortDirection::default(),
            show_hidden: false,
            thumbnails_enabled: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileOperationsSettings {
    pub confirm_trash: bool,
    pub confirm_permanent_delete: bool,
    pub conflict_default: ConflictDefault,
}
impl Default for FileOperationsSettings {
    fn default() -> Self {
        Self {
            confirm_trash: false,
            confirm_permanent_delete: true,
            conflict_default: ConflictDefault::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AdvancedSettings {
    pub debug_logging: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub schema_version: u32,
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub file_explorer: FileExplorerSettings,
    pub file_associations: FileAssociationSettings,
    pub file_operations: FileOperationsSettings,
    pub advanced: AdvancedSettings,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            general: GeneralSettings::default(),
            appearance: AppearanceSettings::default(),
            file_explorer: FileExplorerSettings::default(),
            file_associations: FileAssociationSettings::default(),
            file_operations: FileOperationsSettings::default(),
            advanced: AdvancedSettings::default(),
        }
    }
}

fn migrate(mut value: serde_json::Value) -> serde_json::Value {
    // No schema migrations yet; stamp the current version so future
    // migrations have something to branch on.
    if let Some(obj) = value.as_object_mut() {
        obj.insert("schemaVersion".to_string(), serde_json::json!(SCHEMA_VERSION));
    }
    value
}

fn load_from_disk() -> Settings {
    let path = settings_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return Settings::default();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Settings::default();
    };
    let migrated = migrate(value);
    serde_json::from_value(migrated).unwrap_or_default()
}

fn write_to_disk(settings: &Settings) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;

    // Write atomically: a crash or power loss mid-write must never leave a
    // truncated settings.json behind.
    let tmp_path = dir.join(format!("settings.json.tmp-{}", std::process::id()));
    {
        let mut f = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        f.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp_path, settings_path()).map_err(|e| e.to_string())?;
    Ok(())
}

pub struct SettingsStore {
    inner: RwLock<Settings>,
}

impl SettingsStore {
    pub fn load() -> Self {
        let settings = load_from_disk();
        DEBUG_LOGGING.store(settings.advanced.debug_logging, Ordering::Relaxed);
        Self {
            inner: RwLock::new(settings),
        }
    }

    pub fn get(&self) -> Settings {
        self.inner.read().unwrap().clone()
    }

    pub fn save(&self, next: Settings) -> Result<Settings, String> {
        let mut normalized = next;
        normalized.schema_version = SCHEMA_VERSION;
        write_to_disk(&normalized)?;
        DEBUG_LOGGING.store(normalized.advanced.debug_logging, Ordering::Relaxed);
        *self.inner.write().unwrap() = normalized.clone();
        Ok(normalized)
    }

    pub fn reset(&self) -> Result<Settings, String> {
        self.save(Settings::default())
    }
}

pub fn config_dir_path() -> String {
    config_dir().to_string_lossy().into_owned()
}

/// Deletes and recreates a cache directory; used by "Clear thumbnail cache".
pub fn clear_dir(path: &PathBuf) -> Result<(), String> {
    if path.exists() {
        fs::remove_dir_all(path).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(path).map_err(|e| e.to_string())?;
    Ok(())
}
