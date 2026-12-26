use crate::storage::Storage;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use std::{io::Read, time::Duration};
use tauri::{Emitter, Manager, State};
use zeroize::Zeroizing;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAccount {
    id: String,
    provider: String,
    name: String,
    pinned: bool,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiQuota {
    id: String,
    name: String,
    provider: String,
    items: Vec<QuotaItem>,
}
/// Broadcast so every window (settings and island) shows the same quota.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiQuotaUpdate {
    id: String,
    quota: AiQuota,
    updated_at: u64,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaItem {
    label: String,
    value: String,
    /// Unix seconds when this window refills, when the service reports it.
    #[serde(skip_serializing_if = "Option::is_none")]
    reset_at: Option<i64>,
}

/// Services report reset stamps in seconds or milliseconds; normalise to seconds.
fn reset_seconds(value: Option<i64>) -> Option<i64> {
    value.filter(|value| *value > 0).map(|value| {
        if value > 1_000_000_000_000 {
            value / 1000
        } else {
            value
        }
    })
}

fn window_reset_at(window: &serde_json::Value) -> Option<i64> {
    let value = window
        .get("resetsAt")
        .or_else(|| window.get("resets_at"))
        .or_else(|| window.get("resetAt"))?;
    let seconds = value
        .as_i64()
        .or_else(|| value.as_f64().map(|value| value as i64))
        .or_else(|| value.as_str().and_then(|value| value.parse().ok()));
    reset_seconds(seconds)
}
fn endpoint(provider: &str) -> Option<&'static str> {
    match provider {
        "codex-local" => Some("local-codex"),
        "antigravity-local" => Some("local-antigravity"),
        "kimi-local" => Some("local-kimi"),
        "deepseek" => Some("https://api.deepseek.com/user/balance"),
        "openrouter" => Some("https://openrouter.ai/api/v1/credits"),
        "minimax-cn" => Some("https://www.minimaxi.com/v1/token_plan/remains"),
        "minimax-global" => Some("https://www.minimax.io/v1/token_plan/remains"),
        _ => None,
    }
}
fn is_local_cli_provider(provider: &str) -> bool {
    matches!(provider, "codex-local" | "antigravity-local")
}
fn effective_account_name<'a>(provider: &str, name: &'a str) -> &'a str {
    let trimmed = name.trim();
    if trimmed.is_empty() && provider == "antigravity-local" {
        "Antigravity"
    } else {
        trimmed
    }
}
fn main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("当前窗口不能修改 AI 账户".into())
    }
}
#[cfg(windows)]
fn crypt(input: &[u8], id: &str, protect: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };
    let input_blob = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_ptr() as *mut u8,
    };
    let entropy = CRYPT_INTEGER_BLOB {
        cbData: id.len() as u32,
        pbData: id.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let ok = unsafe {
        if protect {
            CryptProtectData(
                &input_blob,
                std::ptr::null(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input_blob,
                std::ptr::null_mut(),
                &entropy,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if ok == 0 || output.pbData.is_null() || output.cbData == 0 {
        if !output.pbData.is_null() {
            unsafe { LocalFree(output.pbData.cast()) };
        }
        return Err("密钥加密或解密失败，请检查当前 Windows 用户".into());
    }
    let result =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        if !protect {
            std::ptr::write_bytes(output.pbData, 0, output.cbData as usize);
        }
        LocalFree(output.pbData.cast());
    }
    Ok(result)
}
#[cfg(not(windows))]
fn crypt(_: &[u8], _: &str, _: bool) -> Result<Vec<u8>, String> {
    Err("AI 密钥加密需要 Windows".into())
}
#[tauri::command]
pub fn list_ai_accounts(storage: State<'_, Storage>) -> Result<Vec<AiAccount>, String> {
    let db = storage.0.lock().map_err(|_| "数据暂不可用")?;
    let mut query = db
        .connection
        .prepare("SELECT id,provider,name,pinned FROM ai_accounts ORDER BY rowid")
        .map_err(|_| "读取 AI 账户失败")?;
    let rows = query
        .query_map([], |r| {
            Ok(AiAccount {
                id: r.get(0)?,
                provider: r.get(1)?,
                name: r.get(2)?,
                pinned: r.get(3)?,
            })
        })
        .map_err(|_| "读取 AI 账户失败")?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| "读取 AI 账户失败".into())
}
#[tauri::command]
pub fn add_ai_account(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    provider: String,
    name: String,
    secret: String,
) -> Result<(), String> {
    main_window(&window)?;
    let secret = Zeroizing::new(secret);
    let name = effective_account_name(&provider, &name);
    validate_ai_account(&provider, name, &secret)?;
    let stored_secret = if is_local_cli_provider(&provider) && secret.is_empty() {
        "local"
    } else {
        secret.as_str()
    };
    let id = uuid::Uuid::new_v4().to_string();
    let encrypted = crypt(stored_secret.as_bytes(), &id, true)?;
    let db = storage.0.lock().map_err(|_| "数据暂不可用")?;
    db.connection.execute("INSERT INTO ai_accounts(id,provider,name,secret,pinned) VALUES (?1,?2,?3,?4,CASE WHEN EXISTS(SELECT 1 FROM ai_accounts) THEN 0 ELSE 1 END)",params![id,provider,name,encrypted]).map_err(|_|"保存 AI 账户失败")?;
    Ok(())
}
fn validate_ai_account(provider: &str, name: &str, secret: &str) -> Result<(), String> {
    if endpoint(provider).is_none() || name.is_empty() || name.chars().count() > 40 {
        return Err("请检查服务、名称和密钥".into());
    }
    if is_local_cli_provider(provider) {
        if secret.len() > 4096 || secret.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err("请检查服务、名称和密钥".into());
        }
        return Ok(());
    }
    if secret.is_empty()
        || secret.len() > 4096
        || secret.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("请检查服务、名称和密钥".into());
    }
    if provider == "kimi-local" {
        kimi_credentials(secret)?;
    }
    Ok(())
}

