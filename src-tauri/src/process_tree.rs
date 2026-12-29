//! Starts a subprocess so that killing it also ends everything it started.

#[cfg(windows)]
use process_wrap::std::JobObject;
#[cfg(unix)]
use process_wrap::std::ProcessGroup;
use process_wrap::std::{ChildWrapper, CommandWrap};
use std::io;
use std::process::Command;

/// A child whose `kill` reaches its whole process group (a job object on Windows).
pub type TreeChild = Box<dyn ChildWrapper>;

/// Spawns `command` as the leader of its own process tree.
///
/// # Errors
/// Fails when the program cannot be started.
pub fn spawn(command: Command) -> io::Result<TreeChild> {
    let mut wrapped = CommandWrap::from(command);

    #[cfg(unix)]
    wrapped.wrap(ProcessGroup::leader());
    #[cfg(windows)]
    wrapped.wrap(JobObject);

    wrapped.spawn()
}
