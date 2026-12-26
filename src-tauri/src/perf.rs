//! Windows counters sampled on the existing background status thread.
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::FILETIME,
    NetworkManagement::{
        IpHelper::{FreeMibTable, GetIfTable2, IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL},
        Ndis::IfOperStatusUp,
    },
    System::{
        SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
        Threading::GetSystemTimes,
    },
};

#[derive(Default, Copy, Clone)]
pub struct Performance {
    pub cpu: Option<u8>,
    pub memory: Option<u8>,
    pub down: Option<u64>,
    pub up: Option<u64>,
}

#[derive(Copy, Clone)]
struct Times {
    idle: u64,
    kernel: u64,
    user: u64,
}
type Interfaces = HashMap<u64, (u64, u64)>;
struct Sample {
    at: Instant,
    cpu: Option<Times>,
    network: Option<Interfaces>,
    result: Performance,
}

fn percent(used: u64, total: u64) -> Option<u8> {
    (total > 0 && used <= total)
        .then(|| ((u128::from(used) * 100 + u128::from(total / 2)) / u128::from(total)) as u8)
}

fn cpu_delta(old: Times, new: Times) -> Option<u8> {
    // GetSystemTimes includes idle time in kernel time.
    let total = new
        .kernel
        .checked_sub(old.kernel)?
        .checked_add(new.user.checked_sub(old.user)?)?;
    percent(total.checked_sub(new.idle.checked_sub(old.idle)?)?, total)
}

fn memory_percent(total: u64, available: u64) -> Option<u8> {
    percent(total.checked_sub(available)?, total)
}

fn throughput(old: &Interfaces, new: &Interfaces, elapsed: Duration) -> Option<(u64, u64)> {
    let mut totals = (0u64, 0u64);
    let mut matched = false;
    for (id, &(down, up)) in new {
        let Some(&(prev_down, prev_up)) = old.get(id) else {
            continue;
        };
        let (Some(rx), Some(tx)) = (down.checked_sub(prev_down), up.checked_sub(prev_up)) else {
            continue;
        };
        totals.0 = totals.0.checked_add(rx)?;
        totals.1 = totals.1.checked_add(tx)?;
        matched = true;
    }
    if !matched {
        return None;
    }
    let rate = |count: u64| {
        u64::try_from((u128::from(count) * 1_000_000_000).checked_div(elapsed.as_nanos())?).ok()
    };
    Some((rate(totals.0)?, rate(totals.1)?))
}

fn read_times() -> Option<Times> {
    let (mut idle, mut kernel, mut user) = Default::default();
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).ok()? };
    let ticks = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    Some(Times {
        idle: ticks(idle),
        kernel: ticks(kernel),
        user: ticks(user),
    })
}

fn read_interfaces() -> Option<Interfaces> {
    unsafe {
        let mut table = std::ptr::null_mut();
        if GetIfTable2(&mut table).0 != 0 || table.is_null() {
            return None;
        }
        // Table is a variable-length array owned by IP Helper until FreeMibTable.
        let rows = std::slice::from_raw_parts(
            std::ptr::addr_of!((*table).Table)
                .cast::<windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2>(),
            (*table).NumEntries as usize,
        );
        let counters = rows
            .iter()
            .filter(|row| {
                row.OperStatus == IfOperStatusUp
                    && !matches!(row.Type, IF_TYPE_SOFTWARE_LOOPBACK | IF_TYPE_TUNNEL)
            })
            .map(|row| (row.InterfaceLuid.Value, (row.InOctets, row.OutOctets)))
            .collect();
        FreeMibTable(table.cast());
        Some(counters)
    }
}

pub fn sample() -> Performance {
    static LAST: Mutex<Option<Sample>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|err| err.into_inner());
    let at = Instant::now();
    // A burst of scroll events must not reset the baseline on every tick.
    if let Some(old) = last.as_ref()
        && at.duration_since(old.at) < Duration::from_millis(500)
    {
        return old.result;
    }
    let cpu = read_times();
    let network = read_interfaces();
    let rates = last.as_ref().and_then(|old| {
        throughput(
            old.network.as_ref()?,
            network.as_ref()?,
            at.duration_since(old.at),
        )
    });
    let mut memory = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let result = Performance {
        cpu: last.as_ref().and_then(|old| cpu_delta(old.cpu?, cpu?)),
        memory: unsafe { GlobalMemoryStatusEx(&mut memory) }
            .ok()
            .and_then(|_| memory_percent(memory.ullTotalPhys, memory.ullAvailPhys)),
        down: rates.map(|r| r.0),
        up: rates.map(|r| r.1),
    };
    *last = Some(Sample {
        at,
        cpu,
        network,
        result,
    });
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cpu_includes_idle_in_kernel_and_rejects_bad_samples() {
        let base = Times {
            idle: 5,
            kernel: 20,
            user: 10,
        };
        let end = Times {
            idle: 65,
            kernel: 90,
            user: 40,
        };
        assert_eq!(cpu_delta(base, end), Some(40));
        assert_eq!(cpu_delta(end, base), None);
        assert_eq!(cpu_delta(base, base), None);
        assert_eq!(cpu_delta(base, Times { idle: 500, ..end }), None);
    }
    #[test]
    fn physical_memory_is_bounded_and_rounded() {
        assert_eq!(memory_percent(3, 1), Some(67));
        assert_eq!(memory_percent(u64::MAX, 0), Some(100));
        assert_eq!(memory_percent(10, 10), Some(0));
        assert_eq!(memory_percent(0, 0), None);
        assert_eq!(memory_percent(10, 11), None);
    }
    #[test]
    fn bytes_per_second_skip_new_and_reset_interfaces() {
        let old = Interfaces::from([(1, (100, 200)), (2, (u64::MAX, 500))]);
        let new = Interfaces::from([(1, (300, 250)), (2, (0, 600)), (3, (900, 800))]);
        assert_eq!(
            throughput(&old, &new, Duration::from_millis(500)),
            Some((400, 100))
        );
        assert_eq!(throughput(&old, &new, Duration::ZERO), None);
        assert_eq!(throughput(&new, &old, Duration::from_secs(2)), None);
        assert_eq!(throughput(&old, &old, Duration::from_secs(2)), Some((0, 0)));
    }
}
