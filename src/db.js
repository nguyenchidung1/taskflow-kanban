const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { sanitizeUser } = require('./auth');
const { createSeedData, ensureSampleUploadFiles } = require('./seed');

const ROOT_DIR = path.resolve(__dirname, '..');
const DB_DIR = path.join(ROOT_DIR, 'database');
const JSON_DB_FILE = path.join(DB_DIR, 'db.json');
const SCHEMA_FILE = path.join(DB_DIR, 'schema.sql');
const UPLOAD_DIR = path.join(ROOT_DIR, 'uploads');

let mode = 'json';
let pool = null;

function nowSqlDatetime() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

// ================= ROW MAPPERS (MYSQL -> JS) =================
function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    passwordHash: row.password_hash,
    avatarColor: row.avatar_color,
    role: row.role,
    createdAt: row.created_at
  };
}

function mapProjectRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description || '',
    ownerId: row.owner_id,
    status: row.status || 'active',
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    createdAt: row.created_at
  };
}

function mapTaskRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description || '',
    status: row.status,
    priority: row.priority,
    assigneeId: row.assignee_id || null,
    deadline: row.deadline || '',
    position: Number(row.position || 0),
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapAttachmentRow(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    fileName: row.file_name,
    fileUrl: row.file_url,
    fileSize: Number(row.file_size || 0),
    fileType: row.file_type || 'application/octet-stream',
    uploadedBy: row.uploaded_by || null,
    uploadedAt: row.uploaded_at
  };
}

function mapCommentRow(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    userId: row.user_id,
    userName: row.user_name || 'Thành viên',
    avatarColor: row.avatar_color || '#64748b',
    content: row.content,
    createdAt: row.created_at
  };
}

