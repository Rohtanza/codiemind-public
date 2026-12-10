import { Task } from '../../models/task';
import { isOverdue } from '../../utils/dates';

export interface BadgeView {
  label: string;
  tone: 'neutral' | 'warning' | 'success';
}

export const buildTaskBadge = (task: Task): BadgeView => {
  if (task.status === 'done') {
    return { label: 'Done', tone: 'success' };
  }
  if (isOverdue(task.dueDate)) {
    return { label: 'Overdue', tone: 'warning' };
  }
  return { label: task.status === 'in_progress' ? 'In progress' : 'To do', tone: 'neutral' };
};