#[tauri::command]
pub fn update_ai_account(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    id: String,
    name: String,
    endpoint: Option<String>,
    secret: Option<String>,
) -> Result<AiAccount, String> {
    main_window(&window)?;
    let db = storage.0.lock().map_err(|_| "数据暂不可用")?;
    update_account(&db.connection, id, name, endpoint, secret)
}

fn update_account(
    conn: &rusqlite::Connection,
    id: String,
    name: String,
    endpoint_override: Option<String>,
    secret: Option<String>,
) -> Result<AiAccount, String> {
    let secret = Zeroizing::new(secret.unwrap_or_default());
    let (provider, pinned): (String, bool) = conn
        .query_row(
            "SELECT provider,pinned FROM ai_accounts WHERE id=?1",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| "读取 AI 账户失败")?
        .ok_or("账户不存在")?;
    let name = effective_account_name(&provider, &name);
    let port = match endpoint_override.as_deref().filter(|s| !s.is_empty()) {
        None => None,
        Some(raw) if provider == "kimi-local" => Some(
            raw.parse::<u16>()
                .ok()
                .filter(|p| *p >= 1024)
                .ok_or("Kimi 端口无效")?,
        ),
        Some(_) => return Err("该服务不支持自定义端点".into()),
    };
    let encrypted = if secret.is_empty() || is_local_cli_provider(&provider) {
        if endpoint(&provider).is_none() || name.is_empty() || name.chars().count() > 40 {
            return Err("请检查服务和名称".into());
        }
        // The Kimi port and token share one DPAPI blob. A rename must leave
        // that blob byte-for-byte intact, even if it cannot be decrypted here.
        if let Some(port) = port {
            let bytes: Vec<u8> = conn
                .query_row("SELECT secret FROM ai_accounts WHERE id=?1", [&id], |r| {
                    r.get(0)
                })
                .map_err(|_| "读取 AI 账户失败")?;
            let saved = Zeroizing::new(crypt(&bytes, &id, false)?);
            if kimi_credentials(std::str::from_utf8(&saved).map_err(|_| "密钥无效")?)?.0 != port
            {
                return Err("修改 Kimi 端口时请同时填写令牌".into());
            }
        }
        None
    } else {
        let saved = match port {
            Some(port) => Zeroizing::new(format!("{port}:{}", secret.as_str())),
            None => secret,
        };
        validate_ai_account(&provider, name, &saved)?;
        Some(crypt(saved.as_bytes(), &id, true)?)
    };
    conn.execute(
        "UPDATE ai_accounts SET name=?1, secret=COALESCE(?2,secret) WHERE id=?3",
        params![name, encrypted, id],
    )
    .map_err(|_| "保存 AI 账户失败")?;
    Ok(AiAccount {
        id,
        provider,
        name: name.into(),
        pinned,
    })
}

#[tauri::command]
pub fn remove_ai_account(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    id: String,
) -> Result<(), String> {
    main_window(&window)?;
    let mut db = storage.0.lock().map_err(|_| "数据暂不可用")?;
    let tx = db.connection.transaction().map_err(|_| "删除账户失败")?;
    let was_pinned = tx
        .query_row(
            "DELETE FROM ai_accounts WHERE id=?1 RETURNING pinned",
            [id],
            |r| r.get::<_, bool>(0),
        )
        .optional()
        .map_err(|_| "删除账户失败")?;
    if was_pinned == Some(true) {
        tx.execute("UPDATE ai_accounts SET pinned=1 WHERE id=(SELECT id FROM ai_accounts ORDER BY rowid LIMIT 1)",[]).map_err(|_|"更新常驻账户失败")?;
    }
    tx.commit().map_err(|_| "删除账户失败")?;
    Ok(())
}
#[tauri::command]
pub fn pin_ai_account(
    window: tauri::WebviewWindow,
    storage: State<'_, Storage>,
    id: Option<String>,
) -> Result<(), String> {
    main_window(&window)?;
    pin_account(&storage, id.as_deref())
}

fn pin_account(storage: &Storage, id: Option<&str>) -> Result<(), String> {
    let id = id.filter(|s| !s.is_empty());
    let mut db = storage.0.lock().map_err(|_| "数据暂不可用")?;
    let tx = db
        .connection
        .transaction()
        .map_err(|_| "更新常驻账户失败")?;
    let exists: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM ai_accounts WHERE id=?1)",
            [&id],
            |r| r.get(0),
        )
        .map_err(|_| "更新常驻账户失败")?;
    if id.is_some() && !exists {
        return Err("账户不存在".into());
    }
    tx.execute("UPDATE ai_accounts SET pinned=(id IS ?1)", [id])
        .map_err(|_| "更新常驻账户失败")?;
    tx.commit().map_err(|_| "更新常驻账户失败")?;
    Ok(())
}
/// Howard Hinnant's civil-to-days algorithm: days since 1970-01-01.
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400) as u64;
    let m = u64::from(month);
    let d = u64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Parses an ISO-8601 UTC timestamp (with optional fractional seconds) into Unix seconds.
