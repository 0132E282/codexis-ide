use super::project_files;
use crate::workspace::{Workspace, WorkspaceError};
use serde::Deserialize;
use std::fmt::Write;
use tree_sitter::{Language, Node, Parser};

const MAX_SYMBOLS: usize = 500;
const MAX_SIGNATURE_CHARS: usize = 200;
const MAX_OUTPUT_BYTES: usize = 60_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutlineArguments {
    path: String,
}

#[derive(Debug)]
pub struct Outline {
    language: &'static str,
    truncated: bool,
    has_syntax_errors: bool,
    symbols: Vec<Symbol>,
}

#[derive(Debug)]
struct Symbol {
    name: String,
    kind: &'static str,
    start_line: usize,
    end_line: usize,
    depth: usize,
    signature: String,
}

impl Outline {
    pub fn render(&self) -> String {
        let mut text = self.language.to_string();

        if self.has_syntax_errors {
            text.push_str(" (has syntax errors)");
        }

        text.push('\n');

        for symbol in &self.symbols {
            let _ = write!(
                text,
                "{}-{} {}",
                symbol.start_line,
                symbol.end_line,
                "  ".repeat(symbol.depth)
            );

            if !symbol.signature.contains(&symbol.name) {
                let _ = write!(text, "[{} {}] ", symbol.kind, symbol.name);
            }

            let _ = writeln!(text, "{}", symbol.signature);
        }

        if self.truncated {
            text.push_str("(truncated)\n");
        }

        text
    }
}

fn grammar_of(path: &str) -> Option<(&'static str, Language)> {
    let (_, extension) = path.rsplit_once('.')?;

    Some(match extension.to_ascii_lowercase().as_str() {
        "rs" => ("rust", tree_sitter_rust::LANGUAGE.into()),
        "ts" | "mts" | "cts" => (
            "typescript",
            tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
        ),
        "tsx" => ("tsx", tree_sitter_typescript::LANGUAGE_TSX.into()),
        "js" | "jsx" | "mjs" | "cjs" => ("javascript", tree_sitter_javascript::LANGUAGE.into()),
        _ => return None,
    })
}

pub fn outline(workspace: &Workspace, arguments: OutlineArguments) -> Result<Outline, String> {
    let message = |error: WorkspaceError| error.message().to_string();
    let path = workspace
        .allowed_relative(&arguments.path)
        .map_err(message)?;
    let (language, grammar) =
        grammar_of(&path).ok_or_else(|| "ide_mcp.unsupported_language".to_string())?;
    let scope = project_files::scope_of(workspace, Some(&path)).map_err(message)?;

    if !project_files::files(workspace, scope).any(|file| file == path) {
        return Err("ide_mcp.ignored".to_string());
    }

    let content = workspace.read(&path).map_err(message)?;
    let mut parser = Parser::new();

    parser
        .set_language(&grammar)
        .map_err(|_| "ide_mcp.outline_failed".to_string())?;

    let tree = parser
        .parse(&content, None)
        .ok_or_else(|| "ide_mcp.outline_failed".to_string())?;
    let mut outline = Outline {
        language,
        truncated: false,
        has_syntax_errors: tree.root_node().has_error(),
        symbols: Vec::new(),
    };
    let mut cursor = tree.walk();
    let mut open_ends: Vec<usize> = Vec::new();
    let mut output_bytes = 0;

    loop {
        let node = cursor.node();

        if let Some((name, kind, whole)) = symbol_of(node, &content) {
            while open_ends
                .last()
                .is_some_and(|end| *end <= node.start_byte())
            {
                open_ends.pop();
            }

            let signature = first_line(whole, &content);

            output_bytes += name.len() + signature.len();

            if outline.symbols.len() >= MAX_SYMBOLS || output_bytes > MAX_OUTPUT_BYTES {
                outline.truncated = true;

                return Ok(outline);
            }

            outline.symbols.push(Symbol {
                name,
                kind,
                start_line: whole.start_position().row + 1,
                end_line: whole.end_position().row + 1,
                depth: open_ends.len(),
                signature,
            });
            open_ends.push(node.end_byte());
        }

        if cursor.goto_first_child() {
            continue;
        }

        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                return Ok(outline);
            }
        }
    }
}

fn symbol_of<'tree>(
    node: Node<'tree>,
    content: &str,
) -> Option<(String, &'static str, Node<'tree>)> {
    let kind = match node.kind() {
        "function_item"
        | "function_signature_item"
        | "function_declaration"
        | "generator_function_declaration"
        | "function_signature" => "function",
        "method_definition" | "method_signature" | "abstract_method_signature" => "method",
        "struct_item" => "struct",
        "enum_item" | "enum_declaration" => "enum",
        "union_item" => "union",
        "trait_item" => "trait",
        "impl_item" => "impl",
        "mod_item" | "internal_module" => "module",
        "const_item" => "const",
        "static_item" => "static",
        "type_item" | "type_alias_declaration" => "type",
        "macro_definition" => "macro",
        "class_declaration" | "abstract_class_declaration" => "class",
        "interface_declaration" => "interface",
        "variable_declarator" => return variable_of(node, content),
        "public_field_definition" | "field_definition" => {
            value_kind(node)?;
            "method"
        }
        _ => return None,
    };
    let text = |field: &str| {
        node.child_by_field_name(field)
            .map(|child| first_line(child, content))
    };
    let name = match node.kind() {
        "impl_item" => match text("trait") {
            Some(implemented) => format!("{implemented} for {}", text("type")?),
            None => text("type")?,
        },
        "field_definition" => text("property")?,
        _ => text("name")?,
    };

    Some((name, kind, exported(node)))
}

fn variable_of<'tree>(
    node: Node<'tree>,
    content: &str,
) -> Option<(String, &'static str, Node<'tree>)> {
    let name = node
        .child_by_field_name("name")
        .filter(|name| name.kind() == "identifier")?;
    let declaration = node.parent()?;
    let whole = exported(declaration);
    let kind = match value_kind(node) {
        Some(kind) => kind,
        None if whole
            .parent()
            .is_some_and(|parent| parent.kind() == "program") =>
        {
            if declaration
                .child(0)
                .is_some_and(|word| word.kind() == "const")
            {
                "const"
            } else {
                "variable"
            }
        }
        None => return None,
    };

    Some((first_line(name, content), kind, whole))
}

fn value_kind(node: Node<'_>) -> Option<&'static str> {
    match node.child_by_field_name("value")?.kind() {
        "arrow_function" | "function_expression" | "generator_function" => Some("function"),
        "class" => Some("class"),
        _ => None,
    }
}

fn exported(node: Node<'_>) -> Node<'_> {
    node.parent()
        .filter(|parent| parent.kind() == "export_statement")
        .unwrap_or(node)
}

fn first_line(node: Node<'_>, content: &str) -> String {
    content[node.byte_range()]
        .lines()
        .next()
        .unwrap_or_default()
        .trim()
        .chars()
        .take(MAX_SIGNATURE_CHARS)
        .collect()
}
