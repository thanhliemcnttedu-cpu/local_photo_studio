; Tùy biến giao diện trình cài đặt hiện đại (Tiếng Việt) cho Local Photo Studio Pro
!macro preInit
  SetCompress auto
!macroend

!macro customHeader
  !ifdef MUI_WELCOMEPAGE_TITLE
    !undef MUI_WELCOMEPAGE_TITLE
  !endif
  !define MUI_WELCOMEPAGE_TITLE "Chào mừng đến với Local Photo Studio Pro"

  !ifdef MUI_WELCOMEPAGE_TEXT
    !undef MUI_WELCOMEPAGE_TEXT
  !endif
  !define MUI_WELCOMEPAGE_TEXT "Trình cài đặt sẽ hướng dẫn bạn cài đặt Local Photo Studio Pro (64-bit) lên máy tính Windows.$\r$\n$\r$\n• Chỉnh màu chuyên nghiệp 100% Offline$\r$\n• HSL, Color Grading, Tone Curve, Preset & XMP$\r$\n• Đóng dấu Watermark & Xuất ảnh hàng loạt$\r$\n$\r$\nNhấn [Tiếp theo] để tiếp tục."

  !ifdef MUI_FINISHPAGE_TITLE
    !undef MUI_FINISHPAGE_TITLE
  !endif
  !define MUI_FINISHPAGE_TITLE "Cài đặt hoàn tất!"

  !ifdef MUI_FINISHPAGE_TEXT
    !undef MUI_FINISHPAGE_TEXT
  !endif
  !define MUI_FINISHPAGE_TEXT "Local Photo Studio Pro đã được cài đặt thành công trên máy tính của bạn.$\r$\n$\r$\nBạn có thể mở ứng dụng ngay từ biểu tượng trên màn hình Desktop hoặc Start Menu."

  !ifdef MUI_FINISHPAGE_RUN_TEXT
    !undef MUI_FINISHPAGE_RUN_TEXT
  !endif
  !define MUI_FINISHPAGE_RUN_TEXT "Khởi chạy Local Photo Studio Pro ngay"

  !ifndef MUI_ABORTWARNING
    !define MUI_ABORTWARNING
  !endif
  !ifdef MUI_ABORTWARNING_TEXT
    !undef MUI_ABORTWARNING_TEXT
  !endif
  !define MUI_ABORTWARNING_TEXT "Bạn có chắc chắn muốn hủy quá trình cài đặt Local Photo Studio Pro?"
!macroend

!macro customInit
  SetAutoClose false
!macroend