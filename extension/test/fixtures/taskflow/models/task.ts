export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  assigneeId: string | null;
  dueDate: Date | null;
  createdAt: Date;
}

export interface Project {
  id: string;
  name: string;
  ownerId: string;
}
