# ♠ Tiến Lên Miền Nam 13 Lá — Đấu Đôi Online

Web app đánh bài **Tiến Lên Miền Nam 13 lá** cho 2 người chơi online trực tiếp (chạy **100% trên GitHub Pages**, không cần thuê server!), tích hợp **Đặc quyền Nhà Cái** (chỉ duy nhất chủ phòng xem được bài của đối thủ).

## ✨ Tính năng nổi bật

- **Đầy đủ luật Tiến Lên Miền Nam 13 lá**: Rác, Đôi, Sám cô, Sảnh (không chứa 2), 3–4+ Đôi thông, Tứ quý, **Chặt Heo / Chặt Đôi Heo / Chặt Hàng**, **Tới Trắng** (Sảnh rồng, 6 đôi, Tứ quý Heo), báo **Thối Heo**.
- **Chơi Online 2 người không cần server**: Sử dụng WebRTC P2P (PeerJS). Tạo phòng nhận mã 6 ký tự hoặc **Copy Link Mời Nhanh** gửi cho bạn bè là vào thẳng bàn.
- **Đặc quyền Nhà Cái (Host-Only Stealth Peek)**:
  - Trình duyệt của **Chủ phòng (Người tạo phòng)** đóng vai trò máy chủ chia bài và kiểm duyệt luật.
  - Bài của Chủ phòng **KHÔNG BAO GIỜ** được gửi qua mạng sang máy Đối thủ (kể cả đối thủ mở DevTools / Network cũng chỉ thấy số lượng lá còn lại).
  - Riêng Chủ phòng có nút **👁** ở góc trên bên phải (hoặc nhấn phím **`V`** / chạm vào avatar đối thủ) để **lật / ẩn bài đối thủ tức thì**.
  - Màn hình của Đối thủ hoàn toàn bình thường, không có nút soi và không có bất kỳ dấu hiệu nào.
- **Chế độ Chơi Thử Với Máy (Bot)**: Test ngay lập tức mà không cần đợi người thứ 2.
- **Giao diện bàn nỉ Casino + Âm thanh sống động**: Hỗ trợ tốt cả máy tính lẫn điện thoại.

## 🚀 Cách đưa lên GitHub & bật link chơi Online miễn phí (GitHub Pages)

Vì ứng dụng viết bằng HTML/CSS/JS thuần (không cần build), bạn chỉ mất **1 phút** để có link chơi online:

1. Đăng nhập [GitHub](https://github.com) và tạo một repository mới (ví dụ: `tien-len-mien-nam`, chọn **Public**).
2. Tải toàn bộ file trong thư mục dự án lên repo (bằng nút **Add file → Upload files** trên web GitHub, hoặc dùng `git push` nếu đã cài Git):
   - `index.html`, `styles.css`, `README.md`, `engine.js`, `network.js`, `sound.js`, `app.js`
3. Vào **Settings → Pages** của repository:
   - Ở mục **Source**, chọn **Deploy from a branch**.
   - Chọn nhánh **`main`** và thư mục **`/ (root)`** → bấm **Save**.
4. Chờ ~30 giây, GitHub sẽ cấp cho bạn link dạng:
   `https://<tên-github-của-bạn>.github.io/tien-len-mien-nam/`
5. Mở link đó, bấm **Tạo Phòng Mới**, copy link mời gửi cho đối thủ và tận hưởng đặc quyền Nhà Cái!

## 🎮 Phím tắt nhanh

- **`V`**: Bật / tắt soi bài đối thủ (chỉ hoạt động với Chủ phòng)
- **`Enter`**: Đánh bộ bài đang chọn
- **`Esc`**: Bỏ chọn toàn bộ lá bài
