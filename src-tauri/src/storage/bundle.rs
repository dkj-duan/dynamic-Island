//! Only portable preference sections cross this boundary. In particular,
//! never serialize a whole settings row with arbitrary extension fields.
use super::*;
use serde_json::{Map, Value, json};
use std::io::{Read, Write};

const MAX_BYTES: usize = 256 * 1024;
const SECTIONS: [&str; 5] = [
    "appearance",
    POMODORO_KEY,
    WATER_KEY,
    SEDENTARY_KEY,
    COUNTDOWNS_KEY,
];

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Bundle {
    format: String,
    version: u8,
    exported_at: u64,
    settings: Map<String, Value>,
}

fn retain(value: &mut Value, allowed: &[&str]) {
    if let Some(obj) = value.as_object_mut() {
        obj.retain(|k, _| allowed.contains(&k.as_str()));
    }
}

// Include only fields validated for this schema version. Otherwise a
// legacy record could carry unvalidated future keys into an export.
fn portable_appearance(value: &mut Value) {
    let version = value["version"].as_u64().unwrap_or_default();
    let Some(fields) = value.as_object_mut() else {
        return;
    };
    fields.retain(|key, _| match key.as_str() {
        "version" | "scale" | "showClock" => true,
        "autoCollapseSeconds" => version >= 2,
        "theme" => version >= 3,
        "expandTrigger" => version >= 4,
        "language" => version >= 5,
        "idleWidgets" => version >= 6,
        "islandLyrics" => version >= 7,
        "pomodoroView" => version >= 8,
        "reminderStyle" | "reminderAutoExpand" => version >= 9,
        "expandedShape" => version >= 12,
        "hotkeyFocus" | "hotkeyWater" | "hotkeyIsland" | "forwardNotifications" => version >= 13,
        "noticeExpand" | "noticeShowText" => version >= 14,
        "noticeDisplaySeconds" => version >= 15,
        "reminderDisplaySeconds" => version >= 16,
        "fullscreenAvoid" => version >= 17,
        "wechatNotifications" => (18..=22).contains(&version),
        "taskbarMode" => version >= 19,
        "idleChangeDisplayMinutes" => version >= 20,
        "wechatNoticeExpand" | "wechatShowText" | "wechatDisplaySeconds" => version == 22,
        "notificationSources" => version >= 23,
        "snapToTop" => version >= 24,
        "islandAccent" => version >= 26,
        "idleStyle" => version >= 27,
        "islandBackgroundColor" | "islandTextColor" => version >= 29,
        "islandMascot" => version >= 30,
        "islandMaterial" => version >= 31,
        "islandMascotPlacement" => version >= 32,
        "islandPagesOrder"
        | "hiddenIslandPages"
        | "scrollVolumeEnabled"
        | "soundEnabled"
        | "soundVolume"
        | "whiteNoise"
        | "dndEnabled"
        | "statusNoticeFilters"
        | "notificationBlockedApps"
        | "targetMonitorId"
        | "hotkeyMicMute"
        | "hotkeyDnd" => version >= 33,
        _ => false,
    });
    for (key, item) in fields {
        if key.starts_with("hotkey") {
            retain(item, &["combo", "double"]);
        } else if key == "notificationSources"
            && let Some(sources) = item.as_object_mut()
        {
            for source in sources.values_mut() {
                retain(source, &["enabled", "expand", "seconds", "showText"])
            }
        }
    }
}

fn portable_section(key: &str, mut value: Value) -> Result<Value, String> {
    match key {
        "appearance" => {
            validate_appearance(&value)?;
            portable_appearance(&mut value);
        }
        POMODORO_KEY => {
            validate_pomodoro(&value)?;
            retain(
                &mut value,
                &[
                    "version",
                    "focusMinutes",
                    "shortBreakMinutes",
                    "longBreakMinutes",
                    "longBreakEvery",
                ],
            );
        }
        WATER_KEY => {
            validate_water(&value)?;
            retain(
                &mut value,
                &[
                    "version",
                    "goalMl",
                    "cupMl",
                    "enabled",
                    "reminderMinutes",
                    "activeStart",
                    "activeEnd",
                ],
            );
        }
        SEDENTARY_KEY => {
            validate_sedentary(&value)?;
            retain(
                &mut value,
                &[
                    "version",
                    "goalBreaks",
                    "enabled",
                    "reminderMinutes",
                    "activeStart",
                    "activeEnd",
                ],
            );
        }
        COUNTDOWNS_KEY => {
            validate_countdowns(&value)?;
            retain(&mut value, &["version", "items", "islandId"]);
            let legacy = value["version"] == 1;
            for item in value["items"].as_array_mut().ok_or("倒计时列表无效")? {
                retain(
                    item,
                    &[
                        "id",
                        "kind",
                        "label",
                        "targetTime",
                        "targetDate",
                        "durationSeconds",
                    ],
                );
                if legacy {
                    for (kind, field) in [
                        ("target", "targetTime"),
                        ("duration", "durationSeconds"),
                        ("date", "targetDate"),
                    ] {
                        if item["kind"] != kind && !item[field].is_null() {
                            return Err("倒计时字段冲突".into());
                        }
                    }
                }
            }
        }
        _ => return Err("设置文件包含不支持的数据".into()),
    }
    Ok(value)
}

