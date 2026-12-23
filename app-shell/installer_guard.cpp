// Native Windows Installer callbacks. Never change ACLs or disable rollback.
#define UNICODE
#define _UNICODE
#define _WIN32_MSI 500
#include <windows.h>
#include <msi.h>
#include <msiquery.h>
#include <string>
#define EXPORT extern "C" __declspec(dllexport)

static std::wstring property(MSIHANDLE session, const wchar_t *key) {
    wchar_t value[32768];
    DWORD length = ARRAYSIZE(value);
    if (MsiGetPropertyW(session, key, value, &length) != ERROR_SUCCESS) return {};
    return std::wstring(value, length);
}

static UINT stopUpgrade(MSIHANDLE session, const wchar_t *reason) {
    MSIHANDLE rec = MsiCreateRecord(1);
    MsiRecordSetStringW(rec, 0, L"[1]");
    MsiRecordSetStringW(rec, 1, reason);
    MsiProcessMessage(session, INSTALLMESSAGE_ERROR, rec);
    MsiCloseHandle(rec);
    return ERROR_INSTALL_FAILURE;
}

// AppSearch can be overridden by a different destination. Check the previous
// directory independently, before RemoveExistingProducts starts a transaction.
EXPORT UINT WINAPI CheckPrevious(MSIHANDLE session) {
    const bool zh = property(session, L"FlexLanguage") == L"zh";
    std::wstring folder = property(session, L"FlexPrevious");
    if (folder.empty()) return ERROR_SUCCESS;
    if (folder.back() != L'\\') folder += L'\\';
    for (auto name : {L"Flex Simulator.exe", L"resources\\app\\package.json", L"resources\\python\\python.exe"}) {
        // Open existing files without modifying them. A running image or an
        // ACL denying delete/security changes must stop before any removal.
        HANDLE file = CreateFileW((folder + name).c_str(), DELETE | WRITE_DAC | READ_CONTROL,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING,
            FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
        if (file != INVALID_HANDLE_VALUE) {
            CloseHandle(file);
            continue;
        }
        DWORD err = GetLastError();
        if (err == ERROR_FILE_NOT_FOUND || err == ERROR_PATH_NOT_FOUND) continue;
        return stopUpgrade(session, zh ?
            L"无法安全替换旧版文件。请退出 Flex Simulator，并确认当前账户可以修改旧安装目录中的文件和权限。旧版尚未卸载。" :
            L"Cannot safely replace the previous installation. Close Flex Simulator and check your account's access to the old files and their permissions. The previous app has not been removed.");
    }
    return ERROR_SUCCESS;
}

// Keep the WiX UI level unchanged. Returning 0 delegates ordinary messages
// (including standard wizard navigation, files-in-use and cancel) to MSI.
static LONG failed;
static bool chinese;
EXPORT UINT WINAPI InitializeEmbeddedUI(MSIHANDLE session, LPCWSTR, LPDWORD) {
    InterlockedExchange(&failed, 0);
    chinese = property(session, L"FlexLanguage") == L"zh";
    return ERROR_SUCCESS;
}

EXPORT int WINAPI EmbeddedUIHandler(UINT message, MSIHANDLE record) {
    UINT kind = message & 0xff000000;
    if ((kind == INSTALLMESSAGE_ERROR || kind == INSTALLMESSAGE_WARNING) &&
        MsiRecordGetInteger(record, 1) == 1926) {
        if (InterlockedExchange(&failed, 1) == 0) {
            MessageBoxW(nullptr, chinese ?
                L"Windows 无法设置文件安全权限（1926）。已请求停止安装。请等待 Windows 完成清理，勿删除 Config.Msi。请联系管理员检查安装盘权限。" :
                L"Windows could not set file permissions (1926). Cancellation requested. Let Windows finish cleanup. Do not delete Config.Msi. Ask your administrator to check permissions on the installation drive.",
                L"Flex Simulator (1926)", MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
        }
        return IDCANCEL;
    }
    // Some MSI errors only accept OK. Request cancellation again on the next
    // cancellable progress message, without displaying further file prompts.
    if (kind == INSTALLMESSAGE_PROGRESS && InterlockedCompareExchange(&failed, 0, 0))
        return IDCANCEL;
    return 0;
}

EXPORT DWORD WINAPI ShutdownEmbeddedUI() {
    InterlockedExchange(&failed, 0);
    return ERROR_SUCCESS;
}
