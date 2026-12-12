//! Editing.

use super::{
    format_of, is_plan_name, key_of, plans_folder, read, PlanFormat, PlanStatus, PLANS_FOLDER,
};
use crate::workspace::Workspace;
use serde_json::Value;

/// Deletes a finished plan of `docs/plans/` with what belongs to it: a plan folder `<name>/` goes with its evidence and tests, a loose `<name>.json` / `<name>.md` goes with the file of the other format. Only a plan whose status is `done` is deleted.
pub fn delete(workspace: &Workspace, path: &str) -> Result<(), &'static str> {
    let detail = read(workspace, path)?;

    if detail.summary.status != PlanStatus::Done {
        return Err("plan_docs.not_done");
    }

    let name = path
        .strip_prefix(&format!("{PLANS_FOLDER}/"))
        .ok_or("plan_docs.bad_path")?;
    let (sandbox, folder) = plans_folder(workspace).ok_or("plan_docs.not_found")?;
    let resolve = |relative: &str| sandbox.resolve(&folder.join(relative));
    let failed = |_| "plan_docs.delete_failed";

    match name.split_once('/') {
        // * The folder itself, never a link: `resolve` follows links, so a folder that is one is refused by the name check below.
        Some((directory, _)) => {
            let target = resolve(directory).ok_or("plan_docs.not_found")?;

            if target.parent() != Some(folder.as_path())
                || !target.is_dir()
                || target.file_name().and_then(|value| value.to_str()) != Some(directory)
            {
                return Err("plan_docs.bad_path");
            }

            std::fs::remove_dir_all(&target).map_err(failed)
        }
        None => {
            let key = key_of(name);

            for candidate in [name.to_string(), format!("{key}.json"), format!("{key}.md")] {
                let Some(target) = resolve(&candidate) else {
                    continue;
                };

                if target.parent() == Some(folder.as_path()) && target.is_file() {
                    std::fs::remove_file(&target).map_err(failed)?;
                }
            }

            Ok(())
        }
    }
}

/// The statuses a card can be dropped on, with the word written in the file (each maps back through `PlanStatus::from_word`).
pub(super) fn status_word(status: &str) -> Option<&'static str> {
    match status {
        "draft" => Some("DRAFT"),
        "in_progress" => Some("IN_PROGRESS"),
        "review" => Some("CHO_KIEM_TRA"),
        "done" => Some("DONE"),
        _ => None,
    }
}

/// Changes the status of the plan at `path` (the `path` of a card) to `status` (`draft`, `in_progress`, `review` or `done`): only the status word of the file is rewritten, the rest of the text stays as it was.
pub fn set_status(workspace: &Workspace, path: &str, status: &str) -> Result<(), &'static str> {
    let word = status_word(status).ok_or("plan_docs.bad_status")?;
    let name = path
        .strip_prefix(&format!("{PLANS_FOLDER}/"))
        .filter(|name| is_plan_name(name))
        .filter(|_| crate::workspace::normalise(path).as_deref() == Some(path))
        .ok_or("plan_docs.bad_path")?;
    let format = format_of(name).ok_or("plan_docs.bad_path")?;
    let text = workspace.read(path).map_err(|_| "plan_docs.not_found")?;
    let updated = match format {
        PlanFormat::Json => with_json_status(&text, word),
        PlanFormat::Md => Some(with_markdown_status(&text, word)),
    }
    .ok_or("plan_docs.unreadable")?;

    if updated == text {
        return Ok(());
    }

    workspace
        .write(path, &updated, Some(&crate::workspace::hash(&text)))
        .map(|_| ())
        .map_err(|_| "plan_docs.set_status_failed")
}

/// `text` (a JSON plan) with its status word replaced; the key is looked for where `parse_json` reads it (top level, `content`, `content.meta`). A plan without one gets the key as its first field. None when the text is not a JSON object.
pub(super) fn with_json_status(text: &str, word: &str) -> Option<String> {
    let root: Value = serde_json::from_str(text).ok()?;
    let object = root.as_object()?;
    let has_status = |value: &Value| value.get("status").is_some_and(Value::is_string);
    let path: &[&str] = if has_status(&root) {
        &["status"]
    } else if object.get("content").is_some_and(has_status) {
        &["content", "status"]
    } else if object
        .get("content")
        .and_then(|content| content.get("meta"))
        .is_some_and(has_status)
    {
        &["content", "meta", "status"]
    } else {
        let open = text.find('{')? + 1;
        let indent = text[open..]
            .trim_start_matches(['\r', '\n'])
            .chars()
            .take_while(|character| *character == ' ' || *character == '\t')
            .collect::<String>();
        let separator = if object.is_empty() { "" } else { "," };
        let line = if indent.is_empty() {
            format!("\"status\": \"{word}\"{separator}")
        } else {
            format!("\n{indent}\"status\": \"{word}\"{separator}")
        };

        return Some(format!("{}{line}{}", &text[..open], &text[open..]));
    };
    let (start, end) = JsonScanner::new(text).string_value_span(path)?;

    Some(format!("{}\"{word}\"{}", &text[..start], &text[end..]))
}