/// Ignores empty/invalid strings and epoch placeholders (`<= 86400`).
fn parse_iso8601_utc(raw: &str) -> Option<i64> {
    let text = raw.trim();
    if text.len() < 20 {
        return None;
    }
    let bytes = text.as_bytes();
    if bytes[4] != b'-'
        || bytes[7] != b'-'
        || !matches!(bytes[10], b'T' | b't')
        || bytes[13] != b':'
        || bytes[16] != b':'
    {
        return None;
    }
    let parse_digits = |slice: &str| -> Option<u32> {
        if slice.is_empty() || !slice.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        slice.parse().ok()
    };
    let year = i64::from(parse_digits(&text[0..4])?);
    let month = parse_digits(&text[5..7])?;
    let day = parse_digits(&text[8..10])?;
    let hour = parse_digits(&text[11..13])?;
    let minute = parse_digits(&text[14..16])?;
    let second = parse_digits(&text[17..19])?;
    if !(1..=12).contains(&month)
        || day == 0
        || day > days_in_month(year, month)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }
    let mut rest = &text[19..];
    if let Some(after_dot) = rest.strip_prefix('.') {
        let frac_len = after_dot.bytes().take_while(|b| b.is_ascii_digit()).count();
        if frac_len == 0 {
            return None;
        }
        rest = &after_dot[frac_len..];
    }
    let offset_seconds: i64 = if rest.eq_ignore_ascii_case("z") {
        0
    } else if rest.len() == 6
        && matches!(rest.as_bytes()[0], b'+' | b'-')
        && rest.as_bytes()[3] == b':'
    {
        let off_h = i64::from(parse_digits(&rest[1..3])?);
        let off_m = i64::from(parse_digits(&rest[4..6])?);
        if off_h > 23 || off_m > 59 {
            return None;
        }
        let mag = off_h * 3600 + off_m * 60;
        if rest.as_bytes()[0] == b'-' {
            -mag
        } else {
            mag
        }
    } else {
        return None;
    };
    let days = days_from_civil(year, month, day);
    let epoch = days
        .checked_mul(86_400)?
        .checked_add(i64::from(hour) * 3600 + i64::from(minute) * 60 + i64::from(second))?
        .checked_sub(offset_seconds)?;
    (epoch > 86_400).then_some(epoch)
}

