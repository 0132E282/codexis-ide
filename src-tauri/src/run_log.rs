//! Nhật ký lượt chat theo ngày: `logs/<yyyy-mm-dd>.log`, mỗi dòng một JSON
//! `{ts, runId, cli, kind, ...}`. Chỉ ghi trường nằm trong danh sách cho phép:
//! tên công cụ và mã lỗi; không bao giờ ghi prompt, câu trả lời, khoá API hay
//! biến môi trường.

use crate::project_data::ProjectData;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const LOGS_DIR: &str = "logs";
const KEEP_DAYS: i64 = 14;
const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_FIELD_CHARS: usize = 64;
const SECONDS_PER_DAY: i64 = 86_400;

/// Điều đáng ghi của một lượt; không mang văn bản tự do.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LogEntry<'a> {
    Start,
    Tool(&'a str),
    Error(&'a str),
    End,
}

pub struct RunLog {
    dir: PathBuf,
    run_id: String,
    cli: String,
}

impl RunLog {
    /// `dir` là kết quả của [`ProjectData::dir`]. Xoá tệp log quá 14 ngày.
    pub fn new(dir: PathBuf, run_id: &str, cli: &str) -> Self {
        let log = Self {
            dir,
            run_id: run_id.to_string(),
            cli: cli.to_string(),
        };

        log.prune(now_seconds());
        log
    }

    /// Ghi một dòng; lỗi ghi bị bỏ qua để không làm hỏng lượt chat.
    pub fn record(&self, entry: &LogEntry<'_>) {
        if let Err(error) = self.try_record(entry, now_seconds()) {
            tracing::warn!(%error, "chat run log line not written");
        }
    }

    fn try_record(&self, entry: &LogEntry<'_>, seconds: i64) -> std::io::Result<()> {
        let line = line_for(&self.run_id, &self.cli, entry, seconds);
        let file = Path::new(LOGS_DIR).join(format!("{}.log", date_of(seconds)));

        ProjectData::append_line(&self.dir, &file, &line, MAX_FILE_BYTES).map(|_| ())
    }

    fn prune(&self, seconds: i64) {
        let oldest = seconds.div_euclid(SECONDS_PER_DAY) - KEEP_DAYS;
        let Ok(entries) = fs::read_dir(self.dir.join(LOGS_DIR)) else {
            return;
        };

        for entry in entries.flatten() {
            let name = entry.file_name();
            let old = name
                .to_str()
                .and_then(|name| name.strip_suffix(".log"))
                .and_then(day_number_of)
                .is_some_and(|day| day < oldest);

            if old {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

/// Dòng JSON của một mục; `runId` và `cli` do app đặt, phần còn lại qua danh sách cho phép.
fn line_for(run_id: &str, cli: &str, entry: &LogEntry<'_>, seconds: i64) -> String {
    let mut line = serde_json::json!({
        "ts": timestamp_of(seconds),
        "runId": run_id,
        "cli": cli,
    });

    match entry {
        LogEntry::Start => line["kind"] = "start".into(),
        LogEntry::End => line["kind"] = "end".into(),
        LogEntry::Tool(name) => {
            line["kind"] = "tool".into();
            line["name"] = safe_field(name, |c| {
                c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | ':' | '.')
            })
            .into();
        }
        LogEntry::Error(message) => {
            line["kind"] = "error".into();
            // * Only the key before `|`: what follows can be CLI text.
            let key = message.split('|').next().unwrap_or_default();

            line["key"] =
                safe_field(key, |c| c.is_ascii_lowercase() || matches!(c, '_' | '.')).into();
        }
    }

    line.to_string()
}

/// `value` nếu mọi ký tự hợp lệ và không quá dài, ngược lại `"other"`.
fn safe_field(value: &str, allowed: impl Fn(char) -> bool) -> &str {
    let valid =
        !value.is_empty() && value.chars().count() <= MAX_FIELD_CHARS && value.chars().all(allowed);

    if valid {
        value
    } else {
        "other"
    }
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(0))
}

/// Ngày (năm, tháng, ngày) theo UTC của số ngày kể từ 1970-01-01.
pub(crate) fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_part = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_part + 2) / 5 + 1;
    let month = if month_part < 10 {
        month_part + 3
    } else {
        month_part - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);

    (year, month, day)
}

/// Số ngày kể từ 1970-01-01 của ngày (năm, tháng, ngày) theo UTC.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = year - i64::from(month <= 2);
    let era = year.div_euclid(400);
    let year_of_era = year.rem_euclid(400);
    let month_part = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * month_part + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;

    era * 146_097 + day_of_era - 719_468
}

fn date_of(seconds: i64) -> String {
    let (year, month, day) = civil_from_days(seconds.div_euclid(SECONDS_PER_DAY));

    format!("{year:04}-{month:02}-{day:02}")
}

fn timestamp_of(seconds: i64) -> String {
    let in_day = seconds.rem_euclid(SECONDS_PER_DAY);

    format!(
        "{}T{:02}:{:02}:{:02}Z",
        date_of(seconds),
        in_day / 3_600,
        in_day % 3_600 / 60,
        in_day % 60
    )
}

/// Số ngày của tên tệp `yyyy-mm-dd`; `None` nếu tên không đúng dạng ngày.
fn day_number_of(date: &str) -> Option<i64> {
    let mut parts = date.split('-');
    let year = parts.next()?.parse().ok()?;
    let month: i64 = parts.next()?.parse().ok()?;
    let day: i64 = parts.next()?.parse().ok()?;

    if parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }

    Some(days_from_civil(year, month, day))
}
