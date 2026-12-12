const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const db = require('./src/db');
const {
  generateId,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  sanitizeUser
} = require('./src/auth');
const { buildProjectStats } = require('./src/stats');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const VALID_STATUSES = new Set(['todo', 'in_progress', 'done']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const AVATAR_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

/** Verify Bearer token and attach req.user. */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const userId = verifyToken(token);
  if (!userId) {
    return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  }
  const user = await db.findUserById(userId);
  if (!user) {
    return res.status(401).json({ error: 'Tài khoản không còn tồn tại.' });
  }
  req.user = sanitizeUser(user);
  next();
}

function isMemberOfProject(project, userId) {
  if (!project) return false;
  return (
    project.ownerId === userId ||
    (project.memberDetails || []).some(m => m.id === userId)
  );
}

function isManagerOfProject(project, userId) {
  if (!project) return false;
  if (project.ownerId === userId) return true;
  const member = (project.memberDetails || []).find(m => m.id === userId);
  return Boolean(member && member.memberRole === 'Project Manager');
}

async function loadAuthorizedProject(projectId, userId, res) {
  const project = await db.getProjectById(projectId);
  if (!project) {
    res.status(404).json({ error: 'Không tìm thấy dự án.' });
    return null;
  }
  if (!isMemberOfProject(project, userId)) {
    res.status(403).json({ error: 'Bạn không phải thành viên của dự án này.' });
    return null;
  }
  return project;
}

