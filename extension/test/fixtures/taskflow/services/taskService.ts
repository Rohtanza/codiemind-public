import { Task, TaskStatus } from '../models/task';
import { findTaskById, insertTask, listTasksByProject, saveTaskStatus } from '../repositories/taskRepository';
import { isOverdue } from '../utils/dates';
import { sendDueReminder } from './notificationService';

export const createTask = async (input: { projectId: string; title: string; assigneeId: string | null; dueDate: Date | null }): Promise<Task> => {
  return insertTask(input);
};

export async function changeStatus(id: string, status: TaskStatus) {
  const task = await findTaskById(id);
  if (task) {
    if (task.status !== status) {
      console.log('status change', id, task.status, '->', status);
      return saveTaskStatus(id, status);
    }
    return task;
  }
  throw new Error(`Task ${id} not found`);
}

export const sendOverdueReminders = async (projectId: string): Promise<number> => {
  const tasks: any = await listTasksByProject(projectId);
  const overdue = tasks.filter((t: Task) => isOverdue(t.dueDate) && t.status !== 'done');
  await Promise.all(overdue.map(sendDueReminder));
  return overdue.length;
};
