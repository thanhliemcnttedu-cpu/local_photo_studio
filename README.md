# Local Photo Studio Pro (Windows 64-bit)

Phần mềm chỉnh màu ảnh chuyên nghiệp **100% offline** trên Windows, hỗ trợ cân bằng trắng, ánh sáng, tương phản, HSL 8 dải màu, Color Grading 3 vùng, Tone Curve, mặt nạ vùng chọn, áp dụng 9 ảnh mẫu màu gốc tích hợp sẵn, cắt ảnh đơn & hàng loạt (Ngang / Dọc / Vuông), đóng dấu Watermark và xuất ảnh hàng loạt.

## Tải bản cài đặt Windows 64-bit

Tải trực tiếp tại mục [**Releases**](https://github.com/thanhliemcnttedu-cpu/local_photo_studio/releases/latest):

- **Bản cài đặt (Setup NSIS tiếng Việt):** `Local-Photo-Studio-Pro-Setup-1.0.0-x64.exe`
- **Bản chạy ngay (Portable):** `Local-Photo-Studio-Pro-Portable-1.0.0-x64.exe`

## Tính năng chính

- **Phản hồi tức thời khi kéo thanh trượt:** xử lý đồng bộ mượt trên khung xem trước và tự nâng độ nét đầy đủ sau khi dừng kéo.
- **9 ảnh mẫu màu gốc tích hợp sẵn (`src/assets/reference-looks/`):** chép tông màu trực tiếp từ ảnh mẫu chuẩn sang 1 hoặc nhiều ảnh đang chọn với thanh kéo cường độ `20–100%`.
- **Quản lý thư mục ảnh & làm sạch dữ liệu:** hỗ trợ nhập thư mục ảnh (JPG/PNG/BMP/TIFF/CR3), lọc và xóa riêng từng thư mục, nút **Làm sạch dữ liệu** để bắt đầu lượt xử lý mới.
- **Cắt ảnh (Crop) đơn & hàng loạt:** hỗ trợ tỷ lệ tự do, gốc, vuông (`1:1`), ngang (`3:2`, `4:3`, `5:4`, `16:9`), dọc (`2:3`, `3:4`, `4:5`, `9:16`), đảo chiều nhanh và áp dụng cho nhiều ảnh cùng lúc.
- **100% Offline:** toàn bộ ảnh nhập vào, Preset, mẫu đóng dấu và lịch sử chỉnh sửa lưu cục bộ bằng `IndexedDB` và `localStorage`.

## Chạy và đóng gói từ mã nguồn

Yêu cầu: **Node.js 20+** trên Windows 64-bit.

```bash
npm install
npm run dev            # Chạy bản web phát triển
npm run desktop:dev    # Chạy thử cửa sổ Electron
npm run desktop:build  # Đóng gói Setup NSIS + Portable vào thư mục release/
```

## Cấu trúc chính

- `electron/`: tiến trình chính (`main.cjs`, `preload.cjs`) phục vụ `dist/` qua giao thức bảo mật nội bộ `app://studio/`.
- `build/`: biểu tượng ứng dụng (`icon.ico`, `icon.png`), banner & kịch bản cài đặt NSIS tiếng Việt (`installer.nsh`).
- `scripts/build-desktop.mjs`: kịch bản đóng gói Electron + `electron-builder` tối ưu cho Windows.
- `src/`: mã nguồn giao diện React + TypeScript + engine xử lý màu & 9 ảnh mẫu gốc.