fn parse_quota(provider: &str, data: &serde_json::Value) -> Result<Vec<QuotaItem>, String> {
    let bad = || "服务未返回可识别的额度数据".to_string();
    match provider {
        "antigravity-local" => {
            if data["status"].as_str() != Some("SUCCESS") {
                return Err("Antigravity 未登录或无法查询额度".into());
            }
            let groups = data
                .pointer("/command/data/groups")
                .and_then(|v| v.as_array())
                .ok_or_else(bad)?;
            let mut entries: Vec<((u8, u8), QuotaItem)> = Vec::new();
            for group in groups {
                let raw_group = group["name"].as_str().unwrap_or("").trim();
                let lower_group = raw_group.to_ascii_lowercase();
                let (group_prefix, group_rank) = if lower_group.contains("gemini") {
                    ("Gemini".to_string(), 0u8)
                } else if lower_group.contains("claude") || lower_group.contains("gpt") {
                    ("Claude/GPT".to_string(), 1u8)
                } else {
                    (raw_group.chars().take(16).collect(), 2u8)
                };
                let Some(buckets) = group["buckets"].as_array() else {
                    continue;
                };
                for bucket in buckets {
                    let Some(raw_fraction) = bucket.get("remaining_fraction") else {
                        continue;
                    };
                    if raw_fraction.is_null() {
                        continue;
                    }
                    let fraction = raw_fraction
                        .as_f64()
                        .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
                        .ok_or_else(bad)?;
                    let raw_window = bucket["window"].as_str().unwrap_or("").trim();
                    let lower_window = raw_window.to_ascii_lowercase();
                    let (window_suffix, window_rank) = match lower_window.as_str() {
                        "5h" => ("5 小时".to_string(), 0u8),
                        "weekly" => ("本周".to_string(), 1u8),
                        _ => {
                            let fallback = bucket["name"]
                                .as_str()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or(raw_window);
                            (fallback.chars().take(16).collect(), 2u8)
                        }
                    };
                    let label = match (group_prefix.is_empty(), window_suffix.is_empty()) {
                        (false, false) => format!("{group_prefix} {window_suffix}"),
                        (false, true) => group_prefix.clone(),
                        (true, false) => window_suffix,
                        (true, true) => "周期剩余".to_string(),
                    };
                    let reset_at = bucket["reset_time"].as_str().and_then(parse_iso8601_utc);
                    entries.push((
                        (group_rank, window_rank),
                        QuotaItem {
                            label,
                            value: format!("{:.0}%", fraction * 100.0),
                            reset_at,
                        },
                    ));
                }
            }
            if entries.is_empty() {
                return Err(bad());
            }
            entries.sort_by_key(|(rank, _)| *rank);
            Ok(entries.into_iter().map(|(_, item)| item).collect())
        }
        "kimi-local" => {
            if data["code"].as_i64() != Some(0)
                || data.pointer("/data/kind").and_then(|v| v.as_str()) != Some("ok")
            {
                return Err("Kimi Code 未登录或额度查询失败".into());
            }
            let mut result = Vec::new();
            for (key, label) in [
                ("limit5h", "5 小时剩余"),
                ("limit7d", "7 天剩余"),
                ("monthTotal", "本月剩余"),
                ("monthCode", "本月编码剩余"),
            ] {
                if let Some(used) = data
                    .pointer(&format!("/data/quota/usages/{key}/usedRatio"))
                    .and_then(|v| v.as_f64())
                    .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
                {
                    result.push(QuotaItem {
                        label: label.into(),
                        value: format!("{:.0}%", (1.0 - used) * 100.0),
                        reset_at: None,
                    });
                }
            }
            if result.is_empty() {
                Err(bad())
            } else {
                Ok(result)
            }
        }
        "codex-local" => {
            let rate = data
                .pointer("/result/rateLimits")
                .filter(|v| v.is_object())
                .ok_or_else(bad)?;
            let mut result = Vec::new();
            for key in ["primary", "secondary"] {
                let window = &rate[key];
                let Some(used) = window["usedPercent"]
                    .as_f64()
                    .filter(|v| v.is_finite() && (0.0..=100.0).contains(v))
                else {
                    continue;
                };
                let label = match window["windowDurationMins"].as_u64() {
                    Some(300) => "5 小时剩余".to_string(),
                    Some(10080) => "7 天剩余".to_string(),
                    Some(n) if n > 0 && n % 1440 == 0 => format!("{} 天剩余", n / 1440),
                    Some(n) if n > 0 && n % 60 == 0 => format!("{} 小时剩余", n / 60),
                    Some(n) if n > 0 => format!("{n} 分钟剩余"),
                    _ => "周期剩余".to_string(),
                };
                result.push(QuotaItem {
                    label,
                    value: format!("{:.0}%", 100.0 - used),
                    reset_at: window_reset_at(window),
                });
            }
            if result.is_empty() {
                Err(bad())
            } else {
                Ok(result)
            }
        }
        "deepseek" => {
            let rows = data["balance_infos"].as_array().ok_or_else(bad)?;
            let mut result = Vec::new();
            for row in rows {
                let cur = row["currency"]
                    .as_str()
                    .filter(|s| *s == "CNY" || *s == "USD");
                let value = row["total_balance"]
                    .as_str()
                    .and_then(|v| v.parse::<f64>().ok())
                    .filter(|v| v.is_finite() && *v >= 0.0);
                if let (Some(cur), Some(value)) = (cur, value) {
                    result.push(QuotaItem {
                        label: format!("{cur} 可用余额"),
                        value: format!("{value:.2}"),
                        reset_at: None,
                    });
                }
            }
            if result.is_empty() {
                Err(bad())
            } else {
                Ok(result)
            }
        }
        "openrouter" => {
            let total = data["data"]["total_credits"]
                .as_f64()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .ok_or_else(bad)?;
            let used = data["data"]["total_usage"]
                .as_f64()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .ok_or_else(bad)?;
            Ok(vec![QuotaItem {
                label: "USD 剩余积分".into(),
                value: format!("{:.2}", total - used),
                reset_at: None,
            }])
        }
        "minimax-cn" | "minimax-global" => {
            if data["base_resp"]["status_code"].as_i64() != Some(0) {
                return Err("MiniMax 密钥无效或套餐查询失败".into());
            }
            let rows = data["model_remains"].as_array().ok_or_else(bad)?;
            let row = rows
                .iter()
                .find(|row| row["model_name"].as_str() == Some("general"))
                .ok_or_else(bad)?;
            // Some plans report 100% for an unprovisioned 0/0 bucket; do not
            // present that as confirmed available quota.
            if row["current_interval_status"].as_i64() == Some(3)
                && row["current_weekly_status"].as_i64() == Some(3)
                && row["current_interval_total_count"].as_f64() == Some(0.0)
                && row["current_weekly_total_count"].as_f64() == Some(0.0)
            {
                return Err("MiniMax 未确认可用额度".into());
            }
            let mut result = Vec::new();
            for (key, label) in [
                ("current_interval_remaining_percent", "5 小时剩余"),
                ("current_weekly_remaining_percent", "本周剩余"),
            ] {
                if let Some(value) = row[key]
                    .as_f64()
                    .filter(|v| v.is_finite() && (0.0..=100.0).contains(v))
                {
                    result.push(QuotaItem {
                        label: label.into(),
                        value: format!("{value:.0}%"),
                        reset_at: None,
                    });
                }
            }
            if result.is_empty() {
                Err(bad())
            } else {
                Ok(result)
            }
        }
        _ => Err("不支持的 AI 服务".into()),
    }
}

#[cfg(windows)]
fn codex_installations(local_app_data: &std::path::Path) -> Vec<std::path::PathBuf> {
    let bin = local_app_data.join("OpenAI").join("Codex").join("bin");
    let mut candidates: Vec<_> = std::fs::read_dir(bin)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| {
            (
                entry.metadata().and_then(|m| m.modified()).ok(),
                entry.path().join("codex.exe"),
            )
        })
        .filter(|(_, path)| path.is_file())
        .collect();
    candidates.sort_by_key(|entry| std::cmp::Reverse(entry.0));
    let mut paths: Vec<_> = candidates.into_iter().map(|(_, path)| path).collect();
    let alias = local_app_data
        .join("Microsoft")
        .join("WindowsApps")
        .join("codex.exe");
    if alias.is_file() {
        paths.push(alias);
    }
    paths
}

fn kimi_credentials(saved: &str) -> Result<(u16, &str), String> {
    let (port, token) = saved.split_once(':').ok_or("Kimi 连接配置无效")?;
    let port = port
        .parse::<u16>()
        .ok()
        .filter(|p| *p >= 1024)
        .ok_or("Kimi 端口无效")?;
    if token.is_empty() {
        return Err("Kimi 令牌无效".into());
    }
    Ok((port, token))
}

