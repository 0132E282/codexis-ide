//! Lưu plan của từng phiên CLI thành `plans/<session>.json` trong thư mục dự án
//! của app (xem [`crate::project_data`]), để mở lại cuộc chat cũ vẫn thấy plan.

use crate::plans::types::{Plan, StoredPlan};
use crate::project_data::ProjectData;
use std::io;
use std::path::{Path, PathBuf};

const MAX_SESSION_CHARS: usize = 128;

pub struct PlanStore {
    dir: PathBuf,
}

impl PlanStore {
    /// `dir` là kết quả của [`ProjectData::dir`].
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// Gộp `plan` vào plan đã lưu của `session` rồi ghi nguyên tử.
    ///
    /// # Errors
    /// Mã phiên không hợp lệ hoặc không ghi được; nơi gọi bỏ qua lỗi này.
    pub fn record(&self, session: &str, plan: Plan) -> io::Result<()> {
        let file = plan_file(session)?;
        let mut stored = ProjectData::read(&self.dir, &file)
            .and_then(|json| StoredPlan::from_json(&json))
            .unwrap_or_default();

        stored.apply(plan);
        ProjectData::write_atomic(&self.dir, &file, stored.to_json().as_bytes())
    }

    /// JSON của plan đã lưu cho `session`; `None` nếu chưa có, hỏng hoặc mã lạ.
    pub fn load(&self, session: &str) -> Option<String> {
        let file = plan_file(session).ok()?;
        let stored = StoredPlan::from_json(&ProjectData::read(&self.dir, &file)?)?;

        Some(stored.to_json())
    }
}

/// `plans/<session>.json`; mã phiên chỉ gồm chữ, số, `-`, `_` nên không thoát được thư mục.
fn plan_file(session: &str) -> io::Result<PathBuf> {
    let valid = !session.is_empty()
        && session.chars().count() <= MAX_SESSION_CHARS
        && session
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');

    if !valid {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "mã phiên không hợp lệ",
        ));
    }

    Ok(Path::new("plans").join(format!("{session}.json")))
}