// ================= JSON STORAGE HELPERS =================
function readJsonDb() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  if (!fs.existsSync(JSON_DB_FILE)) {
    const seed = createSeedData();
    fs.writeFileSync(JSON_DB_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  return JSON.parse(fs.readFileSync(JSON_DB_FILE, 'utf8'));
}

function writeJsonDb(data) {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  fs.writeFileSync(JSON_DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// ================= SHARED ENRICHMENT HELPERS =================
function enrichProjects(projects, members, tasks, users) {
  const userMap = new Map(users.map(u => [u.id, sanitizeUser(u)]));
  return projects.map(p => {
    const projMembers = members.filter(m => m.projectId === p.id);
    const memberDetails = projMembers
      .map(m => {
        const u = userMap.get(m.userId);
        return u ? { ...u, memberRole: m.memberRole, joinedAt: m.joinedAt } : null;
      })
      .filter(Boolean);
    const projTasks = tasks.filter(t => t.projectId === p.id);
    const doneTasks = projTasks.filter(t => t.status === 'done').length;
    return {
      ...p,
      memberDetails,
      totalTasks: projTasks.length,
      doneTasks,
      progressPercent: projTasks.length ? Math.round((doneTasks / projTasks.length) * 100) : 0
    };
  });
}

function enrichTasks(tasks, users, attachments, comments) {
  const userMap = new Map(users.map(u => [u.id, sanitizeUser(u)]));
  return tasks
    .slice()
    .sort((a, b) => Number(a.position || 0) - Number(b.position || 0))
    .map(t => ({
      ...t,
      assignee: t.assigneeId ? userMap.get(t.assigneeId) || null : null,
      attachments: attachments.filter(a => a.taskId === t.id),
      comments: comments
        .filter(c => c.taskId === t.id)
        .map(c => {
          const author = userMap.get(c.userId);
          return {
            ...c,
            userName: c.userName || (author ? author.fullName : 'Thành viên'),
            avatarColor: c.avatarColor || (author ? author.avatarColor : '#64748b')
          };
        })
    }));
}

// ================= INITIALIZATION (MYSQL -> JSON FALLBACK) =================
async function seedMysqlIfEmpty(conn) {
  const [rows] = await conn.query('SELECT COUNT(*) AS total FROM users');
  if (Number(rows[0].total) > 0) return;

  const seed = createSeedData();
  await conn.beginTransaction();
  try {
    for (const u of seed.users) {
      await conn.query(
        'INSERT INTO users (id, full_name, email, password_hash, avatar_color, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [u.id, u.fullName, u.email, u.passwordHash, u.avatarColor, u.role, u.createdAt]
      );
    }
    for (const p of seed.projects) {
      await conn.query(
        'INSERT INTO projects (id, name, code, description, owner_id, status, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [p.id, p.name, p.code, p.description, p.ownerId, p.status, p.startDate, p.endDate, p.createdAt]
      );
    }
    for (const m of seed.projectMembers) {
      await conn.query(
        'INSERT INTO project_members (project_id, user_id, member_role, joined_at) VALUES (?, ?, ?, ?)',
        [m.projectId, m.userId, m.memberRole, m.joinedAt]
      );
    }
    for (const t of seed.tasks) {
      await conn.query(
        'INSERT INTO tasks (id, project_id, title, description, status, priority, assignee_id, deadline, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [t.id, t.projectId, t.title, t.description, t.status, t.priority, t.assigneeId, t.deadline || null, t.position, t.createdBy, t.createdAt, t.updatedAt]
      );
    }
    for (const a of seed.taskAttachments) {
      await conn.query(
        'INSERT INTO task_attachments (id, task_id, file_name, file_url, file_size, file_type, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [a.id, a.taskId, a.fileName, a.fileUrl, a.fileSize, a.fileType, a.uploadedBy, a.uploadedAt]
      );
    }
    for (const c of seed.taskComments) {
      await conn.query(
        'INSERT INTO task_comments (id, task_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?)',
        [c.id, c.taskId, c.userId, c.content, c.createdAt]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

async function initDb() {
  ensureSampleUploadFiles(UPLOAD_DIR);

  const forceJson = process.env.TASKFLOW_STORAGE === 'json';
  if (!forceJson) {
    const dbConfig = {
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD ?? '',
      database: process.env.MYSQL_DATABASE || 'taskflow_db',
      connectTimeout: 1500
    };

    try {
      const bootstrapConn = await mysql.createConnection({
        host: dbConfig.host,
        port: dbConfig.port,
        user: dbConfig.user,
        password: dbConfig.password,
        connectTimeout: dbConfig.connectTimeout,
        multipleStatements: true
      });
      const schemaSql = fs.readFileSync(SCHEMA_FILE, 'utf8');
      await bootstrapConn.query(schemaSql);
      await bootstrapConn.end();

      pool = mysql.createPool({
        ...dbConfig,
        waitForConnections: true,
        connectionLimit: 10,
        dateStrings: true
      });
      const conn = await pool.getConnection();
      try {
        await seedMysqlIfEmpty(conn);
      } finally {
        conn.release();
      }
      mode = 'mysql';
      return getDbInfo();
    } catch {
      if (pool) {
        await pool.end().catch(() => {});
        pool = null;
      }
    }
  }

  readJsonDb();
  mode = 'json';
  return getDbInfo();
}

function getDbInfo() {
  return {
    mode,
    engine: mode === 'mysql' ? 'MySQL (taskflow_db - 6 tables)' : 'Local JSON Fallback (database/db.json)'
  };
}

async function closeDb() {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
  }
}

// ================= USERS =================
async function listUsers() {
  if (mode === 'mysql') {
    const [rows] = await pool.query('SELECT * FROM users ORDER BY created_at ASC');
    return rows.map(mapUserRow).map(sanitizeUser);
  }
  return readJsonDb().users.map(sanitizeUser);
}

async function findUserByEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (mode === 'mysql') {
    const [rows] = await pool.query('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1', [norm]);
    return mapUserRow(rows[0]);
  }
  return readJsonDb().users.find(u => u.email.toLowerCase() === norm) || null;
}

async function findUserById(id) {
  if (mode === 'mysql') {
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
    return mapUserRow(rows[0]);
  }
  return readJsonDb().users.find(u => u.id === id) || null;
}

async function createUser(user) {
  const record = { ...user, createdAt: nowSqlDatetime() };
  if (mode === 'mysql') {
    await pool.query(
      'INSERT INTO users (id, full_name, email, password_hash, avatar_color, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [record.id, record.fullName, record.email, record.passwordHash, record.avatarColor, record.role, record.createdAt]
    );
    const [firstProj] = await pool.query('SELECT id FROM projects ORDER BY created_at ASC LIMIT 1');
    if (firstProj.length > 0) {
      await pool.query(
        'INSERT IGNORE INTO project_members (project_id, user_id, member_role, joined_at) VALUES (?, ?, ?, ?)',
        [firstProj[0].id, record.id, record.role, todayDate()]
      );
    }
    return sanitizeUser(record);
  }

  const db = readJsonDb();
  db.users.push(record);
  if (db.projects.length > 0) {
    db.projectMembers.push({
      projectId: db.projects[0].id,
      userId: record.id,
      memberRole: record.role,
      joinedAt: todayDate()
    });
  }
  writeJsonDb(db);
  return sanitizeUser(record);
}

// ================= PROJECTS & MEMBERS =================
async function listProjectsForUser(userId) {
  if (mode === 'mysql') {
    const [projRows] = await pool.query(
      `SELECT p.* FROM projects p
       INNER JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.created_at ASC`,
      [userId]
    );
    if (projRows.length === 0) return [];
    const projIds = projRows.map(p => p.id);
    const [memberRows] = await pool.query('SELECT * FROM project_members WHERE project_id IN (?)', [projIds]);
    const [taskRows] = await pool.query('SELECT * FROM tasks WHERE project_id IN (?)', [projIds]);
    const [userRows] = await pool.query('SELECT * FROM users');

    return enrichProjects(
      projRows.map(mapProjectRow),
      memberRows.map(m => ({ projectId: m.project_id, userId: m.user_id, memberRole: m.member_role, joinedAt: m.joined_at })),
      taskRows.map(mapTaskRow),
      userRows.map(mapUserRow)
    );
  }

  const db = readJsonDb();
  const memberProjIds = new Set(db.projectMembers.filter(m => m.userId === userId).map(m => m.projectId));
  const userProjects = db.projects.filter(p => memberProjIds.has(p.id));
  return enrichProjects(userProjects, db.projectMembers, db.tasks, db.users);
}

async function getProjectById(projectId) {
  if (mode === 'mysql') {
    const [projRows] = await pool.query('SELECT * FROM projects WHERE id = ? LIMIT 1', [projectId]);
    if (projRows.length === 0) return null;
    const [memberRows] = await pool.query('SELECT * FROM project_members WHERE project_id = ?', [projectId]);
    const [taskRows] = await pool.query('SELECT * FROM tasks WHERE project_id = ?', [projectId]);
    const [userRows] = await pool.query('SELECT * FROM users');

    const [enriched] = enrichProjects(
      [mapProjectRow(projRows[0])],
      memberRows.map(m => ({ projectId: m.project_id, userId: m.user_id, memberRole: m.member_role, joinedAt: m.joined_at })),
      taskRows.map(mapTaskRow),
      userRows.map(mapUserRow)
    );
    return enriched;
  }

  const db = readJsonDb();
  const proj = db.projects.find(p => p.id === projectId);
  if (!proj) return null;
  return enrichProjects([proj], db.projectMembers, db.tasks, db.users)[0];
}

async function createProject(projectData) {
  const record = {
    ...projectData,
    status: projectData.status || 'active',
    startDate: projectData.startDate || todayDate(),
    endDate: projectData.endDate || '2026-12-26',
    createdAt: nowSqlDatetime()
  };

  if (mode === 'mysql') {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        'INSERT INTO projects (id, name, code, description, owner_id, status, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [record.id, record.name, record.code, record.description, record.ownerId, record.status, record.startDate, record.endDate, record.createdAt]
      );
      await conn.query(
        'INSERT INTO project_members (project_id, user_id, member_role, joined_at) VALUES (?, ?, ?, ?)',
        [record.id, record.ownerId, 'Project Manager', todayDate()]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return getProjectById(record.id);
  }

  const db = readJsonDb();
  db.projects.push(record);
  db.projectMembers.push({
    projectId: record.id,
    userId: record.ownerId,
    memberRole: 'Project Manager',
    joinedAt: todayDate()
  });
  writeJsonDb(db);
  return getProjectById(record.id);
}

async function updateProject(projectId, updates) {
  if (mode === 'mysql') {
    const current = await getProjectById(projectId);
    if (!current) return null;
    const next = {
      name: updates.name !== undefined ? String(updates.name).trim() : current.name,
      code: updates.code !== undefined ? String(updates.code).trim().toUpperCase() : current.code,
      description: updates.description !== undefined ? updates.description : current.description,
      status: updates.status !== undefined ? updates.status : current.status,
      startDate: updates.startDate !== undefined ? (updates.startDate || null) : (current.startDate || null),
      endDate: updates.endDate !== undefined ? (updates.endDate || null) : (current.endDate || null)
    };
    await pool.query(
      'UPDATE projects SET name = ?, code = ?, description = ?, status = ?, start_date = ?, end_date = ? WHERE id = ?',
      [next.name, next.code, next.description, next.status, next.startDate, next.endDate, projectId]
    );
    return getProjectById(projectId);
  }

  const db = readJsonDb();
  const idx = db.projects.findIndex(p => p.id === projectId);
  if (idx === -1) return null;
  db.projects[idx] = {
    ...db.projects[idx],
    name: updates.name !== undefined ? String(updates.name).trim() : db.projects[idx].name,
    code: updates.code !== undefined ? String(updates.code).trim().toUpperCase() : db.projects[idx].code,
    description: updates.description !== undefined ? updates.description : db.projects[idx].description,
    status: updates.status !== undefined ? updates.status : db.projects[idx].status,
    startDate: updates.startDate !== undefined ? updates.startDate : db.projects[idx].startDate,
    endDate: updates.endDate !== undefined ? updates.endDate : db.projects[idx].endDate
  };
  writeJsonDb(db);
  return getProjectById(projectId);
}

async function deleteProject(projectId) {
  if (mode === 'mysql') {
    const [result] = await pool.query('DELETE FROM projects WHERE id = ?', [projectId]);
    return result.affectedRows > 0;
  }

  const db = readJsonDb();
  const exists = db.projects.some(p => p.id === projectId);
  if (!exists) return false;
  const deletedTaskIds = new Set(db.tasks.filter(t => t.projectId === projectId).map(t => t.id));
  db.projects = db.projects.filter(p => p.id !== projectId);
  db.projectMembers = db.projectMembers.filter(m => m.projectId !== projectId);
  db.tasks = db.tasks.filter(t => t.projectId !== projectId);
  db.taskAttachments = db.taskAttachments.filter(a => !deletedTaskIds.has(a.taskId));
  db.taskComments = db.taskComments.filter(c => !deletedTaskIds.has(c.taskId));
  writeJsonDb(db);
  return true;
}

async function upsertProjectMember(projectId, userId, memberRole) {
  if (mode === 'mysql') {
    await pool.query(
      `INSERT INTO project_members (project_id, user_id, member_role, joined_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE member_role = VALUES(member_role)`,
      [projectId, userId, memberRole, todayDate()]
    );
    return getProjectById(projectId);
  }

  const db = readJsonDb();
  const existing = db.projectMembers.find(m => m.projectId === projectId && m.userId === userId);
  if (existing) {
    existing.memberRole = memberRole;
  } else {
    db.projectMembers.push({ projectId, userId, memberRole, joinedAt: todayDate() });
  }
  writeJsonDb(db);
  return getProjectById(projectId);
}

async function removeProjectMember(projectId, userId) {
  if (mode === 'mysql') {
    await pool.query('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', [projectId, userId]);
    return getProjectById(projectId);
  }

  const db = readJsonDb();
  db.projectMembers = db.projectMembers.filter(m => !(m.projectId === projectId && m.userId === userId));
  writeJsonDb(db);
  return getProjectById(projectId);
}

// ================= TASKS, ATTACHMENTS & COMMENTS =================
async function listTasksByProject(projectId) {
  if (mode === 'mysql') {
    const [taskRows] = await pool.query('SELECT * FROM tasks WHERE project_id = ? ORDER BY position ASC, created_at ASC', [projectId]);
    if (taskRows.length === 0) return [];
    const taskIds = taskRows.map(t => t.id);
    const [attRows] = await pool.query('SELECT * FROM task_attachments WHERE task_id IN (?) ORDER BY uploaded_at ASC', [taskIds]);
    const [cmtRows] = await pool.query(
      `SELECT c.*, u.full_name AS user_name, u.avatar_color AS avatar_color
       FROM task_comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.task_id IN (?)
       ORDER BY c.created_at ASC`,
      [taskIds]
    );
    const [userRows] = await pool.query('SELECT * FROM users');

    return enrichTasks(
      taskRows.map(mapTaskRow),
      userRows.map(mapUserRow),
      attRows.map(mapAttachmentRow),
      cmtRows.map(mapCommentRow)
    );
  }

  const db = readJsonDb();
  const projTasks = db.tasks.filter(t => t.projectId === projectId);
  return enrichTasks(projTasks, db.users, db.taskAttachments, db.taskComments);
}

async function getTaskById(taskId) {
  if (mode === 'mysql') {
    const [taskRows] = await pool.query('SELECT * FROM tasks WHERE id = ? LIMIT 1', [taskId]);
    if (taskRows.length === 0) return null;
    const [attRows] = await pool.query('SELECT * FROM task_attachments WHERE task_id = ? ORDER BY uploaded_at ASC', [taskId]);
    const [cmtRows] = await pool.query(
      `SELECT c.*, u.full_name AS user_name, u.avatar_color AS avatar_color
       FROM task_comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ?
       ORDER BY c.created_at ASC`,
      [taskId]
    );
    const [userRows] = await pool.query('SELECT * FROM users');

    return enrichTasks(
      [mapTaskRow(taskRows[0])],
      userRows.map(mapUserRow),
      attRows.map(mapAttachmentRow),
      cmtRows.map(mapCommentRow)
    )[0];
  }

  const db = readJsonDb();
  const task = db.tasks.find(t => t.id === taskId);
  if (!task) return null;
  return enrichTasks([task], db.users, db.taskAttachments, db.taskComments)[0];
}

async function createTask(taskData) {
  const now = nowSqlDatetime();
  const record = {
    id: taskData.id,
    projectId: taskData.projectId,
    title: taskData.title,
    description: taskData.description || '',
    status: taskData.status || 'todo',
    priority: taskData.priority || 'medium',
    assigneeId: taskData.assigneeId || null,
    deadline: taskData.deadline || '',
    position: Number(taskData.position ?? 0),
    createdBy: taskData.createdBy || null,
    createdAt: now,
    updatedAt: now
  };

  if (mode === 'mysql') {
    const [maxRows] = await pool.query(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM tasks WHERE project_id = ? AND status = ?',
      [record.projectId, record.status]
    );
    record.position = Number(maxRows[0].next_pos || 0);
    await pool.query(
      'INSERT INTO tasks (id, project_id, title, description, status, priority, assignee_id, deadline, position, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [record.id, record.projectId, record.title, record.description, record.status, record.priority, record.assigneeId, record.deadline || null, record.position, record.createdBy, record.createdAt, record.updatedAt]
    );
    return getTaskById(record.id);
  }

  const db = readJsonDb();
  const colTasks = db.tasks.filter(t => t.projectId === record.projectId && t.status === record.status);
  record.position = colTasks.length;
  db.tasks.push(record);
  writeJsonDb(db);
  return getTaskById(record.id);
}

async function updateTask(taskId, updates) {
  const current = await getTaskById(taskId);
  if (!current) return null;

  const next = {
    title: updates.title !== undefined ? String(updates.title).trim() : current.title,
    description: updates.description !== undefined ? updates.description : current.description,
    status: updates.status !== undefined ? updates.status : current.status,
    priority: updates.priority !== undefined ? updates.priority : current.priority,
    assigneeId: updates.assigneeId !== undefined ? (updates.assigneeId || null) : current.assigneeId,
    deadline: updates.deadline !== undefined ? updates.deadline : current.deadline,
    updatedAt: nowSqlDatetime()
  };

  if (mode === 'mysql') {
    await pool.query(
      'UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, deadline = ?, updated_at = ? WHERE id = ?',
      [next.title, next.description, next.status, next.priority, next.assigneeId, next.deadline || null, next.updatedAt, taskId]
    );
    return getTaskById(taskId);
  }

  const db = readJsonDb();
  const idx = db.tasks.findIndex(t => t.id === taskId);
  if (idx === -1) return null;
  db.tasks[idx] = { ...db.tasks[idx], ...next };
  writeJsonDb(db);
  return getTaskById(taskId);
}

async function updateTaskStatus(taskId, status, position) {
  const now = nowSqlDatetime();
  if (mode === 'mysql') {
    const [existing] = await pool.query('SELECT id, position FROM tasks WHERE id = ? LIMIT 1', [taskId]);
    if (existing.length === 0) return null;
    const nextPos = position !== undefined ? Number(position) : Number(existing[0].position || 0);
    await pool.query('UPDATE tasks SET status = ?, position = ?, updated_at = ? WHERE id = ?', [status, nextPos, now, taskId]);
    return getTaskById(taskId);
  }

  const db = readJsonDb();
  const task = db.tasks.find(t => t.id === taskId);
  if (!task) return null;
  task.status = status;
  if (position !== undefined) task.position = Number(position);
  task.updatedAt = now;
  writeJsonDb(db);
  return getTaskById(taskId);
}

async function deleteTask(taskId) {
  if (mode === 'mysql') {
    const [result] = await pool.query('DELETE FROM tasks WHERE id = ?', [taskId]);
    return result.affectedRows > 0;
  }

  const db = readJsonDb();
  const exists = db.tasks.some(t => t.id === taskId);
  if (!exists) return false;
  db.tasks = db.tasks.filter(t => t.id !== taskId);
  db.taskAttachments = db.taskAttachments.filter(a => a.taskId !== taskId);
  db.taskComments = db.taskComments.filter(c => c.taskId !== taskId);
  writeJsonDb(db);
  return true;
}

async function addAttachment(attachment) {
  const record = { ...attachment, uploadedAt: nowSqlDatetime() };
  if (mode === 'mysql') {
    await pool.query(
      'INSERT INTO task_attachments (id, task_id, file_name, file_url, file_size, file_type, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [record.id, record.taskId, record.fileName, record.fileUrl, record.fileSize, record.fileType, record.uploadedBy, record.uploadedAt]
    );
    return { attachment: record, task: await getTaskById(record.taskId) };
  }

  const db = readJsonDb();
  db.taskAttachments.push(record);
  const task = db.tasks.find(t => t.id === record.taskId);
  if (task) task.updatedAt = nowSqlDatetime();
  writeJsonDb(db);
  return { attachment: record, task: await getTaskById(record.taskId) };
}

async function deleteAttachment(taskId, attId) {
  if (mode === 'mysql') {
    const [rows] = await pool.query('SELECT * FROM task_attachments WHERE id = ? AND task_id = ? LIMIT 1', [attId, taskId]);
    if (rows.length === 0) return null;
    await pool.query('DELETE FROM task_attachments WHERE id = ? AND task_id = ?', [attId, taskId]);
    return { removed: mapAttachmentRow(rows[0]), task: await getTaskById(taskId) };
  }

  const db = readJsonDb();
  const removed = db.taskAttachments.find(a => a.id === attId && a.taskId === taskId);
  if (!removed) return null;
  db.taskAttachments = db.taskAttachments.filter(a => a.id !== attId);
  writeJsonDb(db);
  return { removed, task: await getTaskById(taskId) };
}

async function addComment(comment) {
  const record = { ...comment, createdAt: nowSqlDatetime() };
  if (mode === 'mysql') {
    await pool.query(
      'INSERT INTO task_comments (id, task_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?)',
      [record.id, record.taskId, record.userId, record.content, record.createdAt]
    );
    const task = await getTaskById(record.taskId);
    const created = task.comments.find(c => c.id === record.id) || record;
    return { comment: created, task };
  }

  const db = readJsonDb();
  db.taskComments.push(record);
  const task = db.tasks.find(t => t.id === record.taskId);
  if (task) task.updatedAt = nowSqlDatetime();
  writeJsonDb(db);
  const enrichedTask = await getTaskById(record.taskId);
  const created = enrichedTask.comments.find(c => c.id === record.id) || record;
  return { comment: created, task: enrichedTask };
}

async function deleteComment(taskId, cmtId, userId) {
  if (mode === 'mysql') {
    const [rows] = await pool.query('SELECT * FROM task_comments WHERE id = ? AND task_id = ? LIMIT 1', [cmtId, taskId]);
    if (rows.length === 0) return { found: false };
    if (rows[0].user_id !== userId) return { found: true, forbidden: true };
    await pool.query('DELETE FROM task_comments WHERE id = ? AND task_id = ?', [cmtId, taskId]);
    return { found: true, task: await getTaskById(taskId) };
  }

  const db = readJsonDb();
  const cmt = db.taskComments.find(c => c.id === cmtId && c.taskId === taskId);
  if (!cmt) return { found: false };
  if (cmt.userId !== userId) return { found: true, forbidden: true };
  db.taskComments = db.taskComments.filter(c => c.id !== cmtId);
  writeJsonDb(db);
  return { found: true, task: await getTaskById(taskId) };
}

module.exports = {
  UPLOAD_DIR,
  initDb,
  getDbInfo,
  closeDb,
  listUsers,
  findUserByEmail,
  findUserById,
  createUser,
  listProjectsForUser,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  upsertProjectMember,
  removeProjectMember,
  listTasksByProject,
  getTaskById,
  createTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  addAttachment,
  deleteAttachment,
  addComment,
  deleteComment
};
