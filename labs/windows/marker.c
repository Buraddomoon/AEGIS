#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string.h>
#include <wchar.h>

/* The supervisor fixes the private working directory. The marker is the only input. */
int wmain(int argc, wchar_t **argv) {
    if (argc != 2 || wcslen(argv[1]) != 42 || wcsncmp(argv[1], L"aegis-", 6) != 0) {
        return 2;
    }
    wchar_t filename[47];
    char payload[43];
    for (int i = 0; i < 42; i++) {
        wchar_t c = argv[1][i];
        if (i >= 6) {
            BOOL separator = i == 14 || i == 19 || i == 24 || i == 29;
            BOOL hex = (c >= L'0' && c <= L'9') || (c >= L'a' && c <= L'f');
            if ((separator && c != L'-') || (!separator && !hex)) {
                return 2;
            }
        }
        filename[i] = c;
        payload[i] = (char)c;
    }
    memcpy(filename + 42, L".txt", 5 * sizeof(wchar_t));
    payload[42] = '\n';
    HANDLE marker = CreateFileW(filename, GENERIC_WRITE, 0, NULL, CREATE_NEW,
                                FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (marker == INVALID_HANDLE_VALUE) {
        return 3;
    }
    DWORD written = 0;
    BOOL ok = WriteFile(marker, payload, sizeof(payload), &written, NULL) &&
              written == sizeof(payload) && FlushFileBuffers(marker);
    CloseHandle(marker);
    return ok ? 0 : 4;
}