fn cli_on_path(
    name: &str,
    path: &std::ffi::OsStr,
    cwd: &std::path::Path,
) -> Vec<std::path::PathBuf> {
    let Ok(cwd) = cwd.canonicalize() else {
        return Vec::new();
    };
    let file_name = if cfg!(windows) && !name.ends_with(".exe") {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    std::env::split_paths(path)
        .filter(|dir| dir.is_absolute())
        .filter_map(|dir| dir.canonicalize().ok())
        .filter(|dir| dir != &cwd)
        .map(|dir| dir.join(&file_name))
        .filter(|exe| exe.is_file())
        .collect()
}

fn codex_on_path(path: &std::ffi::OsStr, cwd: &std::path::Path) -> Vec<std::path::PathBuf> {
    cli_on_path("codex", path, cwd)
}

#[cfg(windows)]
fn agy_installations(
    local_app_data: Option<&std::path::Path>,
    user_profile: Option<&std::path::Path>,
) -> Vec<std::path::PathBuf> {
    let mut candidates = Vec::new();
    if let Some(local) = local_app_data.filter(|p| p.is_absolute()) {
        candidates.push(local.join("agy").join("bin").join("agy.exe"));
        candidates.push(
            local
                .join("Programs")
                .join("Antigravity")
                .join("bin")
                .join("agy.exe"),
        );
    }
    if let Some(home) = user_profile.filter(|p| p.is_absolute()) {
        candidates.push(home.join(".local").join("bin").join("agy.exe"));
    }
    candidates.into_iter().filter(|p| p.is_file()).collect()
}

fn read_local_antigravity() -> Result<Vec<QuotaItem>, String> {
    use std::process::{Command, Stdio};
    let mut executables = Vec::new();
    #[cfg(windows)]
    {
        let local = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from);
        let home = std::env::var_os("USERPROFILE").map(std::path::PathBuf::from);
        executables.extend(agy_installations(local.as_deref(), home.as_deref()));
    }
    if let (Some(path), Ok(cwd)) = (std::env::var_os("PATH"), std::env::current_dir()) {
        executables.extend(cli_on_path("agy", &path, &cwd));
    }
    let mut child = executables
        .into_iter()
        .find_map(|executable| {
            let mut command = Command::new(executable);
            command
                .args(["usage", "--json"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            command.spawn().ok()
        })
        .ok_or("无法启动 Antigravity CLI，请检查安装及登录状态")?;
    let result = (|| {
        let mut stdout = child.stdout.take().ok_or("无法启动 Antigravity 额度查询")?;
        let stderr = child.stderr.take();
        if let Some(mut err) = stderr {
            std::thread::spawn(move || {
                let mut sink = Vec::new();
                let _ = err.by_ref().take(65_536).read_to_end(&mut sink);
            });
        }
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut raw = Vec::new();
            let res = stdout
                .by_ref()
                .take(1_048_577)
                .read_to_end(&mut raw)
                .map(|_| raw);
            let _ = sender.send(res);
        });
        let deadline = std::time::Instant::now() + Duration::from_secs(12);
        let raw = match receiver.recv_timeout(Duration::from_secs(12)) {
            Ok(Ok(bytes)) => bytes,
            Ok(Err(_)) => return Err("读取 Antigravity 额度失败".to_string()),
            Err(_) => return Err("Antigravity 额度查询超时或不可用".to_string()),
        };
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => {
                    if std::time::Instant::now() >= deadline {
                        return Err("Antigravity 额度查询超时或不可用".to_string());
                    }
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(_) => return Err("Antigravity 额度查询失败".to_string()),
            }
        };
        if raw.len() > 1_048_576 {
            return Err("Antigravity 额度响应过大".to_string());
        }
        if !status.success() {
            return Err("Antigravity 未登录或无法查询额度".to_string());
        }
        let value: serde_json::Value =
            serde_json::from_slice(&raw).map_err(|_| "Antigravity 额度响应格式错误".to_string())?;
        parse_quota("antigravity-local", &value)
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}

fn read_local_codex() -> Result<Vec<QuotaItem>, String> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};
    let mut executables = Vec::new();
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from)
        && local.is_absolute()
    {
        executables.extend(codex_installations(&local));
    }
    if let (Some(path), Ok(cwd)) = (std::env::var_os("PATH"), std::env::current_dir()) {
        executables.extend(codex_on_path(&path, &cwd));
    }
    let mut child = executables
        .into_iter()
        .find_map(|executable| {
            let mut command = Command::new(executable);
            command
                .args(["app-server", "--listen", "stdio://"])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            command.spawn().ok()
        })
        .ok_or("无法启动 Codex CLI，请检查安装及登录状态")?;
    let result = (|| {
        let mut input = child.stdin.take().ok_or("无法启动 Codex 额度查询")?;
        let output = child.stdout.take().ok_or("无法启动 Codex 额度查询")?;
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || {
            for line in BufReader::new(output.take(1_048_576)).lines() {
                let Ok(line) = line else { break };
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&line)
                    && value["id"].as_i64() == Some(3)
                {
                    let _ = sender.send(value);
                    return;
                }
            }
        });
        input.write_all(b"{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"dynamic_island\",\"title\":\"Dynamic Island\",\"version\":\"0.1.0\"}}}\n{\"method\":\"initialized\"}\n{\"id\":3,\"method\":\"account/rateLimits/read\"}\n").map_err(|_|"无法连接 Codex CLI")?;
        input.flush().map_err(|_| "无法连接 Codex CLI")?;
        let value = receiver
            .recv_timeout(Duration::from_secs(12))
            .map_err(|_| "Codex 额度查询超时或不可用")?;
        if value.get("error").is_some() {
            return Err("Codex 未登录或无法查询额度".to_string());
        }
        parse_quota("codex-local", &value)
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}
fn query_account(storage: &Storage, id: &str) -> Result<AiQuota, String> {
    let (account, encrypted) = {
        let db = storage.0.lock().map_err(|_| "数据暂不可用")?;
        db.connection
            .query_row(
                "SELECT id,provider,name,pinned,secret FROM ai_accounts WHERE id=?1",
                [id],
                |r| {
                    Ok((
                        AiAccount {
                            id: r.get(0)?,
                            provider: r.get(1)?,
                            name: r.get(2)?,
                            pinned: r.get(3)?,
                        },
                        r.get::<_, Vec<u8>>(4)?,
                    ))
                },
            )
            .optional()
            .map_err(|_| "读取 AI 账户失败")?
            .ok_or("账户不存在")?
    };
    if account.provider == "codex-local" {
        let items = read_local_codex()?;
        return Ok(AiQuota {
            id: account.id,
            name: account.name,
            provider: account.provider,
            items,
        });
    }
    if account.provider == "antigravity-local" {
        let items = read_local_antigravity()?;
        return Ok(AiQuota {
            id: account.id,
            name: account.name,
            provider: account.provider,
            items,
        });
    }
    let url = endpoint(&account.provider).ok_or("不支持的 AI 服务")?;
    let bytes = Zeroizing::new(crypt(&encrypted, &account.id, false)?);
    let saved = std::str::from_utf8(&bytes).map_err(|_| "密钥无效")?;
    let (url, token) = if account.provider == "kimi-local" {
        let (port, token) = kimi_credentials(saved)?;
        (format!("http://127.0.0.1:{port}/api/v1/oauth/usage"), token)
    } else {
        (url.to_string(), saved)
    };
    let agent = crate::http::agent()?;
    let auth = Zeroizing::new(format!("Bearer {token}"));
    let response = agent
        .get(&url)
        .timeout(Duration::from_secs(8))
        .set("Authorization", &auth)
        .set("Accept", "application/json")
        .call()
        .map_err(|err| match err {
            ureq::Error::Status(401, _) | ureq::Error::Status(403, _) => "密钥无效或权限不足",
            ureq::Error::Status(429, _) => "查询过于频繁，请稍后重试",
            _ => "连接额度服务失败",
        })?;
    let mut raw = Vec::new();
    response
        .into_reader()
        .take(262145)
        .read_to_end(&mut raw)
        .map_err(|_| "读取额度失败")?;
    if raw.len() > 262144 {
        return Err("额度响应过大".into());
    }
    let data: serde_json::Value = serde_json::from_slice(&raw).map_err(|_| "额度响应格式错误")?;
    let items = parse_quota(&account.provider, &data)?;
    Ok(AiQuota {
        id: account.id,
        name: account.name,
        provider: account.provider,
        items,
    })
}
#[tauri::command]
pub async fn query_ai_quota(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    id: String,
) -> Result<AiQuota, String> {
    if window.label() != "main" && window.label() != "island" {
        return Err("当前窗口不能查询 AI 额度".into());
    }
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        query_account(app.state::<Storage>().inner(), &id)
    })
    .await
    .map_err(|_| "额度查询失败".to_string())?;
    if let Ok(quota) = &result {
        let updated_at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_millis() as u64)
            .unwrap_or(0);
        let _ = handle.emit(
            "ai-quota-updated",
            AiQuotaUpdate {
                id: quota.id.clone(),
                quota: quota.clone(),
                updated_at,
            },
        );
    }
    result
}
#[cfg(test)]
mod tests {
    #[test]
    fn unpin_all_and_preserve_existing_encrypted_credentials() {
        let storage = crate::storage::memory_storage();
        storage.0.lock().unwrap().connection.execute_batch("INSERT INTO ai_accounts VALUES ('a','deepseek','A',X'1234',1),('b','kimi-local','B',X'3456',0)").unwrap();
        for none in [None, Some("")] {
            super::pin_account(&storage, Some("b")).unwrap();
            assert!(super::pin_account(&storage, Some("missing")).is_err());
            super::pin_account(&storage, none).unwrap();
            let db = storage.0.lock().unwrap();
            assert_eq!(
                db.connection
                    .query_row("SELECT sum(pinned) FROM ai_accounts", [], |r| r
                        .get::<_, i32>(0))
                    .unwrap(),
                0
            );
            let account = super::update_account(
                &db.connection,
                "a".into(),
                " renamed ".into(),
                None,
                none.map(String::from),
            )
            .unwrap();
            assert_eq!(account.name, "renamed");
            assert_eq!(
                db.connection
                    .query_row("SELECT secret FROM ai_accounts WHERE id='a'", [], |r| r
                        .get::<_, Vec<u8>>(0))
                    .unwrap(),
                [0x12, 0x34]
            );
            assert!(
                super::update_account(
                    &db.connection,
                    "b".into(),
                    "new".into(),
                    Some("1023".into()),
                    Some("token".into())
                )
                .is_err()
            );
        }
    }

