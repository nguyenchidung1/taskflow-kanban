# TaskFlow — Hệ thống Quản lý Công việc & Tiến độ Dự án (Kanban)

**Đồ án 2 — Ngành Công nghệ thông tin (Trường Đại học Nam Cần Thơ)**

- **Sinh viên thực hiện:** Nguyễn Chí Dũng (MSSV: `237030` — Lớp `DH23TIN08`)

## Giới thiệu

**TaskFlow** là ứng dụng web quản lý công việc và theo dõi tiến độ dự án theo mô hình **Kanban**, hỗ trợ kéo thả thẻ công việc trực quan, phân quyền thành viên, đính kèm tài liệu, bình luận và thống kê hiệu suất nhóm theo thời gian thực.

## Công nghệ sử dụng

- **Frontend:** HTML5, CSS3 (Grid / Flexbox, Responsive), JavaScript (ES6+, HTML5 Drag & Drop API, Fetch REST API)
- **Backend:** Node.js, Express 5, RESTful API, xác thực SHA-256 + Bearer Token
- **Database:** MySQL 6 bảng chuẩn 3NF (`database/schema.sql`, `mysql2`) + chế độ lưu trữ JSON dự phòng (`database/db.json`)
- **Kiểm thử:** Node.js Built-in Test Runner (`tests/api.test.js`)

## Chức năng chính

1. **Xác thực & Tài khoản:** Đăng ký, đăng nhập bảo mật (mã hóa mật khẩu SHA-256, xác thực Bearer Token).
2. **Quản lý Dự án & Thành viên:** Tạo/sửa/xóa dự án, thêm/xóa thành viên và phân vai trò (`PM`, `Developer`, `QA`).
3. **Bảng Kanban kéo thả:** 3 cột trạng thái (`To Do`, `In Progress`, `Done`), đồng bộ tức thời qua `PATCH /api/tasks/:id/status`, hỗ trợ tìm kiếm và lọc theo độ ưu tiên/thành viên.
4. **Chi tiết Công việc:** Mô tả, hạn chót (deadline), 4 mức ưu tiên (`Low`, `Medium`, `High`, `Urgent`), tải lên/xóa file đính kèm thực tế (`uploads/`) và bình luận trao đổi.
5. **Dashboard Thống kê:** Tỷ lệ hoàn thành dự án, phân bố trạng thái công việc, cảnh báo công việc trễ hạn và thống kê khối lượng theo thành viên (`/api/projects/:id/stats`).

## Cấu trúc CSDL (MySQL — 6 bảng)

`users` · `projects` · `project_members` · `tasks` · `task_attachments` · `task_comments` (xem chi tiết tại [`database/schema.sql`](database/schema.sql)).

## Hướng dẫn cài đặt & chạy

```bash
npm install
npm start
```

Chạy kiểm thử tích hợp API tự động:

```bash
npm test
```
