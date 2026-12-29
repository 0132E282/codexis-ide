use super::project_files;
use crate::workspace::Workspace;
use grep_matcher::Matcher;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::UTF8;
use grep_searcher::SearcherBuilder;
use serde::Deserialize;
use std::fmt::Write;

const MAX_QUERY_BYTES: usize = 1_000;
const DEFAULT_RESULTS: usize = 100;
pub const MAX_RESULTS: usize = 200;
const MAX_LINE_CHARS: usize = 300;
const LEAD_CHARS: usize = 100;
const MAX_OUTPUT_BYTES: usize = 60_000;
const MAX_SCANNED_FILES: usize = 20_000;
const REGEX_SIZE_LIMIT: usize = 1 << 20;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchArguments {
    query: String,
    #[serde(default)]
    regex: bool,
    #[serde(default)]
    case_sensitive: bool,
    path: Option<String>,
    max_results: Option<usize>,
}

#[derive(Debug)]
pub struct SearchResults {
    truncated: bool,
    matches: Vec<SearchMatch>,
}

#[derive(Debug)]
struct SearchMatch {
    path: String,
    line: u64,
    text: String,
}

impl SearchResults {
    pub fn render(&self) -> String {
        let mut text = String::new();
        let mut path = "";

        for found in &self.matches {
            if found.path != path {
                path = &found.path;
                let _ = writeln!(text, "{path}");
            }

            let _ = writeln!(text, "{}:{}", found.line, found.text);
        }

        if self.matches.is_empty() {
            text.push_str("no matches\n");
        }

        if self.truncated {
            text.push_str("(truncated: narrow the query or path)\n");
        }

        text
    }
}

pub fn search(workspace: &Workspace, arguments: SearchArguments) -> Result<SearchResults, String> {
    if arguments.query.is_empty() || arguments.query.len() > MAX_QUERY_BYTES {
        return Err("ide_mcp.bad_query".to_string());
    }

    let matcher = RegexMatcherBuilder::new()
        .case_insensitive(!arguments.case_sensitive)
        .fixed_strings(!arguments.regex)
        .line_terminator(Some(b'\n'))
        .size_limit(REGEX_SIZE_LIMIT)
        .build(&arguments.query)
        .map_err(|_| "ide_mcp.bad_query".to_string())?;
    let scope = project_files::scope_of(workspace, arguments.path.as_deref())
        .map_err(|error| error.message().to_string())?;
    let limit = arguments
        .max_results
        .unwrap_or(DEFAULT_RESULTS)
        .clamp(1, MAX_RESULTS);
    let mut searcher = SearcherBuilder::new().line_number(true).build();
    let mut results = SearchResults {
        truncated: false,
        matches: Vec::new(),
    };
    let mut output_bytes = 0;

    for (scanned, path) in project_files::files(workspace, scope).enumerate() {
        if scanned >= MAX_SCANNED_FILES {
            results.truncated = true;
        }

        if results.truncated {
            break;
        }

        let Ok(content) = workspace.read(&path) else {
            continue;
        };

        searcher
            .search_slice(
                &matcher,
                content.as_bytes(),
                UTF8(|line, text| {
                    let text = excerpt(&matcher, text.trim_end());

                    output_bytes += path.len() + text.len();

                    if results.matches.len() >= limit || output_bytes > MAX_OUTPUT_BYTES {
                        results.truncated = true;

                        return Ok(false);
                    }

                    results.matches.push(SearchMatch {
                        path: path.clone(),
                        line,
                        text,
                    });

                    Ok(true)
                }),
            )
            .map_err(|_| "ide_mcp.search_failed".to_string())?;
    }

    Ok(results)
}

fn excerpt(matcher: &RegexMatcher, line: &str) -> String {
    let found = matcher
        .find(line.as_bytes())
        .ok()
        .flatten()
        .map_or(0, |found| found.start());
    let before = line
        .char_indices()
        .take_while(|(index, _)| *index < found)
        .count();
    let skipped = if before < MAX_LINE_CHARS - LEAD_CHARS {
        0
    } else {
        before - LEAD_CHARS
    };

    line.chars().skip(skipped).take(MAX_LINE_CHARS).collect()
}
