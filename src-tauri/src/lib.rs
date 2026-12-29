pub mod geometry;
pub mod storage;

use serde::{Deserialize, Serialize};
use std::fs;
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, FilePath};

#[derive(Debug, Serialize)]
struct AppInfoPayload {
    app_version: String,
    platform: String,
    storage_dir: String,
}

#[derive(Debug, Deserialize)]
struct VehicleSpecDto {
    width: f64,
    wheelbase: f64,
    #[serde(rename = "frontOverhang")]
    front_overhang: f64,
    #[serde(rename = "rearOverhang")]
    rear_overhang: f64,
}

#[derive(Debug, Deserialize)]
struct PoseDto {
    x: f64,
    y: f64,
    heading: f64,
    #[serde(rename = "steeringDeg")]
    steering_deg: f64,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
enum ObstacleDto {
    #[serde(rename = "rect")]
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        rotation: f64,
        collidable: bool,
    },
    #[serde(rename = "circle")]
    Circle {
        x: f64,
        y: f64,
        radius: f64,
        collidable: bool,
    },
}

#[derive(Debug, Serialize)]
struct TrajectoryAuditDto {
    collided: bool,
    first_collision_index: Option<usize>,
    min_clearance: f64,
    samples_checked: usize,
}

fn scenarios_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    storage::ensure_scenarios_dir(&base)
}

#[tauri::command]
fn get_app_info(app: tauri::AppHandle) -> Result<AppInfoPayload, String> {
    let dir = scenarios_dir(&app)?;
    Ok(AppInfoPayload {
        app_version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.to_string(),
        storage_dir: dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn list_saved_scenarios(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = scenarios_dir(&app)?;
    storage::list_slots_from_dir(&dir)
}

#[tauri::command]
fn save_scenario_slot(app: tauri::AppHandle, id: String, payload_json: String) -> Result<(), String> {
    let dir = scenarios_dir(&app)?;
    storage::save_slot_to_dir(&dir, &id, &payload_json)
}

#[tauri::command]
fn delete_scenario_slot(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let dir = scenarios_dir(&app)?;
    storage::delete_slot_from_dir(&dir, &id)
}

#[tauri::command]
async fn export_json_file(
    app: tauri::AppHandle,
    default_name: String,
    content: String,
) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("JSON 场景配置", &["json"])
        .blocking_save_file();

    match picked {
        Some(FilePath::Path(path)) => {
            fs::write(&path, content).map_err(|e| format!("保存导出文件失败: {e}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        Some(_) => Err("当前平台暂不支持非本地路径保存".to_string()),
        None => Ok(None),
    }
}

#[tauri::command]
async fn import_json_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON 场景配置", &["json"])
        .blocking_pick_file();

    match picked {
        Some(FilePath::Path(path)) => {
            let text = fs::read_to_string(&path).map_err(|e| format!("读取 JSON 失败: {e}"))?;
            Ok(Some(text))
        }
        Some(_) => Err("当前平台暂不支持非本地路径读取".to_string()),
        None => Ok(None),
    }
}

#[tauri::command]
fn verify_trajectory_safety(
    spec: VehicleSpecDto,
    poses: Vec<PoseDto>,
    obstacles: Vec<ObstacleDto>,
) -> TrajectoryAuditDto {
    let core_spec = geometry::VehicleSpec {
        width: spec.width,
        wheelbase: spec.wheelbase,
        front_overhang: spec.front_overhang,
        rear_overhang: spec.rear_overhang,
    };
    let core_poses: Vec<geometry::VehiclePose> = poses
        .into_iter()
        .map(|p| geometry::VehiclePose {
            x: p.x,
            y: p.y,
            heading: p.heading,
            steering_deg: p.steering_deg,
        })
        .collect();
    let core_obstacles: Vec<geometry::ObstacleShape> = obstacles
        .into_iter()
        .filter_map(|o| match o {
            ObstacleDto::Rect {
                x,
                y,
                width,
                height,
                rotation,
                collidable,
            } if collidable => Some(geometry::ObstacleShape::Rect {
                x,
                y,
                width,
                height,
                rotation,
            }),
            ObstacleDto::Circle {
                x,
                y,
                radius,
                collidable,
            } if collidable => Some(geometry::ObstacleShape::Circle { x, y, radius }),
            _ => None,
        })
        .collect();

    let report = geometry::audit_trajectory(core_spec, &core_poses, &core_obstacles);
    TrajectoryAuditDto {
        collided: report.collided,
        first_collision_index: report.first_collision_index,
        min_clearance: report.min_clearance,
        samples_checked: report.samples_checked,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            list_saved_scenarios,
            save_scenario_slot,
            delete_scenario_slot,
            export_json_file,
            import_json_file,
            verify_trajectory_safety
        ])
        .run(tauri::generate_context!())
        .expect("error while running Parking & Avoidance Studio desktop application");
}
