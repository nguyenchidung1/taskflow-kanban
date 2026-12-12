const state = {
  token: localStorage.getItem('tf_token') || null,
  currentUser: null,
  users: [],
  projects: [],
  activeProjectId: localStorage.getItem('tf_project') || null,
  tasks: [],
  activeTaskId: null,
  draggedTaskId: null,
  currentView: 'kanban'
};

const PRIORITY_LABELS = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  urgent: 'Khẩn cấp'
};

const MEMBER_ROLES = [
  'Project Manager',
  'Frontend Developer',
  'Backend Developer',
  'UI/UX Designer',
  'QA/Tester',
  'Developer'
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  return parts[parts.length - 1].charAt(0).toUpperCase();
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function showToast(message, isError = false) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function apiRequest(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.token) {
      handleLogout(true);
    }
    throw new Error(data.error || 'Đã xảy ra lỗi khi kết nối máy chủ.');
  }
  return data;
}

// ==================== INITIALIZATION & AUTH ====================
window.addEventListener('DOMContentLoaded', async () => {
  if (state.token) {
    try {
      const { user } = await apiRequest('/api/auth/me');
      state.currentUser = user;
      await enterWorkspace();
      return;
    } catch {
      localStorage.removeItem('tf_token');
      state.token = null;
    }
  }
  showAuthView();
});

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  document.getElementById('tabLoginBtn').classList.toggle('active', isLogin);
  document.getElementById('tabRegisterBtn').classList.toggle('active', !isLogin);
  document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
  document.getElementById('registerForm').classList.toggle('hidden', isLogin);
}

async function quickLogin(email) {
  document.getElementById('loginEmail').value = email;
  document.getElementById('loginPassword').value = '123456';
  switchAuthTab('login');
  await handleLogin(new Event('submit'));
}

