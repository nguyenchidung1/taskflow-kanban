const fs = require('fs');
const path = require('path');
const { hashPassword } = require('./auth');

/** Ensure sample downloadable files exist in uploads/ for seeded attachments. */
function ensureSampleUploadFiles(uploadDir) {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const sampleFiles = [
    {
      name: 'seed_erd_taskflow_v1.sql',
      content: `-- TaskFlow Kanban Schema Snapshot (6 Bang Chinh)\n-- Users, Projects, Project_Members, Tasks, Task_Attachments, Task_Comments\n`
    },
    {
      name: 'seed_huong_dan_kanban.txt',
      content: `TASKFLOW KANBAN - QUY TRINH LAM VIEC\n1. To Do: Cong viec moi tao hoac cho xu ly.\n2. In Progress: Dang thuc hien boi thanh vien du an.\n3. Done: Da hoan thanh va kiem tra.\n`
    }
  ];

  for (const file of sampleFiles) {
    const target = path.join(uploadDir, file.name);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, file.content, 'utf8');
    }
  }
}

/** Create initial demo seed data aligned with Đồ án 2 TaskFlow milestones. */
function createSeedData() {
  const defaultPass = hashPassword('123456');

  const users = [
    {
      id: 'usr_admin',
      fullName: 'Nguyễn Văn An',
      email: 'admin@taskflow.vn',
      passwordHash: defaultPass,
      avatarColor: '#4f46e5',
      role: 'Project Manager',
      createdAt: '2026-10-25 08:00:00'
    },
    {
      id: 'usr_dev1',
      fullName: 'Trần Thị Bình',
      email: 'binh@taskflow.vn',
      passwordHash: defaultPass,
      avatarColor: '#0ea5e9',
      role: 'Frontend Developer',
      createdAt: '2026-10-25 08:05:00'
    },
    {
      id: 'usr_dev2',
      fullName: 'Lê Hoàng Cường',
      email: 'cuong@taskflow.vn',
      passwordHash: defaultPass,
      avatarColor: '#10b981',
      role: 'Backend Developer',
      createdAt: '2026-10-25 08:10:00'
    },
    {
      id: 'usr_qa',
      fullName: 'Phạm Minh Dung',
      email: 'dung@taskflow.vn',
      passwordHash: defaultPass,
      avatarColor: '#f59e0b',
      role: 'QA/Tester',
      createdAt: '2026-10-25 08:15:00'
    }
  ];

  const projects = [
    {
      id: 'prj_taskflow',
      name: 'Hệ thống Quản lý Công việc Kanban (TaskFlow)',
      code: 'TF-DA2',
      description: 'Xây dựng hệ thống web quản lý công việc và theo dõi tiến độ dự án theo mô hình Kanban (Đồ án 2).',
      ownerId: 'usr_admin',
      status: 'active',
      startDate: '2026-10-27',
      endDate: '2026-12-26',
      createdAt: '2026-10-27 09:00:00'
    },
    {
      id: 'prj_webshop',
      name: 'Cổng Thương mại Điện tử MiniMart',
      code: 'MM-SHOP',
      description: 'Quản lý giỏ hàng, tồn kho và đơn hàng trực tuyến cho chuỗi bán lẻ.',
      ownerId: 'usr_admin',
      status: 'active',
      startDate: '2026-11-05',
      endDate: '2026-12-30',
      createdAt: '2026-11-05 09:00:00'
    }
  ];

  const projectMembers = [
    { projectId: 'prj_taskflow', userId: 'usr_admin', memberRole: 'Project Manager', joinedAt: '2026-10-27' },
    { projectId: 'prj_taskflow', userId: 'usr_dev1', memberRole: 'Frontend Developer', joinedAt: '2026-10-27' },
    { projectId: 'prj_taskflow', userId: 'usr_dev2', memberRole: 'Backend Developer', joinedAt: '2026-10-27' },
    { projectId: 'prj_taskflow', userId: 'usr_qa', memberRole: 'QA/Tester', joinedAt: '2026-10-27' },
    { projectId: 'prj_webshop', userId: 'usr_admin', memberRole: 'Project Manager', joinedAt: '2026-11-05' },
    { projectId: 'prj_webshop', userId: 'usr_dev1', memberRole: 'UI/UX & Frontend', joinedAt: '2026-11-05' }
  ];

  const tasks = [
    {
      id: 'tsk_1',
      projectId: 'prj_taskflow',
      title: 'Khảo sát nghiệp vụ & Thiết kế CSDL MySQL 6 bảng (Mốc 14/11)',
      description: 'Xác định tác nhân, phác thảo Use Case tổng quát và thiết kế 6 bảng chuẩn hóa: users, projects, project_members, tasks, task_attachments, task_comments.',
      status: 'done',
      priority: 'high',
      assigneeId: 'usr_admin',
      deadline: '2026-11-14',
      position: 0,
      createdBy: 'usr_admin',
      createdAt: '2026-10-28 08:00:00',
      updatedAt: '2026-11-14 10:00:00'
    },
    {
      id: 'tsk_2',
      projectId: 'prj_taskflow',
      title: 'Xây dựng Module Đăng ký, Đăng nhập & Phân quyền thành viên',
      description: 'Cài đặt REST API xác thực người dùng (SHA-256 + Bearer Token), quản lý dự án và phân vai trò thành viên nhóm.',
      status: 'done',
      priority: 'high',
      assigneeId: 'usr_dev2',
      deadline: '2026-11-28',
      position: 1,
      createdBy: 'usr_admin',
      createdAt: '2026-11-15 08:30:00',
      updatedAt: '2026-11-25 14:20:00'
    },
    {
      id: 'tsk_3',
      projectId: 'prj_taskflow',
      title: 'Hoàn thiện Bảng Kanban Kéo Thả & Bộ lọc tìm kiếm (Mốc 28/11)',
      description: 'Xây dựng 3 cột To Do, In Progress, Done hỗ trợ HTML5 Drag & Drop, tìm kiếm từ khóa và lọc theo độ ưu tiên/thành viên.',
      status: 'done',
      priority: 'urgent',
      assigneeId: 'usr_dev1',
      deadline: '2026-11-28',
      position: 2,
      createdBy: 'usr_admin',
      createdAt: '2026-11-16 09:00:00',
      updatedAt: '2026-11-28 11:00:00'
    },
    {
      id: 'tsk_4',
      projectId: 'prj_taskflow',
      title: 'Hoàn thiện Modal Chi tiết Công việc, Đính kèm File & Bình luận',
      description: 'Cho phép cập nhật deadline, độ ưu tiên, tải file đính kèm thực tế lên máy chủ và trao đổi bình luận trực tiếp trên từng thẻ.',
      status: 'in_progress',
      priority: 'high',
      assigneeId: 'usr_dev2',
      deadline: '2026-11-26',
      position: 0,
      createdBy: 'usr_admin',
      createdAt: '2026-11-20 08:00:00',
      updatedAt: '2026-11-28 15:00:00'
    },
    {
      id: 'tsk_5',
      projectId: 'prj_taskflow',
      title: 'Xây dựng Dashboard Thống kê & Báo cáo Tiến độ Nhóm (Mốc 12/12)',
      description: 'Hiển thị biểu đồ tỷ lệ hoàn thành dự án, phân bổ trạng thái/độ ưu tiên, cảnh báo công việc quá hạn và bảng hiệu suất thành viên.',
      status: 'in_progress',
      priority: 'medium',
      assigneeId: 'usr_dev1',
      deadline: '2026-12-12',
      position: 1,
      createdBy: 'usr_admin',
      createdAt: '2026-11-24 08:00:00',
      updatedAt: '2026-11-28 16:00:00'
    },
    {
      id: 'tsk_6',
      projectId: 'prj_taskflow',
      title: 'Kiểm thử Tích hợp toàn hệ thống & Hoàn thiện Báo cáo ĐA2 (Mốc 26/12)',
      description: 'Kiểm thử toàn bộ luồng nghiệp vụ, xử lý ngoại lệ, rà soát giao diện và hoàn thiện quyển báo cáo cùng slide bảo vệ Đồ án 2.',
      status: 'todo',
      priority: 'high',
      assigneeId: 'usr_qa',
      deadline: '2026-12-26',
      position: 0,
      createdBy: 'usr_admin',
      createdAt: '2026-11-25 09:00:00',
      updatedAt: '2026-11-25 09:00:00'
    },
    {
      id: 'tsk_7',
      projectId: 'prj_webshop',
      title: 'Thiết kế giao diện danh mục sản phẩm và giỏ hàng',
      description: 'Hoàn thiện trang chủ, bộ lọc giá và giỏ hàng động.',
      status: 'in_progress',
      priority: 'medium',
      assigneeId: 'usr_dev1',
      deadline: '2026-12-10',
      position: 0,
      createdBy: 'usr_admin',
      createdAt: '2026-11-18 10:00:00',
      updatedAt: '2026-11-26 14:00:00'
    },
    {
      id: 'tsk_8',
      projectId: 'prj_webshop',
      title: 'Xây dựng API quản lý tồn kho và đơn hàng',
      description: 'Thiết kế endpoint CRUD sản phẩm, kiểm tra tồn kho khi đặt hàng.',
      status: 'todo',
      priority: 'high',
      assigneeId: 'usr_admin',
      deadline: '2026-12-18',
      position: 0,
      createdBy: 'usr_admin',
      createdAt: '2026-11-20 10:00:00',
      updatedAt: '2026-11-20 10:00:00'
    }
  ];

  const taskAttachments = [
    {
      id: 'att_1',
      taskId: 'tsk_1',
      fileName: 'ERD_TaskFlow_6Bang.sql',
      fileUrl: '/uploads/seed_erd_taskflow_v1.sql',
      fileSize: 120,
      fileType: 'application/sql',
      uploadedBy: 'usr_admin',
      uploadedAt: '2026-11-10 10:00:00'
    },
    {
      id: 'att_2',
      taskId: 'tsk_3',
      fileName: 'Huong_Dan_Kanban_TaskFlow.txt',
      fileUrl: '/uploads/seed_huong_dan_kanban.txt',
      fileSize: 165,
      fileType: 'text/plain',
      uploadedBy: 'usr_dev1',
      uploadedAt: '2026-11-22 14:15:00'
    }
  ];

  const taskComments = [
    {
      id: 'cmt_1',
      taskId: 'tsk_1',
      userId: 'usr_admin',
      content: 'Đã hoàn thiện thiết kế 6 bảng MySQL và rà soát đầy đủ khóa ngoại.',
      createdAt: '2026-11-12 09:30:00'
    },
    {
      id: 'cmt_2',
      taskId: 'tsk_3',
      userId: 'usr_dev1',
      content: 'Đã kiểm tra kéo thả giữa 3 cột To Do, In Progress, Done hoạt động mượt mà.',
      createdAt: '2026-11-28 11:05:00'
    },
    {
      id: 'cmt_3',
      taskId: 'tsk_4',
      userId: 'usr_qa',
      content: 'Thẻ này đã qua hạn 26/11, cần đẩy nhanh phần upload file đính kèm để kịp kiểm thử.',
      createdAt: '2026-11-27 16:45:00'
    }
  ];

  return { users, projects, projectMembers, tasks, taskAttachments, taskComments };
}

module.exports = {
  createSeedData,
  ensureSampleUploadFiles
};