/// Walks valid JSON text to find where the string value of a key path sits, without parsing it into a map (that would reorder the keys).
pub(super) struct JsonScanner<'a> {
    text: &'a str,
    bytes: &'a [u8],
    position: usize,
}

impl<'a> JsonScanner<'a> {
    pub(super) fn new(text: &'a str) -> Self {
        Self {
            text,
            bytes: text.as_bytes(),
            position: 0,
        }
    }

    pub(super) fn skip_whitespace(&mut self) {
        while self
            .bytes
            .get(self.position)
            .is_some_and(u8::is_ascii_whitespace)
        {
            self.position += 1;
        }
    }

    /// Skips one string, returning its start and end (after the closing quote).
    pub(super) fn skip_string(&mut self) -> Option<(usize, usize)> {
        let start = self.position;

        if self.bytes.get(start) != Some(&b'"') {
            return None;
        }

        self.position += 1;

        while let Some(&byte) = self.bytes.get(self.position) {
            self.position += 1;

            match byte {
                b'\\' => self.position += 1,
                b'"' => return Some((start, self.position)),
                _ => {}
            }
        }

        None
    }

    /// Skips one value of any kind.
    pub(super) fn skip_value(&mut self) -> Option<()> {
        self.skip_whitespace();

        match *self.bytes.get(self.position)? {
            b'"' => self.skip_string().map(|_| ()),
            b'{' | b'[' => {
                let mut depth = 0usize;

                while let Some(&byte) = self.bytes.get(self.position) {
                    match byte {
                        b'"' => {
                            self.skip_string()?;

                            continue;
                        }
                        b'{' | b'[' => depth += 1,
                        b'}' | b']' => depth -= 1,
                        _ => {}
                    }

                    self.position += 1;

                    if depth == 0 {
                        return Some(());
                    }
                }

                None
            }
            _ => {
                while self
                    .bytes
                    .get(self.position)
                    .is_some_and(|byte| !matches!(byte, b',' | b'}' | b']'))
                {
                    self.position += 1;
                }

                Some(())
            }
        }
    }

    /// Start and end of the string value found by following `path` from the object at the current position.
    pub(super) fn string_value_span(&mut self, path: &[&str]) -> Option<(usize, usize)> {
        let (key, rest) = path.split_first()?;

        self.skip_whitespace();

        if self.bytes.get(self.position) != Some(&b'{') {
            return None;
        }

        self.position += 1;

        loop {
            self.skip_whitespace();

            if self.bytes.get(self.position) != Some(&b'"') {
                return None;
            }

            let (start, end) = self.skip_string()?;
            let name = serde_json::from_str::<String>(&self.text[start..end]).ok()?;

            self.skip_whitespace();

            if self.bytes.get(self.position) != Some(&b':') {
                return None;
            }

            self.position += 1;
            self.skip_whitespace();

            if name == *key {
                return if rest.is_empty() {
                    self.skip_string()
                } else {
                    self.string_value_span(rest)
                };
            }

            self.skip_value()?;
            self.skip_whitespace();

            if self.bytes.get(self.position) == Some(&b',') {
                self.position += 1;
            } else {
                return None;
            }
        }
    }
}

/// `text` (a Markdown plan) with the `status:` line of its front matter set to `word`; a plan without the line gets one, a plan without front matter gets a front matter.
pub(super) fn with_markdown_status(text: &str, word: &str) -> String {
    let bom = if text.starts_with('\u{feff}') {
        "\u{feff}"
    } else {
        ""
    };
    let body = text.strip_prefix('\u{feff}').unwrap_or(text);
    let newline = if body.contains("\r\n") { "\r\n" } else { "\n" };
    let opening = format!("---{newline}");

    let Some(rest) = body.strip_prefix(&opening) else {
        return format!("{bom}---{newline}status: {word}{newline}---{newline}{newline}{body}");
    };
    let mut offset = 0;

    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim();

        if trimmed == "---" {
            // * No `status:` line before the closing one: it goes in just above it.
            return format!(
                "{bom}{opening}{}status: {word}{newline}{}",
                &rest[..offset],
                &rest[offset..]
            );
        }

        if line.trim_start().starts_with("status:") {
            let ending = &line[line.trim_end_matches(['\r', '\n']).len()..];
            let indent = &line[..line.len() - line.trim_start().len()];

            return format!(
                "{bom}{opening}{}{indent}status: {word}{ending}{}",
                &rest[..offset],
                &rest[offset + line.len()..]
            );
        }

        offset += line.len();
    }

    // * No closing line: it was not front matter after all.
    format!("{bom}---{newline}status: {word}{newline}---{newline}{newline}{body}")
}