async function handleLogin(e) {
  e.preventDefault();
  try {
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const { token, user } = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    state.token = token;
    state.currentUser = user;
    localStorage.setItem('tf_token', token);
    await enterWorkspace();
    showToast(`Xin chào, ${user.fullName}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  try {
    const payload = {
      fullName: document.getElementById('regFullName').value,
      email: document.getElementById('regEmail').value,
      role: document.getElementById('regRole').value,
      password: document.getElementById('regPassword').value
    };
    const { token, user } = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    state.token = token;
    state.currentUser = user;
    localStorage.setItem('tf_token', token);
    await enterWorkspace();
    showToast('Đăng ký tài khoản thành công.');
  } catch (err) {
    showToast(err.message, true);
  }
}

function handleLogout(silent = false) {
  localStorage.removeItem('tf_token');
  state.token = null;
  state.currentUser = null;
  state.projects = [];
  state.tasks = [];
  showAuthView();
  if (!silent) showToast('Đã đăng xuất.');
}

function showAuthView() {
  document.getElementById('authView').classList.remove('hidden');
  document.getElementById('appView').classList.add('hidden');
}

function toggleSidebar(open) {
  document.getElementById('sidebar').classList.toggle('open', open);
  document.getElementById('sidebarOverlay').classList.toggle('hidden', !open);
}

async function enterWorkspace() {
  document.getElementById('authView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');

  const av = document.getElementById('currentUserAvatar');
  av.textContent = getInitials(state.currentUser.fullName);
  av.style.background = state.currentUser.avatarColor || '#4f46e5';
  document.getElementById('currentUserName').textContent = state.currentUser.fullName;
  document.getElementById('currentUserRole').textContent = state.currentUser.role || 'Member';

  try {
    const health = await fetch('/api/health').then(r => r.json());
    document.getElementById('dbStatusBadge').textContent =
      health.db && health.db.mode === 'mysql' ? 'CSDL: MySQL Server' : 'CSDL: JSON Local (Offline)';
  } catch {
    document.getElementById('dbStatusBadge').textContent = 'CSDL: Local';
  }

  await loadInitialData();
}

async function loadInitialData() {
  const [usersRes, projectsRes] = await Promise.all([
    apiRequest('/api/users'),
    apiRequest('/api/projects')
  ]);
  state.users = usersRes.users || [];
  state.projects = projectsRes.projects || [];

  if (!state.projects.some(p => p.id === state.activeProjectId)) {
    state.activeProjectId = state.projects.length ? state.projects[0].id : null;
  }

  renderProjectSidebar();
  if (state.activeProjectId) {
    await selectProject(state.activeProjectId);
  } else {
    state.tasks = [];
    document.getElementById('activeProjectName').textContent = 'Chưa có dự án';
    document.getElementById('activeProjectCode').textContent = '--';
    document.getElementById('activeProjectMeta').textContent = 'Nhấn "+ Tạo mới" để bắt đầu.';
    renderKanbanBoard();
  }
}

// ==================== PROJECTS & MEMBERS ====================
function renderProjectSidebar() {
  const listEl = document.getElementById('projectList');
  listEl.innerHTML = state.projects
    .map(
      p => `
      <li class="project-item ${p.id === state.activeProjectId ? 'active' : ''}" onclick="selectProject('${escapeHtml(p.id)}'); toggleSidebar(false);">
        <span class="project-item-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
        <span class="project-pct">${p.progressPercent || 0}%</span>
      </li>`
    )
    .join('');
}

async function selectProject(projectId) {
  state.activeProjectId = projectId;
  localStorage.setItem('tf_project', projectId);
  renderProjectSidebar();

  const project = state.projects.find(p => p.id === projectId);
  if (!project) return;

  document.getElementById('activeProjectName').textContent = project.name;
  document.getElementById('activeProjectCode').textContent = project.code;
  document.getElementById('activeProjectMeta').textContent =
    `${project.description || 'Không có mô tả'} • ${project.startDate || '...'} → ${project.endDate || '...'}`;

  const members = project.memberDetails || [];
  document.getElementById('memberCountBadge').textContent = members.length;

  document.getElementById('memberAvatarsBar').innerHTML = members
    .map(
      m => `
      <div class="avatar" title="${escapeHtml(m.fullName)} (${escapeHtml(m.memberRole)})" style="background: ${escapeHtml(m.avatarColor)}">
        ${escapeHtml(getInitials(m.fullName))}
      </div>`
    )
    .join('');

  const filterSelect = document.getElementById('filterAssignee');
  const prevFilter = filterSelect.value;
  filterSelect.innerHTML =
    `<option value="all">Tất cả thành viên (${members.length})</option>` +
    `<option value="unassigned">Chưa phân công</option>` +
    members.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.fullName)}</option>`).join('');
  if ([...filterSelect.options].some(o => o.value === prevFilter)) {
    filterSelect.value = prevFilter;
  }

  await loadProjectTasks();
  if (state.currentView === 'stats') {
    await loadProjectStats();
  }
}

function openProjectModal(projectId) {
  const isEdit = Boolean(projectId);
  const project = isEdit ? state.projects.find(p => p.id === projectId) : null;

  document.getElementById('projectModalTitle').textContent = isEdit ? 'Thiết lập Dự án' : 'Tạo Dự án Mới';
  document.getElementById('editProjectIdInput').value = isEdit && project ? project.id : '';
  document.getElementById('projNameInput').value = project ? project.name : '';
  document.getElementById('projCodeInput').value = project ? project.code : '';
  document.getElementById('projStartInput').value = project ? project.startDate || '' : new Date().toISOString().slice(0, 10);
  document.getElementById('projEndInput').value = project ? project.endDate || '' : '2026-12-26';
  document.getElementById('projDescInput').value = project ? project.description || '' : '';

  const deleteBtn = document.getElementById('btnDeleteProject');
  const canDelete = isEdit && project && state.currentUser && project.ownerId === state.currentUser.id;
  deleteBtn.classList.toggle('hidden', !canDelete);

  document.getElementById('projectModal').classList.remove('hidden');
}

function closeProjectModal() {
  document.getElementById('projectModal').classList.add('hidden');
}

async function handleSaveProject(e) {
  e.preventDefault();
  try {
    const projectId = document.getElementById('editProjectIdInput').value;
    const payload = {
      name: document.getElementById('projNameInput').value,
      code: document.getElementById('projCodeInput').value,
      startDate: document.getElementById('projStartInput').value,
      endDate: document.getElementById('projEndInput').value,
      description: document.getElementById('projDescInput').value
    };

    if (projectId) {
      await apiRequest(`/api/projects/${projectId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showToast('Đã cập nhật thông tin dự án.');
    } else {
      const { project } = await apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      state.activeProjectId = project.id;
      showToast('Đã khởi tạo dự án mới.');
    }
    closeProjectModal();
    await loadInitialData();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteProject() {
  const projectId = document.getElementById('editProjectIdInput').value;
  if (!projectId || !confirm('Xóa dự án sẽ xóa toàn bộ công việc liên quan. Bạn chắc chắn?')) return;
  try {
    await apiRequest(`/api/projects/${projectId}`, { method: 'DELETE' });
    closeProjectModal();
    state.activeProjectId = null;
    await loadInitialData();
    showToast('Đã xóa dự án.');
  } catch (err) {
    showToast(err.message, true);
  }
}

function openMembersModal() {
  const project = state.projects.find(p => p.id === state.activeProjectId);
  if (!project) return;

  const userSelect = document.getElementById('addMemberUserSelect');
  userSelect.innerHTML = state.users
    .map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.fullName)} (${escapeHtml(u.email)})</option>`)
    .join('');

  renderMembersListModal(project);
  document.getElementById('membersModal').classList.remove('hidden');
}

function renderMembersListModal(project) {
  const listEl = document.getElementById('projectMembersList');
  const members = project.memberDetails || [];
  listEl.innerHTML = members
    .map(
      m => `
      <li class="list-card-item">
        <div class="user-info">
          <div class="avatar" style="background: ${escapeHtml(m.avatarColor)}">${escapeHtml(getInitials(m.fullName))}</div>
          <div>
            <strong>${escapeHtml(m.fullName)}</strong> ${m.id === project.ownerId ? '<span class="code-pill">Owner</span>' : ''}
            <div style="font-size: 12px; color: #64748b;">${escapeHtml(m.email)}</div>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <select class="quick-status-select" onchange="handleUpdateMemberRole('${escapeHtml(m.id)}', this.value)">
            ${MEMBER_ROLES.map(r => `<option value="${escapeHtml(r)}" ${m.memberRole === r ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
          </select>
          ${m.id !== project.ownerId ? `<button type="button" class="btn btn-danger btn-xs" onclick="handleRemoveMember('${escapeHtml(m.id)}')">Xóa</button>` : ''}
        </div>
      </li>`
    )
    .join('');
}

function closeMembersModal() {
  document.getElementById('membersModal').classList.add('hidden');
}

async function handleAddMember(e) {
  e.preventDefault();
  try {
    const userId = document.getElementById('addMemberUserSelect').value;
    const memberRole = document.getElementById('addMemberRoleSelect').value;
    await apiRequest(`/api/projects/${state.activeProjectId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, memberRole })
    });
    await loadInitialData();
    const updated = state.projects.find(p => p.id === state.activeProjectId);
    renderMembersListModal(updated);
    showToast('Đã cập nhật thành viên dự án.');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleUpdateMemberRole(userId, memberRole) {
  try {
    await apiRequest(`/api/projects/${state.activeProjectId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, memberRole })
    });
    await loadInitialData();
    showToast('Đã cập nhật vai trò thành viên.');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleRemoveMember(userId) {
  try {
    await apiRequest(`/api/projects/${state.activeProjectId}/members/${userId}`, { method: 'DELETE' });
    await loadInitialData();
    const updated = state.projects.find(p => p.id === state.activeProjectId);
    renderMembersListModal(updated);
    showToast('Đã xóa thành viên khỏi dự án.');
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==================== KANBAN BOARD & DRAG/DROP ====================
async function loadProjectTasks() {
  if (!state.activeProjectId) return;
  const { tasks } = await apiRequest(`/api/projects/${state.activeProjectId}/tasks`);
  state.tasks = tasks || [];
  renderKanbanBoard();
}

function resetFilters() {
  document.getElementById('searchInput').value = '';
  document.getElementById('filterPriority').value = 'all';
  document.getElementById('filterAssignee').value = 'all';
  document.getElementById('filterOverdue').checked = false;
  renderKanbanBoard();
}

function renderKanbanBoard() {
  const keyword = document.getElementById('searchInput').value.trim().toLowerCase();
  const priorityFilter = document.getElementById('filterPriority').value;
  const assigneeFilter = document.getElementById('filterAssignee').value;
  const overdueOnly = document.getElementById('filterOverdue').checked;
  const today = new Date().toISOString().slice(0, 10);

  const doneTotal = state.tasks.filter(t => t.status === 'done').length;
  document.getElementById('boardSummaryBadge').textContent = `${doneTotal}/${state.tasks.length} hoàn thành`;

  const filtered = state.tasks.filter(t => {
    const matchKw =
      !keyword ||
      t.title.toLowerCase().includes(keyword) ||
      (t.description || '').toLowerCase().includes(keyword);
    const matchPrio = priorityFilter === 'all' || t.priority === priorityFilter;
    const matchAssignee =
      assigneeFilter === 'all' ||
      (assigneeFilter === 'unassigned' ? !t.assigneeId : t.assigneeId === assigneeFilter);
    const isOverdue = t.status !== 'done' && Boolean(t.deadline) && t.deadline < today;
    const matchOverdue = !overdueOnly || isOverdue;
    return matchKw && matchPrio && matchAssignee && matchOverdue;
  });

  ['todo', 'in_progress', 'done'].forEach(status => {
    const colTasks = filtered.filter(t => t.status === status);
    document.getElementById(`count-${status}`).textContent = colTasks.length;
    const container = document.getElementById(`list-${status}`);

    if (colTasks.length === 0) {
      container.innerHTML = `<div class="empty-col">Chưa có thẻ công việc nào</div>`;
      return;
    }

    container.innerHTML = colTasks
      .map(task => {
        const isOverdue = task.status !== 'done' && Boolean(task.deadline) && task.deadline < today;
        const attCount = (task.attachments || []).length;
        const cmtCount = (task.comments || []).length;
        const assignee = task.assignee;

        return `
        <article
          class="task-card priority-${escapeHtml(task.priority)}"
          draggable="true"
          ondragstart="handleDragStart(event, '${escapeHtml(task.id)}')"
          ondragend="handleDragEnd(event)"
          onclick="openEditTaskModal('${escapeHtml(task.id)}')"
        >
          <div class="task-badges">
            <span class="priority-badge badge-${escapeHtml(task.priority)}">${escapeHtml(PRIORITY_LABELS[task.priority] || task.priority)}</span>
            ${
              task.deadline
                ? `<span class="deadline-tag ${isOverdue ? 'overdue' : ''}">${isOverdue ? 'Quá hạn: ' : ''}${escapeHtml(task.deadline)}</span>`
                : ''
            }
          </div>
          <div class="task-title">${escapeHtml(task.title)}</div>
          ${task.description ? `<div class="task-desc">${escapeHtml(task.description)}</div>` : ''}
          <div class="task-footer">
            <div class="task-meta-icons">
              <span title="Tài liệu đính kèm">📎 ${attCount}</span>
              <span title="Bình luận">💬 ${cmtCount}</span>
              <select
                class="quick-status-select"
                onclick="event.stopPropagation()"
                onchange="moveTaskStatus('${escapeHtml(task.id)}', this.value)"
                aria-label="Chuyển trạng thái"
              >
                <option value="todo" ${task.status === 'todo' ? 'selected' : ''}>To Do</option>
                <option value="in_progress" ${task.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                <option value="done" ${task.status === 'done' ? 'selected' : ''}>Done</option>
              </select>
            </div>
            ${
              assignee
                ? `<div class="assignee-chip" title="${escapeHtml(assignee.fullName)}">
                    <div class="avatar" style="background: ${escapeHtml(assignee.avatarColor)}; width: 24px; height: 24px; font-size: 10.5px;">
                      ${escapeHtml(getInitials(assignee.fullName))}
                    </div>
                  </div>`
                : `<span style="font-size: 11px;">Chưa giao</span>`
            }
          </div>
        </article>`;
      })
      .join('');
  });
}

function handleDragStart(event, taskId) {
  state.draggedTaskId = taskId;
  event.dataTransfer.setData('text/plain', taskId);
  setTimeout(() => event.target.classList.add('dragging'), 0);
}

function handleDragEnd(event) {
  event.target.classList.remove('dragging');
  document.querySelectorAll('.kanban-column').forEach(col => col.classList.remove('drag-over'));
}

function handleDragOver(event) {
  event.preventDefault();
  event.currentTarget.classList.add('drag-over');
}

function handleDragLeave(event) {
  event.currentTarget.classList.remove('drag-over');
}

async function handleDrop(event, newStatus) {
  event.preventDefault();
  event.currentTarget.classList.remove('drag-over');
  const taskId = event.dataTransfer.getData('text/plain') || state.draggedTaskId;
  if (taskId) await moveTaskStatus(taskId, newStatus);
}

async function moveTaskStatus(taskId, newStatus) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task || task.status === newStatus) return;

  const previousStatus = task.status;
  task.status = newStatus;
  renderKanbanBoard();

  try {
    await apiRequest(`/api/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus })
    });
    const projectsRes = await apiRequest('/api/projects');
    state.projects = projectsRes.projects || [];
    renderProjectSidebar();
  } catch (err) {
    task.status = previousStatus;
    renderKanbanBoard();
    showToast(err.message, true);
  }
}

// ==================== TASK MODAL, ATTACHMENTS & COMMENTS ====================
function populateAssigneeOptions() {
  const project = state.projects.find(p => p.id === state.activeProjectId);
  const members = project ? project.memberDetails || [] : state.users;
  const select = document.getElementById('taskAssigneeInput');
  select.innerHTML =
    `<option value="">-- Chưa phân công --</option>` +
    members.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.fullName)} (${escapeHtml(m.memberRole || m.role)})</option>`).join('');
}

function openCreateTaskModal(defaultStatus = 'todo') {
  if (!state.activeProjectId) {
    showToast('Vui lòng tạo dự án trước khi thêm công việc.', true);
    return;
  }
  state.activeTaskId = null;
  populateAssigneeOptions();

  document.getElementById('taskModalTitle').textContent = 'Thêm Công việc Mới';
  document.getElementById('taskIdInput').value = '';
  document.getElementById('taskTitleInput').value = '';
  document.getElementById('taskStatusInput').value = defaultStatus;
  document.getElementById('taskPriorityInput').value = 'medium';
  document.getElementById('taskAssigneeInput').value = state.currentUser ? state.currentUser.id : '';
  document.getElementById('taskDeadlineInput').value = new Date().toISOString().slice(0, 10);
  document.getElementById('taskDescInput').value = '';
  document.getElementById('btnDeleteTask').classList.add('hidden');
  document.getElementById('taskExtraSection').classList.add('hidden');
  document.getElementById('taskModal').classList.remove('hidden');
}

function openEditTaskModal(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  state.activeTaskId = taskId;
  populateAssigneeOptions();

  document.getElementById('taskModalTitle').textContent = 'Chi tiết & Cập nhật Công việc';
  document.getElementById('taskIdInput').value = task.id;
  document.getElementById('taskTitleInput').value = task.title;
  document.getElementById('taskStatusInput').value = task.status;
  document.getElementById('taskPriorityInput').value = task.priority;
  document.getElementById('taskAssigneeInput').value = task.assigneeId || '';
  document.getElementById('taskDeadlineInput').value = task.deadline || '';
  document.getElementById('taskDescInput').value = task.description || '';

  document.getElementById('btnDeleteTask').classList.remove('hidden');
  document.getElementById('taskExtraSection').classList.remove('hidden');

  renderTaskAttachments(task);
  renderTaskComments(task);
  document.getElementById('taskModal').classList.remove('hidden');
}

function closeTaskModal() {
  document.getElementById('taskModal').classList.add('hidden');
}

async function handleSaveTask(e) {
  e.preventDefault();
  try {
    const taskId = document.getElementById('taskIdInput').value;
    const payload = {
      projectId: state.activeProjectId,
      title: document.getElementById('taskTitleInput').value,
      status: document.getElementById('taskStatusInput').value,
      priority: document.getElementById('taskPriorityInput').value,
      assigneeId: document.getElementById('taskAssigneeInput').value || null,
      deadline: document.getElementById('taskDeadlineInput').value,
      description: document.getElementById('taskDescInput').value
    };

    if (taskId) {
      await apiRequest(`/api/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify(payload) });
      showToast('Đã cập nhật công việc.');
    } else {
      await apiRequest('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Đã tạo công việc mới.');
    }
    closeTaskModal();
    await loadInitialData();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteTask() {
  if (!state.activeTaskId || !confirm('Bạn chắc chắn muốn xóa thẻ công việc này?')) return;
  try {
    await apiRequest(`/api/tasks/${state.activeTaskId}`, { method: 'DELETE' });
    closeTaskModal();
    await loadInitialData();
    showToast('Đã xóa công việc.');
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderTaskAttachments(task) {
  const list = task.attachments || [];
  document.getElementById('attachmentCount').textContent = list.length;
  const ul = document.getElementById('attachmentList');
  if (list.length === 0) {
    ul.innerHTML = `<li style="font-size: 12.5px; color: #94a3b8;">Chưa có tài liệu đính kèm.</li>`;
    return;
  }
  ul.innerHTML = list
    .map(
      a => `
      <li class="list-card-item">
        <div>
          <a href="${escapeHtml(a.fileUrl)}" target="_blank" rel="noopener" style="font-weight: 600; color: #4f46e5; text-decoration: none;">
            ${escapeHtml(a.fileName)}
          </a>
          <span style="font-size: 11.5px; color: #64748b; margin-left: 6px;">(${escapeHtml(formatBytes(a.fileSize))})</span>
        </div>
        <button type="button" class="btn btn-danger btn-xs" onclick="handleDeleteAttachment('${escapeHtml(a.id)}')">Xóa</button>
      </li>`
    )
    .join('');
}

function handleUploadAttachment(event) {
  const file = event.target.files[0];
  if (!file || !state.activeTaskId) return;
  if (file.size > 10 * 1024 * 1024) {
    showToast('File vượt quá 10MB.', true);
    event.target.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    try {
      await apiRequest(`/api/tasks/${state.activeTaskId}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          fileType: file.type,
          fileSize: file.size,
          dataUrl: reader.result
        })
      });
      await loadProjectTasks();
      const updated = state.tasks.find(t => t.id === state.activeTaskId);
      if (updated) renderTaskAttachments(updated);
      event.target.value = '';
      showToast('Đã tải file đính kèm.');
    } catch (err) {
      showToast(err.message, true);
    }
  };
  reader.readAsDataURL(file);
}

async function handleDeleteAttachment(attId) {
  if (!state.activeTaskId) return;
  try {
    await apiRequest(`/api/tasks/${state.activeTaskId}/attachments/${attId}`, { method: 'DELETE' });
    await loadProjectTasks();
    const updated = state.tasks.find(t => t.id === state.activeTaskId);
    if (updated) renderTaskAttachments(updated);
    showToast('Đã xóa file đính kèm.');
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderTaskComments(task) {
  const comments = task.comments || [];
  const ul = document.getElementById('commentList');
  if (comments.length === 0) {
    ul.innerHTML = `<li style="font-size: 12.5px; color: #94a3b8;">Chưa có bình luận nào.</li>`;
    return;
  }
  ul.innerHTML = comments
    .map(c => {
      const canDelete = state.currentUser && c.userId === state.currentUser.id;
      return `
      <li class="list-card-item" style="align-items: flex-start;">
        <div>
          <div style="font-size: 12px; color: #475569; margin-bottom: 3px;">
            <strong>${escapeHtml(c.userName || 'Thành viên')}</strong> • ${escapeHtml(c.createdAt)}
          </div>
          <div>${escapeHtml(c.content)}</div>
        </div>
        ${canDelete ? `<button type="button" class="btn btn-ghost btn-xs" onclick="handleDeleteComment('${escapeHtml(c.id)}')">Xóa</button>` : ''}
      </li>`;
    })
    .join('');
}

async function handleAddComment() {
  const input = document.getElementById('newCommentInput');
  const content = input.value.trim();
  if (!content || !state.activeTaskId) return;

  try {
    await apiRequest(`/api/tasks/${state.activeTaskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content })
    });
    input.value = '';
    await loadProjectTasks();
    const updated = state.tasks.find(t => t.id === state.activeTaskId);
    if (updated) renderTaskComments(updated);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteComment(cmtId) {
  if (!state.activeTaskId) return;
  try {
    await apiRequest(`/api/tasks/${state.activeTaskId}/comments/${cmtId}`, { method: 'DELETE' });
    await loadProjectTasks();
    const updated = state.tasks.find(t => t.id === state.activeTaskId);
    if (updated) renderTaskComments(updated);
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==================== DASHBOARD STATS ====================
async function switchWorkspaceView(view) {
  state.currentView = view;
  const isKanban = view === 'kanban';
  document.getElementById('btnViewKanban').classList.toggle('active', isKanban);
  document.getElementById('btnViewStats').classList.toggle('active', !isKanban);
  document.getElementById('kanbanSection').classList.toggle('hidden', !isKanban);
  document.getElementById('filterBar').classList.toggle('hidden', !isKanban);
  document.getElementById('statsSection').classList.toggle('hidden', isKanban);

  if (!isKanban) {
    await loadProjectStats();
  }
}

function renderProgressBars(containerId, items, total) {
  const safeTotal = total || 1;
  document.getElementById(containerId).innerHTML = items
    .map(item => {
      const pct = Math.round((item.count / safeTotal) * 100);
      return `
      <div class="progress-row">
        <div class="progress-label">
          <span>${escapeHtml(item.label)}</span>
          <strong>${item.count} (${pct}%)</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${pct}%; background: ${item.color};"></div>
        </div>
      </div>`;
    })
    .join('');
}

function renderDonutSvg(stats) {
  const total = stats.totalTasks || 0;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  if (total === 0) {
    return `
      <svg viewBox="0 0 140 140" width="140" height="140">
        <circle cx="70" cy="70" r="${radius}" fill="none" stroke="#e2e8f0" stroke-width="18"></circle>
        <text x="70" y="75" text-anchor="middle" font-size="18" font-weight="800" fill="#64748b">0%</text>
      </svg>`;
  }

  const segments = [
    { count: stats.byStatus.done, color: '#10b981' },
    { count: stats.byStatus.in_progress, color: '#2563eb' },
    { count: stats.byStatus.todo, color: '#94a3b8' }
  ];

  let offset = 0;
  const arcs = segments
    .filter(s => s.count > 0)
    .map(s => {
      const len = (s.count / total) * circumference;
      const svgArc = `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="${s.color}" stroke-width="18"
        stroke-dasharray="${len} ${circumference - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 70 70)"></circle>`;
      offset += len;
      return svgArc;
    })
    .join('');

  return `
    <svg viewBox="0 0 140 140" width="140" height="140">
      <circle cx="70" cy="70" r="${radius}" fill="none" stroke="#f1f5f9" stroke-width="18"></circle>
      ${arcs}
      <text x="70" y="70" text-anchor="middle" font-size="20" font-weight="800" fill="#0f172a">${stats.completionRate}%</text>
      <text x="70" y="88" text-anchor="middle" font-size="10.5" fill="#64748b">Hoàn thành</text>
    </svg>`;
}

async function loadProjectStats() {
  if (!state.activeProjectId) return;
  try {
    const stats = await apiRequest(`/api/projects/${state.activeProjectId}/stats`);
    document.getElementById('statTotal').textContent = stats.totalTasks;
    document.getElementById('statCompletion').textContent = `${stats.completionRate}%`;
    document.getElementById('statInProgress').textContent = stats.byStatus.in_progress;
    document.getElementById('statOverdue').textContent = stats.overdueCount;

    document.getElementById('statusDonutChart').innerHTML = renderDonutSvg(stats);

    renderProgressBars(
      'statusBreakdownBars',
      [
        { label: 'Hoàn thành (Done)', count: stats.byStatus.done, color: '#10b981' },
        { label: 'Đang thực hiện (In Progress)', count: stats.byStatus.in_progress, color: '#2563eb' },
        { label: 'Cần làm (To Do)', count: stats.byStatus.todo, color: '#64748b' }
      ],
      stats.totalTasks
    );

    renderProgressBars(
      'priorityBreakdownBars',
      [
        { label: 'Khẩn cấp (Urgent)', count: stats.byPriority.urgent, color: '#ef4444' },
        { label: 'Cao (High)', count: stats.byPriority.high, color: '#f59e0b' },
        { label: 'Trung bình (Medium)', count: stats.byPriority.medium, color: '#0284c7' },
        { label: 'Thấp (Low)', count: stats.byPriority.low, color: '#94a3b8' }
      ],
      stats.totalTasks
    );

    const alertContainer = document.getElementById('deadlineAlertsList');
    const alerts = [
      ...(stats.overdueTasks || []).map(t => ({ ...t, kind: 'overdue' })),
      ...(stats.upcomingTasks || []).map(t => ({ ...t, kind: 'upcoming' }))
    ];
    if (alerts.length === 0) {
      alertContainer.innerHTML = `<div class="empty-col">Không có công việc nào quá hạn hoặc sắp đến hạn.</div>`;
    } else {
      alertContainer.innerHTML = alerts
        .map(
          t => `
          <div class="alert-item ${t.kind === 'upcoming' ? 'upcoming' : ''}" onclick="openEditTaskModal('${escapeHtml(t.id)}')">
            <div>
              <strong>${escapeHtml(t.title)}</strong>
              <div style="font-size: 12px; color: #64748b;">
                Phụ trách: ${escapeHtml(t.assignee ? t.assignee.fullName : 'Chưa giao')}
              </div>
            </div>
            <span class="deadline-tag ${t.kind === 'overdue' ? 'overdue' : ''}">
              ${t.kind === 'overdue' ? 'Quá hạn' : 'Sắp hạn'}: ${escapeHtml(t.deadline)}
            </span>
          </div>`
        )
        .join('');
    }

    document.getElementById('memberStatsTableBody').innerHTML = (stats.memberStats || [])
      .map(
        m => `
        <tr>
          <td>
            <div style="display: flex; align-items: center; gap: 8px;">
              <div class="avatar" style="background: ${escapeHtml(m.avatarColor)}; width: 26px; height: 26px; font-size: 11px;">
                ${escapeHtml(getInitials(m.fullName))}
              </div>
              <strong>${escapeHtml(m.fullName)}</strong>
            </div>
          </td>
          <td>${escapeHtml(m.memberRole)}</td>
          <td>${m.todo}</td>
          <td>${m.inProgress}</td>
          <td><strong>${m.completed}</strong></td>
          <td style="color: ${m.overdue > 0 ? '#dc2626' : '#64748b'}; font-weight: 600;">${m.overdue}</td>
          <td>
            <div style="display: flex; align-items: center; gap: 8px;">
              <div class="progress-track" style="width: 90px;">
                <div class="progress-fill" style="width: ${m.completionRate}%; background: #4f46e5;"></div>
              </div>
              <strong>${m.completionRate}%</strong>
            </div>
          </td>
        </tr>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}
