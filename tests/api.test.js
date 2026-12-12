const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.TASKFLOW_STORAGE = 'json';

const db = require('../src/db');
const { createApp } = require('../server');

const DB_FILE = path.join(__dirname, '..', 'database', 'db.json');

test('TaskFlow REST API integration flow', async () => {
  const backup = fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE, 'utf8') : null;
  await db.initDb();

  const app = createApp();
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(url, options = {}, token = null) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${url}`, { ...options, headers });
    const data = await res.json();
    return { status: res.status, data };
  }

  try {
    // 1. Health & unauthenticated protection
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const unauth = await req('/api/projects');
    assert.equal(unauth.status, 401);

    // 2. Register + duplicate rejection + login
    const uniqueEmail = `test_${Date.now()}@taskflow.vn`;
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ fullName: 'Nguyễn Kiểm Thử', email: uniqueEmail, password: 'secret123', role: 'Developer' })
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    const token = reg.data.token;

    const dup = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ fullName: 'Dup', email: uniqueEmail, password: 'secret123' })
    });
    assert.equal(dup.status, 409);

    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@taskflow.vn', password: '123456' })
    });
    assert.equal(login.status, 200);
    const adminToken = login.data.token;

    // 3. Create project & add/remove member
    const createProj = await req('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name: 'Dự án Test Kanban', code: 'TST' })
    }, adminToken);
    assert.equal(createProj.status, 201);
    const projId = createProj.data.project.id;

    const addMem = await req(`/api/projects/${projId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId: reg.data.user.id, memberRole: 'QA/Tester' })
    }, adminToken);
    assert.equal(addMem.status, 200);
    assert.equal(addMem.data.project.memberDetails.length, 2);

    // 4. Task CRUD + Kanban Drag-and-Drop status update
    const createTask = await req('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: projId,
        title: 'Task kiểm thử kéo thả',
        priority: 'urgent',
        assigneeId: reg.data.user.id,
        deadline: '2026-11-20'
      })
    }, token);
    assert.equal(createTask.status, 201);
    const taskId = createTask.data.task.id;

    const moveTask = await req(`/api/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'in_progress' })
    }, token);
    assert.equal(moveTask.status, 200);
    assert.equal(moveTask.data.task.status, 'in_progress');

    // 5. Attachment upload + static verify + delete cleanup
    const payloadB64 = Buffer.from('Tai lieu test TaskFlow', 'utf8').toString('base64');
    const upload = await req(`/api/tasks/${taskId}/attachments`, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'test_doc.txt',
        fileType: 'text/plain',
        fileSize: 22,
        dataUrl: `data:text/plain;base64,${payloadB64}`
      })
    }, token);
    assert.equal(upload.status, 201);
    const attId = upload.data.attachment.id;
    const diskPath = path.join(__dirname, '..', upload.data.attachment.fileUrl);
    assert.equal(fs.existsSync(diskPath), true);

    const delAtt = await req(`/api/tasks/${taskId}/attachments/${attId}`, { method: 'DELETE' }, token);
    assert.equal(delAtt.status, 200);
    assert.equal(fs.existsSync(diskPath), false);

    // 6. Comment add + stats
    const cmt = await req(`/api/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content: 'Đã kiểm thử API bình luận.' })
    }, token);
    assert.equal(cmt.status, 201);

    const stats = await req(`/api/projects/${projId}/stats`, {}, token);
    assert.equal(stats.status, 200);
    assert.equal(stats.data.totalTasks, 1);
    assert.equal(stats.data.byStatus.in_progress, 1);
    assert.equal(stats.data.overdueCount, 1);

    // 7. Cleanup project
    const delProj = await req(`/api/projects/${projId}`, { method: 'DELETE' }, adminToken);
    assert.equal(delProj.status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await db.closeDb();
    if (backup !== null) {
      fs.writeFileSync(DB_FILE, backup, 'utf8');
    } else if (fs.existsSync(DB_FILE)) {
      fs.unlinkSync(DB_FILE);
    }
  }
});
