//! Local filesystem slot storage for custom parking & obstacle scenarios.

use std::fs;
use std::path::{Path, PathBuf};

fn sanitize_slot_id(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        return Err("无效的方案 ID".to_string());
    }
    Ok(cleaned)
}

fn slot_file_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let safe_id = sanitize_slot_id(id)?;
    Ok(dir.join(format!("{safe_id}.json")))
}

pub fn ensure_scenarios_dir(base_dir: &Path) -> Result<PathBuf, String> {
    let dir = base_dir.join("scenarios");
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建场景存储目录: {e}"))?;
    Ok(dir)
}

pub fn save_slot_to_dir(dir: &Path, id: &str, payload_json: &str) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("创建目录失败: {e}"))?;
    let path = slot_file_path(dir, id)?;
    fs::write(&path, payload_json).map_err(|e| format!("写入方案文件失败: {e}"))
}

pub fn list_slots_from_dir(dir: &Path) -> Result<Vec<String>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut results = Vec::new();
    let entries = fs::read_dir(dir).map_err(|e| format!("读取方案目录失败: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            if let Ok(content) = fs::read_to_string(&path) {
                results.push(content);
            }
        }
    }
    Ok(results)
}

pub fn delete_slot_from_dir(dir: &Path, id: &str) -> Result<(), String> {
    let path = slot_file_path(dir, id)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("删除方案文件失败: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_blocks_path_traversal() {
        let safe = sanitize_slot_id("../../etc/passwd").unwrap();
        assert_eq!(safe, "etcpasswd");
    }

    #[test]
    fn roundtrip_save_list_delete() {
        let tmp = std::env::temp_dir().join(format!("parking_sim_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        save_slot_to_dir(&tmp, "slot-1", r#"{"id":"slot-1"}"#).unwrap();
        let listed = list_slots_from_dir(&tmp).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].contains("slot-1"));
        delete_slot_from_dir(&tmp, "slot-1").unwrap();
        assert!(list_slots_from_dir(&tmp).unwrap().is_empty());
        let _ = fs::remove_dir_all(&tmp);
    }
}
