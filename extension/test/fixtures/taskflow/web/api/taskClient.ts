import { Task, TaskStatus } from '../../models/task';

const API_BASE = '/api';

export const fetchProjectTasks = async (projectId: string): Promise<Task[]> => {
  const res = await fetch(`${API_BASE}/projects/${projectId}/tasks`, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`Could not load tasks (${res.status})`);
  }
  return res.json();
};

export const updateTaskStatus = async (taskId: string, status: TaskStatus): Promise<Task> => {
  const res = await fetch(`${API_BASE}/tasks/${taskId}/status`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    throw new Error(`Could not update task ${taskId} (${res.status})`);
  }
  return res.json();
};
