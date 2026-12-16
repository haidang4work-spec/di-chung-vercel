# Đi Chung trên Vercel

Ứng dụng ghi chi tiêu chung cho chuyến đi: ai trả thì ghi lại, app tự tính ai cần chuyển cho ai bao nhiêu.

**Tính năng chính**

- Tạo chuyến, thêm thành viên (dán nhiều tên một lúc), gửi **link mời** cho cả nhóm — không cần đăng ký tài khoản.
- Nhập tiền nhanh kiểu Việt Nam: `150k`, `1tr2`, `2,5tr`, `150.000`, cộng dồn `50k+30k`.
- Chia đều, chia theo phần (VD: người lớn 2 phần, trẻ em 1 phần) hoặc theo số tiền cụ thể — luôn khớp tổng tới từng đồng.
- Tự đoán nhóm chi tiêu (ăn uống, di chuyển, chỗ ở…) từ nội dung.
- Tab **Cân bằng**: số dư từng người và cách thanh toán ít lượt chuyển nhất; bấm **Đã trả** để ghi nhận; **Sao chép** tóm tắt để dán vào nhóm chat.
- Chọn “Đây là tôi” để thấy ngay bạn đang nợ hay được nhận lại bao nhiêu.
- Tự đồng bộ giữa các máy sau vài giây, báo trạng thái *Đã đồng bộ / Đang lưu / Mất kết nối*.
- Xoá có **Hoàn tác**, xuất bảng **CSV** (mở bằng Excel/Google Sheets), hỗ trợ nhiều loại tiền, giao diện sáng/tối, tối ưu cho điện thoại.

Bạn cần tài khoản GitHub và Vercel. Có thể làm toàn bộ các bước dưới đây trong trình duyệt. Bạn không cần cài phần mềm hay sửa code.

## 1. Đưa mã nguồn lên GitHub

> Nếu repo của bạn đã có đủ các thư mục `api`, `lib`, `public`, `scripts` thì bỏ qua bước này. **Lưu ý:** khi kéo thả trên GitHub, phải kéo cả các thư mục chứ không chỉ các file lẻ — thiếu thư mục thì Vercel sẽ deploy lỗi.

1. Giải nén `di-chung-vercel.zip`.
2. Vào [GitHub New Repository](https://github.com/new), đặt tên `di-chung-vercel`, chọn **Private**, rồi chọn **Create repository**.
3. Trên màn hình repo mới, bấm **uploading an existing file**. Nếu repo đã có tệp, chọn **Add file → Upload files**.
4. Mở thư mục `di-chung-vercel` vừa giải nén. Kéo **các file và thư mục bên trong** lên trang tải file của GitHub. Bạn sẽ thấy `vercel.json`, `package.json` và các thư mục `api`, `lib`, `public`, `scripts` ở ngay trang chính của repo.
5. Chọn **Commit changes** để lưu.

## 2. Tạo dự án Vercel

1. Đăng nhập [Vercel](https://vercel.com/) bằng GitHub rồi chọn **Add New → Project**.
2. Tìm repo `di-chung-vercel`, chọn **Import**. Nếu chưa thấy, dùng **Adjust GitHub App Permissions** để cho Vercel truy cập repo đó.
3. Để nguyên cấu hình và chọn **Deploy**. Vercel đọc cấu hình từ file đã có sẵn.
4. Sau bước này trang có thể hiện giao diện. Tiếp tục bước 3 để lưu được chuyến đi.

## 3. Kết nối chỗ lưu chi tiêu

1. Trong dự án Vercel vừa tạo, mở **Storage**. Chọn **Create Database**, tìm **Neon** trong **Marketplace** và chọn gói phù hợp.
2. Tạo cơ sở dữ liệu và chọn **Connect Project** nếu Vercel hỏi. Chọn dự án `di-chung-vercel` và môi trường **Production**. Tích hợp Neon tự thêm thông tin kết nối `DATABASE_URL` vào Vercel.
3. Mở **Deployments**, tìm bản **Production** mới nhất, bấm nút **… → Redeploy** rồi xác nhận. App sẽ tự chuẩn bị bảng lưu chi tiêu trong lần deploy này. Bạn không cần chạy câu lệnh SQL.
4. Nếu app vẫn báo chưa kết nối, mở **Settings → Environment Variables** trong dự án và kiểm tra có mục `DATABASE_URL` cho **Production**. Nếu bạn vừa thêm hoặc đổi biến, chọn **Redeploy** lại. Giữ giá trị biến này riêng tư.

## 4. Lấy link để gửi cho nhóm

1. Trong **Settings → Domains**, mở địa chỉ đuôi `.vercel.app` của dự án. Đây là địa chỉ trang app.
2. Tạo một chuyến và thêm thành viên. Bấm **Sao chép link mời** trong app. Gửi link đó cho nhóm để mọi người vào đúng chuyến. Ai có link mời đều có thể xem và cập nhật sổ khi trang Vercel cho phép họ mở.
3. Trước khi dùng thật, mở link mời trên điện thoại khác, ghi một khoản thử rồi kiểm tra thiết bị đầu tiên có cập nhật sau vài giây. Nếu điện thoại bị yêu cầu đăng nhập Vercel, kiểm tra quyền truy cập bản Production trong **Settings → Deployment Protection**.

Bản Vercel dùng cơ sở dữ liệu riêng. Nếu đã ghi chi tiêu ở bản ChatGPT Sites, dữ liệu đó vẫn ở bản cũ. Hãy tạo chuyến mới trên Vercel hoặc chuyển dữ liệu trước khi gửi link mời.

[Tài liệu Vercel về kết nối GitHub](https://vercel.com/docs/git/vercel-for-github) · [Kết nối Neon trên Vercel](https://vercel.com/marketplace/neon)

## Dành cho người phát triển

```
api/        Các hàm Vercel: trips, members, expenses, health
lib/        Kết nối CSDL (Neon), kiểm tra dữ liệu, xử lý lỗi
public/     Giao diện (HTML/CSS/JS thuần, tương thích CSP chặt trong vercel.json)
  js/money.js  Logic tiền: đọc số tiền, chia tiền, số dư, gợi ý thanh toán (dùng chung cho máy chủ)
scripts/    Tạo bảng khi build, máy chủ chạy thử
test/       Kiểm thử
```

Chạy thử trên máy với Postgres cục bộ:

```bash
npm install
DATABASE_URL=postgres://postgres@localhost:5432/dichung DB_DRIVER=pg npm run build
DATABASE_URL=postgres://postgres@localhost:5432/dichung DB_DRIVER=pg npm run dev
```

Kiểm thử (phần API chỉ chạy khi có `TEST_DATABASE_URL`):

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/dichung npm test
```

Dữ liệu nằm trong ba bảng `dc_trips`, `dc_members`, `dc_expenses`. Số tiền lưu dạng số nguyên theo đơn vị nhỏ nhất (đồng, cent). Nếu bước build chạy trước khi gắn Neon, API sẽ tự tạo bảng ở lần gọi đầu tiên.