fn stored(conn: &Connection, key: &str) -> Result<Option<Value>, String> {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|_| "无法读取设置")?;
    raw.map(|s| serde_json::from_str(&s).map_err(|_| "设置格式无效".into()))
        .transpose()
}

fn export_bundle(conn: &Connection) -> Result<Vec<u8>, String> {
    let mut settings = Map::new();
    for key in SECTIONS {
        if let Some(value) = stored(conn, key)? {
            let section = portable_section(key, value)?;
            setting_json(&section)?;
            settings.insert(key.into(), section);
        }
    }
    let bundle = Bundle {
        format: "dynamic-island-settings".into(),
        version: 1,
        exported_at: crate::now_millis(),
        settings,
    };
    serde_json::to_vec(&bundle).map_err(|_| "无法生成设置文件".into())
}

fn import_bundle(conn: &mut Connection, bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > MAX_BYTES {
        return Err("设置文件超过 256 KiB".into());
    }
    let bundle: Bundle = serde_json::from_slice(bytes).map_err(|_| "设置文件格式无效")?;
    if bundle.format != "dynamic-island-settings" || bundle.version != 1 {
        return Err("设置文件版本无效".into());
    }
    let mut rows = Vec::new();
    for (key, value) in bundle.settings {
        if portable_section(&key, value.clone())? != value {
            return Err("设置文件包含未知字段".into());
        }
        rows.push((key, setting_json(&value)?));
    }
    let tx = conn.transaction().map_err(|_| "无法开始导入")?;
    for (key, json) in rows {
        tx.execute("INSERT INTO settings(key,value) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,json]).map_err(|_|"无法导入设置")?;
    }
    tx.commit().map_err(|_| "无法保存设置".into())
}

fn write_json(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > MAX_BYTES {
        return Err("导出数据超过 256 KiB".into());
    }
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        || path
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case("data-location.json"))
    {
        return Err("请选择有效的 JSON 文件".into());
    }
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("目录无效")?)
        .map_err(|_| "无法创建导出文件")?;
    temp.write_all(bytes)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|_| "无法写入导出文件")?;
    temp.persist(path).map_err(|_| "无法保存导出文件")?;
    Ok(())
}

#[tauri::command(async)]
pub fn export_settings_bundle(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    path: String,
) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    let data = export_bundle(&storage.0.lock().map_err(|_| "数据暂不可用")?.connection)?;
    write_json(Path::new(&path), &data)
}

#[tauri::command(async)]
pub fn import_settings_bundle(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    path: String,
) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    let mut bytes = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(MAX_BYTES as u64 + 1).read_to_end(&mut bytes))
        .map_err(|_| "无法读取设置文件")?;
    import_bundle(
        &mut storage.0.lock().map_err(|_| "数据暂不可用")?.connection,
        &bytes,
    )
}

fn database_diagnostics(conn: &Connection) -> rusqlite::Result<Value> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let integrity = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
        .is_ok_and(|v| v == "ok");
    let mut counts = Map::new();
    for table in ["settings", "mail_accounts", "ai_accounts", "daily_stats"] {
        let count: i64 =
            conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))?;
        counts.insert(table.into(), count.into());
    }
    let mut flags = Map::new();
    if let Ok(Some(value)) = stored(conn, "appearance") {
        for key in [
            "taskbarMode",
            "fullscreenAvoid",
            "forwardNotifications",
            "dndEnabled",
            "soundEnabled",
            "scrollVolumeEnabled",
            "snapToTop",
        ] {
            if let Some(enabled) = value[key].as_bool() {
                flags.insert(key.into(), enabled.into());
            }
        }
    }
    Ok(
        json!({"userVersion":version,"integrityCheck":if integrity {"ok"}else{"failed"},"rowCounts":counts,"settingsFlags":flags}),
    )
}

#[tauri::command(async)]
pub fn export_diagnostics(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    path: String,
) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    let monitors:Vec<_>=window.available_monitors().map_err(|_|"无法读取显示器")?.iter().map(|m|json!({"width":m.size().width,"height":m.size().height,"scaleFactor":m.scale_factor()})).collect();
    let db = database_diagnostics(&storage.0.lock().map_err(|_| "数据暂不可用")?.connection)
        .map_err(|_| "无法读取数据库状态")?;
    let report = json!({"appVersion":window.app_handle().package_info().version.to_string(),"monitors":monitors,"database":db,"notificationAccess":crate::notifications::access_state().unwrap_or("unavailable")});
    let bytes = serde_json::to_vec_pretty(&report).map_err(|_| "无法生成诊断文件")?;
    write_json(Path::new(&path), &bytes)
}

