/** Compute real-time progress and workload statistics for a project. */
function buildProjectStats(project, tasks) {
  const today = new Date().toISOString().slice(0, 10);
  const inThreeDays = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const byStatus = { todo: 0, in_progress: 0, done: 0 };
  const byPriority = { low: 0, medium: 0, high: 0, urgent: 0 };

  for (const t of tasks) {
    if (byStatus[t.status] !== undefined) byStatus[t.status] += 1;
    if (byPriority[t.priority] !== undefined) byPriority[t.priority] += 1;
  }

  const overdueTasks = tasks.filter(t => t.status !== 'done' && t.deadline && t.deadline < today);
  const upcomingTasks = tasks.filter(
    t => t.status !== 'done' && t.deadline && t.deadline >= today && t.deadline <= inThreeDays
  );

  const memberStats = (project.memberDetails || []).map(member => {
    const assigned = tasks.filter(t => t.assigneeId === member.id);
    const completed = assigned.filter(t => t.status === 'done').length;
    const inProgress = assigned.filter(t => t.status === 'in_progress').length;
    const todo = assigned.filter(t => t.status === 'todo').length;
    const overdue = assigned.filter(t => t.status !== 'done' && t.deadline && t.deadline < today).length;

    return {
      userId: member.id,
      fullName: member.fullName,
      memberRole: member.memberRole,
      avatarColor: member.avatarColor,
      totalAssigned: assigned.length,
      completed,
      inProgress,
      todo,
      overdue,
      completionRate: assigned.length ? Math.round((completed / assigned.length) * 100) : 0
    };
  });

  const totalTasks = tasks.length;
  return {
    totalTasks,
    completionRate: totalTasks ? Math.round((byStatus.done / totalTasks) * 100) : 0,
    byStatus,
    byPriority,
    overdueCount: overdueTasks.length,
    overdueTasks,
    upcomingTasks,
    memberStats
  };
}

module.exports = { buildProjectStats };
