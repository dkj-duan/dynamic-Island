//! Verify the owner of a specific window before accessing it. Keeping a
//! limited handle lets us invalidate the cached identity on process exit.
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows::Win32::{
    Foundation::{HANDLE, HWND, WAIT_TIMEOUT},
    System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        QueryFullProcessImageNameW, WaitForSingleObject,
    },
    UI::WindowsAndMessaging::GetWindowThreadProcessId,
};
use windows::core::PWSTR;

pub struct Owner {
    hwnd: usize,
    pub pid: u32,
    process: OwnedHandle,
}

impl Owner {
    pub fn matches(&self, hwnd: HWND) -> bool {
        if self.hwnd != hwnd.0 as usize {
            return false;
        }
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            self.pid == pid
                && WaitForSingleObject(HANDLE(self.process.as_raw_handle()), 0) == WAIT_TIMEOUT
        }
    }

    pub fn verify(hwnd: HWND, executable: &str) -> Option<Self> {
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 {
                return None;
            }
            let handle = OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                false,
                pid,
            )
            .ok()?;
            let process = OwnedHandle::from_raw_handle(handle.0);
            let mut path = [0u16; 1024];
            let mut length = path.len() as u32;
            QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(path.as_mut_ptr()),
                &mut length,
            )
            .ok()?;
            let path = String::from_utf16_lossy(&path[..length as usize]);
            if !path
                .rsplit(['\\', '/'])
                .next()?
                .eq_ignore_ascii_case(executable)
            {
                return None;
            }
            let owner = Self {
                hwnd: hwnd.0 as usize,
                pid,
                process,
            };
            owner.matches(hwnd).then_some(owner)
        }
    }
}

#[derive(Default)]
pub struct OwnerCache(Option<Owner>);

impl OwnerCache {
    pub fn verified_pid(&mut self, hwnd: HWND, executable: &str) -> Option<u32> {
        if !self.0.as_ref().is_some_and(|owner| owner.matches(hwnd)) {
            self.0 = Owner::verify(hwnd, executable);
        }
        self.0.as_ref().map(|owner| owner.pid)
    }
}