    use super::*;
    use serde_json::json;
    #[test]
    fn kimi_requires_unprivileged_port_and_token() {
        for bad in ["0:x", "1023:x", "65536:x", "1024:"] {
            assert!(kimi_credentials(bad).is_err());
        }
        for valid in ["1024:x", "65535:x"] {
            assert!(kimi_credentials(valid).is_ok());
        }
    }
    #[test]
    fn codex_path_skips_relative_and_current_directory_entries() {
        let root = tempfile::tempdir().unwrap();
        let bin = root.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        for dir in [root.path(), &bin] {
            std::fs::write(
                dir.join(if cfg!(windows) { "codex.exe" } else { "codex" }),
                b"test",
            )
            .unwrap();
        }
        let path = std::env::join_paths([
            std::path::Path::new(""),
            std::path::Path::new("."),
            root.path(),
            &bin,
        ])
        .unwrap();
        let found = codex_on_path(&path, root.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].parent().unwrap(), bin.canonicalize().unwrap());
    }
    #[cfg(windows)]
    #[test]
    fn finds_codex_desktop_install_without_path() {
        let root = tempfile::tempdir().unwrap();
        let bin = root.path().join("OpenAI/Codex/bin");
        std::fs::create_dir_all(bin.join("version-a")).unwrap();
        std::fs::write(bin.join("version-a/codex.exe"), b"test").unwrap();
        std::fs::create_dir_all(bin.join("unrelated")).unwrap();
        let found = codex_installations(root.path());
        assert_eq!(found, vec![bin.join("version-a/codex.exe")]);
    }
    #[test]
    fn codex_windows_are_reported_as_remaining() {
        let items = parse_quota("codex-local", &json!({"result":{"rateLimits":{"primary":{"usedPercent":25,"windowDurationMins":300},"secondary":{"usedPercent":100,"windowDurationMins":10080}}}})).unwrap();
        assert_eq!(items[0].value, "75%");
        assert_eq!(items[1].value, "0%");
        assert_eq!(items[0].reset_at, None);
        assert!(parse_quota("codex-local", &json!({"result":{"rateLimits":null}})).is_err());
    }
    #[test]
    fn codex_reset_stamps_are_normalised_to_seconds() {
        let items = parse_quota(
            "codex-local",
            &json!({"result":{"rateLimits":{
                "primary":{"usedPercent":10,"windowDurationMins":300,"resetsAt":1_900_000_000i64},
                "secondary":{"usedPercent":20,"windowDurationMins":10080,"resetsAt":"1900000000000"}
            }}}),
        )
        .unwrap();
        assert_eq!(items[0].reset_at, Some(1_900_000_000));
        assert_eq!(items[1].reset_at, Some(1_900_000_000));
    }
    #[test]
    fn kimi_local_handles_usage_and_reports_errors() {
        let items = parse_quota("kimi-local", &json!({"code":0,"data":{"kind":"ok","quota":{"usages":{"limit5h":{"usedRatio":0.25},"limit7d":{"usedRatio":1.0}}}}})).unwrap();
        assert_eq!(items[0].value, "75%");
        assert_eq!(items[1].value, "0%");
        assert!(parse_quota("kimi-local", &json!({"data":{"kind":"error"}})).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn kimi_query_reads_encrypted_credentials_and_calls_only_loopback() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut buffer = [0; 4096];
            let n = stream.read(&mut buffer).unwrap();
            let request = String::from_utf8_lossy(&buffer[..n]);
            assert!(request.starts_with("GET /api/v1/oauth/usage "));
            assert!(
                request
                    .to_lowercase()
                    .contains("authorization: bearer test-secret")
            );
            let body = r#"{"code":0,"data":{"kind":"ok","quota":{"usages":{"limit5h":{"usedRatio":0.25}}}}}"#;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        });
        let storage = crate::storage::memory_storage();
        let encrypted = crypt(format!("{port}:test-secret").as_bytes(), "test", true).unwrap();
        assert!(!encrypted.windows(11).any(|w| w == b"test-secret"));
        storage
            .0
            .lock()
            .unwrap()
            .connection
            .execute(
                "INSERT INTO ai_accounts VALUES ('test','kimi-local','test',?1,1)",
                [&encrypted],
            )
            .unwrap();
        let quota = query_account(&storage, "test").unwrap();
        assert_eq!(quota.items[0].value, "75%");
        server.join().unwrap();
    }
    #[test]
    #[ignore = "requires local Codex CLI with a compatible signed-in account"]
    fn live_codex_quota() {
        assert!(!read_local_codex().expect("Codex quota").is_empty());
    }
    #[test]
    #[ignore = "requires local Antigravity CLI (agy) with a signed-in account"]
    fn live_antigravity_quota() {
        let items = read_local_antigravity().expect("Antigravity quota");
        assert!(!items.is_empty());
        for item in &items {
            println!(
                "{}: {} (reset_at={:?})",
                item.label, item.value, item.reset_at
            );
        }
    }
    #[test]
    fn antigravity_parses_groups_orders_windows_and_converts_reset_times() {
        let payload = json!({
            "conversation_id": "",
            "status": "SUCCESS",
            "response": "ok",
            "command": {
                "name": "usage",
                "data": {
                    "groups": [
                        {
                            "name": "Claude and GPT models",
                            "buckets": [
                                {
                                    "id": "3p-weekly",
                                    "name": "Weekly Limit Remaining",
                                    "window": "weekly",
                                    "remaining_fraction": 0.5,
                                    "reset_time": "2026-12-30T06:00:52Z"
                                },
                                {
                                    "id": "3p-5h",
                                    "name": "Five Hour Limit Remaining",
                                    "window": "5h",
                                    "remaining_fraction": 1
                                }
                            ]
                        },
                        {
                            "name": "Gemini Models",
                            "buckets": [
                                {
                                    "id": "gemini-weekly",
                                    "name": "Weekly Limit Remaining",
                                    "window": "weekly",
                                    "remaining_fraction": 0.2663154602050781,
                                    "reset_time": "2026-12-28T05:38:09Z"
                                },
                                {
                                    "id": "gemini-5h",
                                    "name": "Five Hour Limit Remaining",
                                    "window": "5h",
                                    "remaining_fraction": 0.5005633234977722,
                                    "reset_time": "2026-12-26T20:31:45.500Z"
                                }
                            ]
                        }
                    ]
                }
            }
        });
        let items = parse_quota("antigravity-local", &payload).unwrap();
        assert_eq!(items.len(), 4);
        assert_eq!(items[0].label, "Gemini 5 小时");
        assert_eq!(items[0].value, "50%");
        assert_eq!(items[0].reset_at, Some(1_798_317_105));
        assert_eq!(items[1].label, "Gemini 本周");
        assert_eq!(items[1].value, "27%");
        assert_eq!(items[1].reset_at, Some(1_798_436_289));
        assert_eq!(items[2].label, "Claude/GPT 5 小时");
        assert_eq!(items[2].value, "100%");
        assert_eq!(items[2].reset_at, None);
        assert_eq!(items[3].label, "Claude/GPT 本周");
        assert_eq!(items[3].value, "50%");
        assert_eq!(items[3].reset_at, Some(1_798_610_452));
    }
    #[test]
    fn antigravity_rejects_invalid_status_fractions_and_ignores_epoch_placeholder() {
        // Epoch placeholder becomes None
        let epoch_payload = json!({
            "status": "SUCCESS",
            "command": {
                "data": {
                    "groups": [{
                        "name": "Gemini Models",
                        "buckets": [{
                            "window": "5h",
                            "remaining_fraction": 0.8,
                            "reset_time": "1970-01-01T00:00:00Z"
                        }]
                    }]
                }
            }
        });
        let items = parse_quota("antigravity-local", &epoch_payload).unwrap();
        assert_eq!(items[0].value, "80%");
        assert_eq!(items[0].reset_at, None);

        // Non-SUCCESS status rejected
        assert!(parse_quota("antigravity-local", &json!({
            "status": "ERROR",
            "command": {"data": {"groups": [{"name": "Gemini", "buckets": [{"window": "5h", "remaining_fraction": 0.5}]}]}}
        })).is_err());

        // Invalid fractions rejected
        for bad_fraction in [json!(-0.1), json!(1.2), json!("NaN")] {
            assert!(parse_quota("antigravity-local", &json!({
                "status": "SUCCESS",
                "command": {"data": {"groups": [{"name": "Gemini", "buckets": [{"window": "5h", "remaining_fraction": bad_fraction}]}]}}
            })).is_err());
        }

        // Empty groups rejected
        assert!(
            parse_quota(
                "antigravity-local",
                &json!({
                    "status": "SUCCESS",
                    "command": {"data": {"groups": []}}
                })
            )
            .is_err()
        );

        // No-secret validation & default name for antigravity-local
        assert_eq!(
            effective_account_name("antigravity-local", "  "),
            "Antigravity"
        );
        assert!(validate_ai_account("antigravity-local", "Antigravity", "").is_ok());
        assert!(validate_ai_account("antigravity-local", "Antigravity", "local").is_ok());
    }
    #[test]
    fn agy_path_skips_cwd_and_finds_local_installation() {
        let root = tempfile::tempdir().unwrap();
        let bin = root.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let exe_name = if cfg!(windows) { "agy.exe" } else { "agy" };
        for dir in [root.path(), &bin] {
            std::fs::write(dir.join(exe_name), b"test").unwrap();
        }
        let path = std::env::join_paths([
            std::path::Path::new(""),
            std::path::Path::new("."),
            root.path(),
            &bin,
        ])
        .unwrap();
        let found = cli_on_path("agy", &path, root.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].parent().unwrap(), bin.canonicalize().unwrap());

        #[cfg(windows)]
        {
            let local_root = tempfile::tempdir().unwrap();
            let agy_exe = local_root.path().join("agy").join("bin").join("agy.exe");
            std::fs::create_dir_all(agy_exe.parent().unwrap()).unwrap();
            std::fs::write(&agy_exe, b"test").unwrap();
            let installs = agy_installations(Some(local_root.path()), None);
            assert_eq!(installs, vec![agy_exe]);
        }
    }
    #[test]
    fn parses_authoritative_balances_and_rejects_unknown() {
        assert_eq!(
            parse_quota(
                "deepseek",
                &json!({"balance_infos":[{"currency":"CNY","total_balance":"10.20"}]})
            )
            .unwrap()[0]
                .value,
            "10.20"
        );
        assert_eq!(
            parse_quota(
                "openrouter",
                &json!({"data":{"total_credits":10.0,"total_usage":3.5}})
            )
            .unwrap()[0]
                .value,
            "6.50"
        );
        assert!(parse_quota("deepseek", &json!({})).is_err());
        assert!(parse_quota("openrouter", &json!({"data":{"total_credits":10}})).is_err());
    }
    #[test]
    fn minimax_uses_remaining_percent_and_rejects_missing() {
        let items=parse_quota("minimax-cn",&json!({"base_resp":{"status_code":0},"model_remains":[{"model_name":"general","current_interval_remaining_percent":0,"current_weekly_remaining_percent":75}]})).unwrap();
        assert_eq!(items[0].value, "0%");
        assert_eq!(items[1].value, "75%");
        assert!(parse_quota("minimax-cn", &json!({"base_resp":{"status_code":1}})).is_err());
        assert!(parse_quota("minimax-cn", &json!({"base_resp":{"status_code":0},"model_remains":[{"model_name":"general","current_interval_status":3,"current_weekly_status":3,"current_interval_total_count":0,"current_weekly_total_count":0,"current_interval_remaining_percent":100,"current_weekly_remaining_percent":100}]})).is_err());
    }
    #[cfg(windows)]
    #[test]
    fn ciphertext_is_bound_to_id() {
        let cipher = crypt(b"test-key", "one", true).unwrap();
        assert!(!cipher.windows(8).any(|w| w == b"test-key"));
        assert_eq!(crypt(&cipher, "one", false).unwrap(), b"test-key");
        assert!(crypt(&cipher, "other", false).is_err());
    }
}
