//! Relay.

use super::observer::TauriTurnObserver;
use super::{turn_environment, TurnRegistry};
use crate::agent::{self, TurnObserver, TurnOptions, TurnRequest};
use crate::background::BackgroundChange;
use crate::cli::CliKind;
use crate::relay::{HopRunner, RelayStop};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Passes a turn's events to the chat while a relay follows it: keeps the answer and the session the relay needs, holds back `Done` (the relay sends one when it ends) and, for an AI the chat is not talking to, also the session, context and plan (they belong to the chat's own AI).
pub(super) struct HopObserver<'a> {
    chat: &'a TauriTurnObserver,
    /// The AI of the chat itself speaks.
    own: bool,
    answer: Mutex<String>,
    session: Mutex<Option<String>>,
    failed: AtomicBool,
}

impl<'a> HopObserver<'a> {
    pub(super) fn new(chat: &'a TauriTurnObserver, own: bool) -> Self {
        Self {
            chat,
            own,
            answer: Mutex::new(String::new()),
            session: Mutex::new(None),
            failed: AtomicBool::new(false),
        }
    }

    pub(super) fn keep_answer(&self, text: &str, separate: bool) {
        if let Ok(mut answer) = self.answer.lock() {
            if separate && !answer.is_empty() {
                answer.push_str("\n\n");
            }

            answer.push_str(text);
        }
    }

    pub(super) fn answer(&self) -> String {
        self.answer
            .lock()
            .map(|answer| answer.clone())
            .unwrap_or_default()
    }

    pub(super) fn session(&self) -> Option<String> {
        self.session.lock().ok().and_then(|session| session.clone())
    }

    pub(super) fn failed(&self) -> bool {
        self.failed.load(Ordering::Relaxed)
    }
}

impl TurnObserver for HopObserver<'_> {
    fn spawned(&self, pid: u32) {
        self.chat.spawned(pid);
    }

    fn background(&self, change: &BackgroundChange) {
        self.chat.background(change);
    }

    fn event(&self, event: agent::Event) {
        match &event {
            agent::Event::Text(text) => self.keep_answer(text, true),
            agent::Event::Delta(text) => self.keep_answer(text, false),
            agent::Event::Session(id) => {
                if let Ok(mut session) = self.session.lock() {
                    *session = Some(id.clone());
                }
            }
            agent::Event::Error(_) | agent::Event::Quota(_) => {
                self.failed.store(true, Ordering::Relaxed)
            }
            // * The relay ends the turn itself (its own `Done`), not at the result of one hop.
            agent::Event::Done(_) | agent::Event::Result(_) | agent::Event::Idle(_) => return,
            _ => {}
        }

        let foreign = matches!(
            event,
            agent::Event::Session(_) | agent::Event::Context(_) | agent::Event::Plan(_)
        );

        if self.own || !foreign {
            self.chat.event(event);
        }
    }
}

/// A relayed hop only uses its own CLI's mode; Claude questions cannot be answered in a hop.
pub(crate) fn mode_for_hop(chat_cli: CliKind, target: CliKind, mode: Option<&str>) -> Option<&str> {
    if chat_cli != target {
        return None;
    }

    if chat_cli == CliKind::Claude {
        match mode {
            Some(agent::PLAN_MODE) => Some(agent::READ_ONLY_PLAN_MODE),
            Some(agent::ASK_MODE) => None,
            other => other,
        }
    } else {
        mode
    }
}

/// Runs the hops of a relayed turn as real CLI turns of the same chat run.
pub(super) struct TauriHopRunner<'a> {
    pub(super) app: &'a AppHandle,
    pub(super) chat: &'a TauriTurnObserver,
    pub(super) run_id: &'a str,
    pub(super) root: &'a Path,
    pub(super) add_dirs: &'a [String],
    pub(super) blocked_dirs: &'a [String],
    pub(super) language: &'a str,
    pub(super) agent_team: bool,
    /// The AI the chat talks to: it keeps its model and its chat session events.
    pub(super) chat_cli: CliKind,
    pub(super) profile: Option<i64>,
    pub(super) model: Option<&'a str>,
    pub(super) mode: Option<&'a str>,
    /// The session each AI has in this relay, so it remembers what it said in an earlier hop.
    pub(super) sessions: HashMap<CliKind, String>,
}

impl HopRunner for TauriHopRunner<'_> {
    fn stopped(&self) -> bool {
        self.app.state::<TurnRegistry>().is_stopped(self.run_id)
    }

    fn run_hop(&mut self, target: CliKind, prompt: &str) -> Option<String> {
        let cli = target.agent()?;
        let own = target == self.chat_cli;
        let profile = if own { self.profile } else { None };
        let environment = match turn_environment(self.app, cli, self.agent_team, profile) {
            Ok(environment) => environment,
            Err(message) => {
                self.chat.event(agent::Event::Error(message));
                return None;
            }
        };
        let observer = HopObserver::new(self.chat, own);

        self.chat
            .event(agent::Event::Speaker(target.name().to_string()));

        TurnRequest {
            cli,
            root: self.root,
            prompt,
            options: TurnOptions {
                session: self.sessions.get(&target).map(String::as_str),
                model: if own { self.model } else { None },
                mode: mode_for_hop(self.chat_cli, target, self.mode),
                add_dirs: self.add_dirs,
                blocked_dirs: self.blocked_dirs,
                fork: false,
            },
            language: self.language,
            environment: &environment,
            responder: None,
        }
        .run(&observer);

        self.app.state::<TurnRegistry>().clear_pid(self.run_id);

        if let Some(session) = observer.session() {
            self.sessions.insert(target, session);
        }

        (!observer.failed() && !self.stopped()).then(|| observer.answer())
    }

    fn notice(&mut self, stop: RelayStop) {
        self.chat.event(agent::Event::Error(stop.key().to_string()));
    }
}