/** Create configured Express application instance. */
function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '15mb' }));

  app.use('/uploads', express.static(db.UPLOAD_DIR));
  app.use(express.static(PUBLIC_DIR));

  // Health & DB Mode Check
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, db: db.getDbInfo(), timestamp: new Date().toISOString() });
  });

  // ==========================================================================
  // 1. AUTHENTICATION (/api/auth/*)
  // ==========================================================================
  app.post('/api/auth/register', async (req, res) => {
    const { fullName, email, password, role } = req.body || {};
    if (!fullName || !email || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ họ tên, email và mật khẩu.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    }
    const existing = await db.findUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Email này đã được đăng ký trong hệ thống.' });
    }

    const users = await db.listUsers();
    const newUser = {
      id: generateId('usr'),
      fullName: String(fullName).trim(),
      email: String(email).trim().toLowerCase(),
      passwordHash: hashPassword(password),
      avatarColor: AVATAR_COLORS[users.length % AVATAR_COLORS.length],
      role: String(role || 'Developer').trim()
    };

    const safeUser = await db.createUser(newUser);
    const token = signToken(safeUser.id);
    res.status(201).json({ token, user: safeUser });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập email và mật khẩu.' });
    }
    const user = await db.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
    }
    const token = signToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ==========================================================================
  // 2. USERS, PROJECTS & MEMBERS (/api/users, /api/projects)
  // ==========================================================================
  app.get('/api/users', requireAuth, async (req, res) => {
    const users = await db.listUsers();
    res.json({ users });
  });

  app.get('/api/projects', requireAuth, async (req, res) => {
    const projects = await db.listProjectsForUser(req.user.id);
    res.json({ projects });
  });

  app.post('/api/projects', requireAuth, async (req, res) => {
    const { name, code, description, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Tên dự án không được để trống.' });
    }
    const cleanName = String(name).trim();
    const cleanCode = String(code || cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'PRJ').toUpperCase();

    const project = await db.createProject({
      id: generateId('prj'),
      name: cleanName,
      code: cleanCode,
      description: String(description || '').trim(),
      ownerId: req.user.id,
      startDate: startDate || undefined,
      endDate: endDate || undefined
    });
    res.status(201).json({ project });
  });

  app.put('/api/projects/:id', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    if (!isManagerOfProject(project, req.user.id)) {
      return res.status(403).json({ error: 'Chỉ Project Manager mới có quyền cập nhật thông tin dự án.' });
    }
    const { name, code, description, startDate, endDate, status } = req.body || {};
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'Tên dự án không được để trống.' });
    }
    const updated = await db.updateProject(project.id, { name, code, description, startDate, endDate, status });
    res.json({ project: updated });
  });

  app.delete('/api/projects/:id', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    if (project.ownerId !== req.user.id) {
      return res.status(403).json({ error: 'Chỉ người tạo dự án mới có quyền xóa dự án.' });
    }
    await db.deleteProject(project.id);
    res.json({ deleted: true });
  });

  app.post('/api/projects/:id/members', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    if (!isManagerOfProject(project, req.user.id)) {
      return res.status(403).json({ error: 'Chỉ Project Manager mới có quyền quản lý thành viên.' });
    }
    const { userId, memberRole } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'Vui lòng chọn người dùng.' });
    const targetUser = await db.findUserById(userId);
    if (!targetUser) return res.status(404).json({ error: 'Không tìm thấy người dùng.' });

    const updated = await db.upsertProjectMember(project.id, userId, String(memberRole || 'Developer').trim());
    res.json({ project: updated });
  });

  app.delete('/api/projects/:id/members/:userId', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    if (!isManagerOfProject(project, req.user.id)) {
      return res.status(403).json({ error: 'Chỉ Project Manager mới có quyền xóa thành viên.' });
    }
    if (req.params.userId === project.ownerId) {
      return res.status(400).json({ error: 'Không thể xóa người tạo dự án.' });
    }
    const updated = await db.removeProjectMember(project.id, req.params.userId);
    res.json({ project: updated });
  });

  // ==========================================================================
  // 3. TASKS, KANBAN DRAG & DROP, ATTACHMENTS & COMMENTS
  // ==========================================================================
  app.get('/api/projects/:id/tasks', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    const tasks = await db.listTasksByProject(project.id);
    res.json({ tasks });
  });

  app.post('/api/tasks', requireAuth, async (req, res) => {
    const { projectId, title, description, status, priority, assigneeId, deadline } = req.body || {};
    if (!projectId || !title || !String(title).trim()) {
      return res.status(400).json({ error: 'Cần nhập dự án và tiêu đề công việc.' });
    }
    const project = await loadAuthorizedProject(projectId, req.user.id, res);
    if (!project) return;

    const cleanStatus = VALID_STATUSES.has(status) ? status : 'todo';
    const cleanPriority = VALID_PRIORITIES.has(priority) ? priority : 'medium';

    const task = await db.createTask({
      id: generateId('tsk'),
      projectId,
      title: String(title).trim(),
      description: String(description || '').trim(),
      status: cleanStatus,
      priority: cleanPriority,
      assigneeId: assigneeId || null,
      deadline: deadline || '',
      createdBy: req.user.id
    });
    res.status(201).json({ task });
  });

  app.put('/api/tasks/:id', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const { title, description, status, priority, assigneeId, deadline } = req.body || {};
    if (title !== undefined && !String(title).trim()) {
      return res.status(400).json({ error: 'Tiêu đề công việc không được để trống.' });
    }
    if (status !== undefined && !VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Trạng thái công việc không hợp lệ.' });
    }
    if (priority !== undefined && !VALID_PRIORITIES.has(priority)) {
      return res.status(400).json({ error: 'Độ ưu tiên không hợp lệ.' });
    }

    const updated = await db.updateTask(existing.id, {
      title,
      description,
      status,
      priority,
      assigneeId,
      deadline
    });
    res.json({ task: updated });
  });

  app.patch('/api/tasks/:id/status', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const { status, position } = req.body || {};
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Trạng thái Kanban không hợp lệ.' });
    }
    const updated = await db.updateTaskStatus(existing.id, status, position);
    res.json({ task: updated });
  });

  app.delete('/api/tasks/:id', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    await db.deleteTask(existing.id);
    res.json({ deleted: true });
  });

  app.post('/api/tasks/:id/attachments', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const { fileName, fileType, fileSize, dataUrl } = req.body || {};
    if (!fileName || !dataUrl || !String(dataUrl).includes('base64,')) {
      return res.status(400).json({ error: 'Thiếu dữ liệu tập tin đính kèm hợp lệ.' });
    }

    const base64Data = String(dataUrl).split('base64,')[1];
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 10 * 1024 * 1024) {
      return res.status(400).json({ error: 'Dung lượng file vượt quá giới hạn 10MB.' });
    }

    if (!fs.existsSync(db.UPLOAD_DIR)) fs.mkdirSync(db.UPLOAD_DIR, { recursive: true });
    const cleanFileName = path.basename(String(fileName));
    const safeDiskName = `${Date.now()}_${cleanFileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    fs.writeFileSync(path.join(db.UPLOAD_DIR, safeDiskName), buffer);

    const result = await db.addAttachment({
      id: generateId('att'),
      taskId: existing.id,
      fileName: cleanFileName,
      fileUrl: `/uploads/${safeDiskName}`,
      fileSize: Number(fileSize) || buffer.length,
      fileType: String(fileType || 'application/octet-stream'),
      uploadedBy: req.user.id
    });
    res.status(201).json(result);
  });

  app.delete('/api/tasks/:id/attachments/:attId', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const result = await db.deleteAttachment(existing.id, req.params.attId);
    if (!result) return res.status(404).json({ error: 'Không tìm thấy file đính kèm.' });

    const diskName = path.basename(result.removed.fileUrl || '');
    if (diskName && !diskName.startsWith('seed_')) {
      const target = path.join(db.UPLOAD_DIR, diskName);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
    res.json({ task: result.task });
  });

  app.post('/api/tasks/:id/comments', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const { content } = req.body || {};
    if (!content || !String(content).trim()) {
      return res.status(400).json({ error: 'Nội dung bình luận không được để trống.' });
    }

    const result = await db.addComment({
      id: generateId('cmt'),
      taskId: existing.id,
      userId: req.user.id,
      content: String(content).trim()
    });
    res.status(201).json(result);
  });

  app.delete('/api/tasks/:id/comments/:cmtId', requireAuth, async (req, res) => {
    const existing = await db.getTaskById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy công việc.' });
    const project = await loadAuthorizedProject(existing.projectId, req.user.id, res);
    if (!project) return;

    const result = await db.deleteComment(existing.id, req.params.cmtId, req.user.id);
    if (!result.found) return res.status(404).json({ error: 'Không tìm thấy bình luận.' });
    if (result.forbidden) return res.status(403).json({ error: 'Bạn chỉ có thể xóa bình luận của chính mình.' });
    res.json({ task: result.task });
  });

  // ==========================================================================
  // 4. PROJECT STATISTICS & PROGRESS REPORT
  // ==========================================================================
  app.get('/api/projects/:id/stats', requireAuth, async (req, res) => {
    const project = await loadAuthorizedProject(req.params.id, req.user.id, res);
    if (!project) return;
    const tasks = await db.listTasksByProject(project.id);
    res.json(buildProjectStats(project, tasks));
  });

  // Fallback for API 404 or SPA HTML
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API endpoint không tồn tại.' });
    }
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error('[TaskFlow API Error]:', err);
    res.status(err.status || 500).json({ error: err.message || 'Lỗi máy chủ nội bộ.' });
  });

  return app;
}

if (require.main === module) {
  (async () => {
    const dbInfo = await db.initDb();
    const app = createApp();
    app.listen(PORT, () => {
      console.log('================================================================');
      console.log(`TaskFlow Kanban Server: http://localhost:${PORT}`);
      console.log(`Database Engine: ${dbInfo.engine}`);
      console.log('Demo Accounts: admin@taskflow.vn / binh@taskflow.vn (Pass: 123456)');
      console.log('================================================================');
    });
  })().catch(err => {
    console.error('Failed to start TaskFlow server:', err);
    process.exit(1);
  });
}

module.exports = { createApp };
