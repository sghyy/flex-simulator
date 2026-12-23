// Compiled into a CI-only MSI copy. Exercise the real UI route without
// deliberately damaging permissions or touching any Config.Msi directory.
#include <windows.h>
#include <msi.h>
#include <msiquery.h>

extern "C" __declspec(dllexport) UINT WINAPI EmitErrors(MSIHANDLE session) {
    for (int i = 0; i < 3; ++i) {
        MSIHANDLE rec = MsiCreateRecord(3);
        MsiRecordSetInteger(rec, 1, 1926);
        MsiRecordSetInteger(rec, 2, ERROR_ACCESS_DENIED);
        MsiRecordSetStringW(rec, 3, i == 0 ? L"first.rbf" : i == 1 ? L"second.rbf" : L"third.rbf");
        int result = MsiProcessMessage(session, INSTALLMESSAGE_ERROR, rec);
        MsiCloseHandle(rec);
        if (result != IDCANCEL) return ERROR_INSTALL_FAILURE;
    }
    return ERROR_INSTALL_USEREXIT;
}