#[tauri::command(async)]
pub fn open_data_directory(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
) -> Result<(), String> {
    crate::require_window(&window, &["main"])?;
    let dir = display_directory(&storage.0.lock().map_err(|_| "数据暂不可用")?.directory);
    std::process::Command::new("explorer.exe")
        .arg(dir)
        .spawn()
        .map(|_| ())
        .map_err(|_| "无法打开数据目录".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> Value {
        json!({
            "appearance":{"version":1,"showClock":false,"scale":1.1},
            "pomodoro":{"version":1,"focusMinutes":25,"shortBreakMinutes":5,"longBreakMinutes":15,"longBreakEvery":4},
            "sedentary":{"version":1,"activeStart":8,"activeEnd":18,"goalBreaks":8,"reminderMinutes":45,"enabled":true},
            "water":{"version":1,"activeStart":8,"activeEnd":18,"goalMl":2000,"cupMl":200,"reminderMinutes":30,"enabled":false},
            "countdowns":{"version":2,"items":[{"id":"a","label":"private label","kind":"date","targetDate":"2028-02-29","targetTime":null,"durationSeconds":null}],"islandId":"a"}
        })
    }

    fn encoded(settings: Value) -> Vec<u8> {
        serde_json::to_vec(&json!({"format":"dynamic-island-settings","version":1,"exportedAt":0,"settings":settings})).unwrap()
    }

    #[test]
    fn sanitized_round_trip_and_diagnostics_exclude_account_details() {
        let storage = memory_storage();
        let conn = &mut storage.0.lock().unwrap().connection;
        let expected = settings();
        import_bundle(conn, &encoded(expected.clone())).unwrap();
        conn.execute_batch("INSERT INTO ai_accounts VALUES ('id','deepseek','sensitive',X'1234',0);
            INSERT INTO mail_accounts VALUES ('mail','sensitive@example.org','example.org',993,7,99,'sensitive');
            INSERT INTO settings VALUES ('timer','sensitive');
            UPDATE settings SET value=json_set(value,'$.apiKey','sensitive','$.hotkeyDnd.secret','sensitive') WHERE key='appearance';
            UPDATE settings SET value=json_set(value,'$.items[0].password','sensitive') WHERE key='countdowns';").unwrap();
        let bytes = export_bundle(conn).unwrap();
        let exported: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(exported["settings"], expected);
        assert!(!exported.to_string().contains("sensitive"));
        let diagnostics = database_diagnostics(conn).unwrap();
        assert_eq!(diagnostics["rowCounts"]["mail_accounts"], 1);
        assert_eq!(diagnostics["userVersion"], SCHEMA_VERSION);
        assert_eq!(diagnostics["integrityCheck"], "ok");
        assert!(!diagnostics.to_string().contains("sensitive"));
        assert!(!diagnostics.to_string().contains("private label"));
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        write_json(&path, &bytes).unwrap();
        assert!(write_json(&dir.path().join(DB_NAME), &bytes).is_err());
        assert!(write_json(&dir.path().join("data-location.json"), &bytes).is_err());
        let other = memory_storage();
        let db = &mut other.0.lock().unwrap().connection;
        import_bundle(db, &fs::read(path).unwrap()).unwrap();
        for section in SECTIONS {
            assert_eq!(stored(db, section).unwrap().unwrap(), expected[section]);
        }
        assert!(stored(db, "timer").unwrap().is_none());
    }

    #[test]
    fn malformed_future_oversized_and_secret_fields_are_rejected_before_writes() {
        let storage = memory_storage();
        let conn = &mut storage.0.lock().unwrap().connection;
        let baseline = json!({"version":1,"showClock":true,"scale":1});
        save_appearance_value(conn, &baseline).unwrap();
        let mut data = settings();
        data["water"]["goalMl"] = json!(0);
        let mut future = settings();
        future["pomodoro"]["version"] = json!(2);
        let mut secret = settings();
        secret["countdowns"]["items"][0]["password"] = json!("sensitive");
        for bytes in [
            b"invalid".to_vec(),vec![b' ';MAX_BYTES+1],encoded(data),encoded(future),encoded(secret),
            encoded(json!({"mail_accounts":[]})),encoded(json!({"ai_accounts":[]})),encoded(json!({"water":null})),
            serde_json::to_vec(&json!({"format":"dynamic-island-settings","version":2,"exportedAt":0,"settings":settings()})).unwrap(),
            serde_json::to_vec(&json!({"format":"wrong","version":1,"exportedAt":0,"settings":settings()})).unwrap(),
            serde_json::to_vec(&json!({"format":"dynamic-island-settings","version":1,"exportedAt":0,"settings":settings(),"secret":123})).unwrap(),
        ] {
            assert!(import_bundle(conn,&bytes).is_err());
            assert_eq!(stored(conn,"appearance").unwrap().unwrap(),baseline);
        }
        conn.execute_batch("CREATE TRIGGER reject_water BEFORE INSERT ON settings WHEN new.key='water' BEGIN SELECT RAISE(ABORT,'failed'); END;").unwrap();
        assert!(import_bundle(conn, &encoded(settings())).is_err());
        assert_eq!(stored(conn, "appearance").unwrap().unwrap(), baseline);
        assert!(stored(conn, "pomodoro").unwrap().is_none());
    }
}
