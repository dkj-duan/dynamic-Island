//! Idle workers block until their switch changes. Timed waits are also
//! interruptible so shutdown never needs to wait for a polling interval.
use std::{
    sync::{Condvar, Mutex},
    time::Duration,
};

static STOP: Mutex<bool> = Mutex::new(false);
static CHANGED: Condvar = Condvar::new();

pub fn stopping() -> bool {
    *STOP.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn shutdown() {
    *STOP.lock().unwrap_or_else(|e| e.into_inner()) = true;
    CHANGED.notify_all();
}

pub fn changed() {
    // Pair with the predicate check before waiting, even for atomic switches.
    let _guard = STOP.lock().unwrap_or_else(|e| e.into_inner());
    CHANGED.notify_all();
}

pub fn wait_until(enabled: impl Fn() -> bool) -> bool {
    let stop = STOP.lock().unwrap_or_else(|e| e.into_inner());
    let stop = CHANGED
        .wait_while(stop, |stop| !*stop && !enabled())
        .unwrap_or_else(|e| e.into_inner());
    !*stop
}

pub fn sleep(duration: Duration) -> bool {
    sleep_while(duration, || true)
}

pub fn sleep_while(duration: Duration, active: impl Fn() -> bool) -> bool {
    let stop = STOP.lock().unwrap_or_else(|e| e.into_inner());
    let (stop, result) = CHANGED
        .wait_timeout_while(stop, duration, |stop| !*stop && active())
        .unwrap_or_else(|e| e.into_inner());
    !*stop && result.timed_out()
}
