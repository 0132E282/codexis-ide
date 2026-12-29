use super::ConnectionError;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Auth {
    Browser,
    Token,
    TokenOptional,
    BrowserOrToken,
    OwnClient,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Server {
    pub product: &'static str,
    pub url: &'static str,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Service {
    pub id: &'static str,
    pub name: &'static str,
    pub auth: Auth,
    pub servers: &'static [Server],
}

const fn single(url: &'static str) -> [Server; 1] {
    [Server { product: "", url }]
}

const fn product(product: &'static str, url: &'static str) -> Server {
    Server { product, url }
}

pub const SERVICES: [Service; 9] = [
    Service {
        id: "figma",
        name: "Figma",
        auth: Auth::Browser,
        servers: &single("https://mcp.figma.com/mcp"),
    },
    Service {
        id: "github",
        name: "GitHub",
        auth: Auth::Token,
        servers: &single("https://api.githubcopilot.com/mcp/"),
    },
    Service {
        id: "google",
        name: "Google",
        auth: Auth::OwnClient,
        servers: &[
            product("gmail", "https://gmailmcp.googleapis.com/mcp/v1"),
            product("drive", "https://drivemcp.googleapis.com/mcp/v1"),
            product("calendar", "https://calendarmcp.googleapis.com/mcp/v1"),
            product("docs", "https://docsmcp.googleapis.com/mcp/v1"),
            product("sheets", "https://sheetsmcp.googleapis.com/mcp/v1"),
            product("slides", "https://slidesmcp.googleapis.com/mcp/v1"),
            product("chat", "https://chatmcp.googleapis.com/mcp/v1"),
            product("tasks", "https://tasksmcp.googleapis.com/mcp/v1"),
            product("people", "https://people.googleapis.com/mcp/v1"),
        ],
    },
    Service {
        id: "linear",
        name: "Linear",
        auth: Auth::BrowserOrToken,
        servers: &single("https://mcp.linear.app/mcp"),
    },
    Service {
        id: "sentry",
        name: "Sentry",
        auth: Auth::Browser,
        servers: &single("https://mcp.sentry.dev/mcp"),
    },
    Service {
        id: "notion",
        name: "Notion",
        auth: Auth::Browser,
        servers: &single("https://mcp.notion.com/mcp"),
    },
    Service {
        id: "atlassian",
        name: "Atlassian",
        auth: Auth::Browser,
        servers: &single("https://mcp.atlassian.com/v2/mcp"),
    },
    Service {
        id: "slack",
        name: "Slack",
        auth: Auth::OwnClient,
        servers: &single("https://mcp.slack.com/mcp"),
    },
    Service {
        id: "context7",
        name: "Context7",
        auth: Auth::TokenOptional,
        servers: &single("https://mcp.context7.com/mcp"),
    },
];

pub fn find(id: &str) -> Option<&'static Service> {
    SERVICES.iter().find(|service| service.id == id)
}

impl Service {
    pub fn targets(&self) -> &'static [&'static str] {
        if self.auth == Auth::OwnClient {
            &["claude", "ollama"]
        } else {
            &["claude", "codex", "ollama"]
        }
    }

    pub fn products(&self) -> Vec<&'static str> {
        self.servers
            .iter()
            .map(|server| server.product)
            .filter(|product| !product.is_empty())
            .collect()
    }

    pub fn selected_targets(
        &self,
        requested: &[String],
    ) -> Result<Vec<&'static str>, ConnectionError> {
        let selected: Vec<&'static str> = self
            .targets()
            .iter()
            .copied()
            .filter(|target| requested.iter().any(|name| name == target))
            .collect();

        if requested
            .iter()
            .all(|name| selected.contains(&name.as_str()))
        {
            Ok(selected)
        } else {
            Err(ConnectionError::Unsupported)
        }
    }

    pub fn selected_products(
        &self,
        requested: &[String],
    ) -> Result<Vec<&'static str>, ConnectionError> {
        let available = self.products();
        let selected: Vec<&'static str> = available
            .iter()
            .copied()
            .filter(|product| requested.iter().any(|name| name == product))
            .collect();

        if !available.is_empty() && selected.is_empty() {
            return Err(ConnectionError::Invalid);
        }

        Ok(selected)
    }
}
