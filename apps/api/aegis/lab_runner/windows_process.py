"""Job Object containment for the fixed Windows marker. Loaded only on Windows."""

from ctypes import (
    POINTER,
    Structure,
    WinDLL,
    WinError,
    byref,
    c_longlong,
    c_size_t,
    create_string_buffer,
    create_unicode_buffer,
    get_last_error,
    sizeof,
)
from ctypes.wintypes import BOOL, DWORD, HANDLE, LPCWSTR, LPVOID, LPWSTR, WORD


class BasicLimits(Structure):
    _fields_ = [
        ("process_time", c_longlong),
        ("job_time", c_longlong),
        ("flags", DWORD),
        ("working_set_min", c_size_t),
        ("working_set_max", c_size_t),
        ("active", DWORD),
        ("affinity", c_size_t),
        ("priority", DWORD),
        ("scheduling", DWORD),
    ]


class ExtendedLimits(Structure):
    _fields_ = [
        ("basic", BasicLimits),
        ("io", c_longlong * 6),
        ("memory", c_size_t * 4),
    ]


class StartupInfo(Structure):
    _fields_ = [
        ("size", DWORD),
        ("reserved", LPWSTR),
        ("desktop", LPWSTR),
        ("title", LPWSTR),
        ("position_and_flags", DWORD * 8),
        ("show_window", WORD),
        ("reserved_size", WORD),
        ("reserved_bytes", LPVOID),
        ("standard_handles", HANDLE * 3),
    ]


class ExtendedStartupInfo(Structure):
    _fields_ = [("startup", StartupInfo), ("attributes", LPVOID)]


class ProcessInfo(Structure):
    _fields_ = [("process", HANDLE), ("thread", HANDLE), ("pid", DWORD), ("tid", DWORD)]


def winapi(name, result, *arguments):
    function = getattr(kernel, name)
    function.restype = result
    function.argtypes = arguments
    return function


kernel = WinDLL("kernel32", use_last_error=True)
create_job = winapi("CreateJobObjectW", HANDLE, LPVOID, LPCWSTR)
set_job = winapi("SetInformationJobObject", BOOL, HANDLE, DWORD, LPVOID, DWORD)
initialize_attributes = winapi(
    "InitializeProcThreadAttributeList", BOOL, LPVOID, DWORD, DWORD, POINTER(c_size_t)
)
update_attribute = winapi(
    "UpdateProcThreadAttribute", BOOL, LPVOID, DWORD, c_size_t, LPVOID, c_size_t, LPVOID, LPVOID
)
delete_attributes = winapi("DeleteProcThreadAttributeList", None, LPVOID)
create_process = winapi(
    "CreateProcessW",
    BOOL,
    LPCWSTR,
    LPWSTR,
    LPVOID,
    LPVOID,
    BOOL,
    DWORD,
    LPVOID,
    LPCWSTR,
    POINTER(ExtendedStartupInfo),
    POINTER(ProcessInfo),
)
resume_thread = winapi("ResumeThread", DWORD, HANDLE)
close_handle = winapi("CloseHandle", BOOL, HANDLE)
wait_process = winapi("WaitForSingleObject", DWORD, HANDLE, DWORD)
exit_code = winapi("GetExitCodeProcess", BOOL, HANDLE, POINTER(DWORD))
terminate_job = winapi("TerminateJobObject", BOOL, HANDLE, DWORD)

JOB_KILL_ON_CLOSE = 0x2000
JOB_ACTIVE_PROCESS_LIMIT = 0x8
JOB_EXTENDED_LIMIT_INFORMATION = 9
JOB_LIST_ATTRIBUTE = 0x0002000D
EXTENDED_STARTUPINFO_PRESENT = 0x00080000
CREATE_NO_WINDOW = 0x08000000
CREATE_SUSPENDED = 0x00000004
WAIT_OBJECT_0 = 0
WAIT_TIMEOUT = 258


def checked(result):
    if not result:
        raise WinError(get_last_error())
    return result


class MarkerProcess:
    def __init__(self, executable, directory, marker):
        self.job = checked(create_job(None, None))
        self.info = ProcessInfo()
        try:
            limits = ExtendedLimits()
            limits.basic.flags = JOB_KILL_ON_CLOSE | JOB_ACTIVE_PROCESS_LIMIT
            limits.basic.active = 1
            checked(
                set_job(self.job, JOB_EXTENDED_LIMIT_INFORMATION, byref(limits), sizeof(limits))
            )
            size = c_size_t()
            initialize_attributes(None, 1, 0, byref(size))
            if not size.value:
                raise WinError(get_last_error())
            attributes = create_string_buffer(size.value)
            checked(initialize_attributes(attributes, 1, 0, byref(size)))
            try:
                job_list = (HANDLE * 1)(self.job)
                checked(
                    update_attribute(
                        attributes, 0, JOB_LIST_ATTRIBUTE, job_list, sizeof(job_list), None, None
                    )
                )
                startup = ExtendedStartupInfo()
                startup.startup.size = sizeof(startup)
                startup.attributes = byref_pointer(attributes)
                command_line = create_unicode_buffer(f'"{executable}" {marker}')
                checked(
                    create_process(
                        str(executable),
                        command_line,
                        None,
                        None,
                        False,
                        EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW | CREATE_SUSPENDED,
                        None,
                        str(directory),
                        byref(startup),
                        byref(self.info),
                    )
                )
            finally:
                delete_attributes(attributes)
        except BaseException:
            self.close()
            raise

    def resume(self):
        if resume_thread(self.info.thread) == 0xFFFFFFFF:
            raise WinError(get_last_error())

    def poll(self):
        status = wait_process(self.info.process, 0)
        if status == WAIT_TIMEOUT:
            return None
        if status != WAIT_OBJECT_0:
            raise WinError(get_last_error())
        code = DWORD()
        checked(exit_code(self.info.process, byref(code)))
        return code.value

    def stop(self):
        if self.poll() is not None:
            return
        checked(terminate_job(self.job, 1))
        if wait_process(self.info.process, 1500) != WAIT_OBJECT_0:
            raise TimeoutError("Saída do processo Windows não confirmada.")

    def close(self):
        # Closing the only job handle also kills a process after abnormal exit.
        for handle in (self.job, self.info.thread, self.info.process):
            if handle:
                close_handle(handle)


def byref_pointer(buffer):
    from ctypes import addressof

    return addressof(buffer)
