// One explicit still, from a unique FiveM game window only. No desktop fallback.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <winrt/Windows.Storage.Streams.h>
#include <algorithm>
#include <cstdio>
#include <fcntl.h>
#include <io.h>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

using namespace winrt;
using namespace winrt::Windows::Graphics::Capture;
using namespace winrt::Windows::Graphics::Imaging;
using namespace winrt::Windows::Storage::Streams;
using winrt::Windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
using winrt::Windows::Graphics::DirectX::DirectXPixelFormat;

struct Target { HWND window; DWORD pid; };

static bool isGame(HWND window, DWORD& pid) {
    if (!IsWindowVisible(window) || GetWindow(window, GW_OWNER)) return false;
    wchar_t title[256]{};
    GetWindowTextW(window, title, 256);
    if (wcsncmp(title, L"FiveM", 5) || !wcsstr(title, L"Cfx.re")) return false;
    GetWindowThreadProcessId(window, &pid);
    handle process{OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid)};
    if (!process) return false;
    wchar_t path[32768];
    DWORD length = ARRAYSIZE(path);
    if (!QueryFullProcessImageNameW(process.get(), 0, path, &length)) return false;
    const auto slash = wcsrchr(path, L'\\');
    if (!slash) return false;
    std::wstring name(slash + 1);
    if (name == L"FiveM_GTAProcess.exe") return true;
    if (name.compare(0, 7, L"FiveM_b") != 0) return false;
    auto end = name.find_first_not_of(L"0123456789", 7);
    return end != std::wstring::npos && end > 7 && name.substr(end) == L"_GTAProcess.exe";
}

static Target selectGame() {
    std::vector<Target> targets;
    EnumWindows([](HWND w, LPARAM context) -> BOOL {
        DWORD pid{};
        if (isGame(w, pid)) reinterpret_cast<std::vector<Target>*>(context)->push_back({w, pid});
        return TRUE;
    }, reinterpret_cast<LPARAM>(&targets));
    if (targets.size() != 1) throw std::runtime_error("Expected exactly one local FiveM game window.");
    if (IsIconic(targets[0].window)) throw std::runtime_error("Restore the minimized FiveM window.");
    return targets[0];
}

static IDirect3DDevice device() {
    com_ptr<ID3D11Device> native;
    check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, native.put(), nullptr, nullptr));
    com_ptr<::IInspectable> wrapped;
    check_hresult(CreateDirect3D11DeviceFromDXGIDevice(native.as<IDXGIDevice>().get(), wrapped.put()));
    return wrapped.as<IDirect3DDevice>();
}

static SoftwareBitmap captureFrame(Target target) {
    auto interop = get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    GraphicsCaptureItem item{nullptr};
    check_hresult(interop->CreateForWindow(target.window, guid_of<GraphicsCaptureItem>(), put_abi(item)));
    auto size = item.Size();
    if (size.Width < 320 || size.Height < 200 || size.Width > 8192 || size.Height > 8192)
        throw std::runtime_error("Invalid FiveM window size.");
    auto pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
        device(), DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size);
    auto session = pool.CreateCaptureSession(item);
    auto ready = std::make_shared<handle>(CreateEventW(nullptr, FALSE, FALSE, nullptr));
    if (!*ready) throw_last_error();
    auto subscription = pool.FrameArrived(auto_revoke, [ready](auto const&, auto const&) {
        SetEvent(ready->get());
    });
    session.StartCapture();
    if (WaitForSingleObject(ready->get(), 3500) != WAIT_OBJECT_0)
        throw std::runtime_error("No FiveM frame. Use windowed or borderless mode.");
    auto frame = pool.TryGetNextFrame();
    if (!frame || frame.ContentSize().Width != size.Width || frame.ContentSize().Height != size.Height)
        throw std::runtime_error("Window size changed. Retry.");
    auto bitmap = SoftwareBitmap::CreateCopyFromSurfaceAsync(frame.Surface(), BitmapAlphaMode::Ignore).get();
    subscription.revoke();
    frame.Close();
    session.Close();
    pool.Close();
    const auto current = selectGame();
    if (current.window != target.window || current.pid != target.pid)
        throw std::runtime_error("FiveM window changed during capture.");
    return bitmap;
}

static std::vector<uint8_t> encode(SoftwareBitmap const& bitmap) {
    InMemoryRandomAccessStream stream;
    auto encoder = BitmapEncoder::CreateAsync(BitmapEncoder::JpegEncoderId(), stream).get();
    encoder.SetSoftwareBitmap(bitmap);
    double scale = std::min({1.0, 1920.0 / bitmap.PixelWidth(), 1080.0 / bitmap.PixelHeight()});
    if (scale < 1) {
        encoder.BitmapTransform().ScaledWidth(static_cast<uint32_t>(scale * bitmap.PixelWidth()));
        encoder.BitmapTransform().ScaledHeight(static_cast<uint32_t>(scale * bitmap.PixelHeight()));
        encoder.BitmapTransform().InterpolationMode(BitmapInterpolationMode::Fant);
    }
    encoder.FlushAsync().get();
    if (!stream.Size() || stream.Size() > 2097152) throw std::runtime_error("Invalid JPEG size.");
    const auto size = static_cast<uint32_t>(stream.Size());
    DataReader reader(stream.GetInputStreamAt(0));
    if (reader.LoadAsync(size).get() != size) throw std::runtime_error("Incomplete frame.");
    std::vector<uint8_t> bytes(size);
    reader.ReadBytes(bytes);
    return bytes;
}

int main() {
    try {
        if (_isatty(_fileno(stdout))) throw std::runtime_error("Use the local Lavender companion.");
        init_apartment(apartment_type::multi_threaded);
        if (!GraphicsCaptureSession::IsSupported()) throw std::runtime_error("Windows Graphics Capture unavailable.");
        auto bytes = encode(captureFrame(selectGame()));
        _setmode(_fileno(stdout), _O_BINARY);
        return fwrite(bytes.data(), 1, bytes.size(), stdout) == bytes.size() ? 0 : 1;
    } catch (hresult_error const& e) {
        fprintf(stderr, "Windows Graphics Capture: %08x\n", static_cast<unsigned>(e.code().value));
    } catch (std::exception const& e) {
        fprintf(stderr, "%s\n", e.what());
    }
    return 1;
}
