import { prisma } from '../db/prisma';
import { Task, TaskStatus } from '../models/task';

export const findTaskById = (id: string): Promise<Task | null> =>
  prisma.task.findUnique({ where: { id } });

export const listTasksByProject = (projectId: string): Promise<Task[]> =>
  prisma.task.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } });

export const insertTask = (data: Omit<Task, 'id' | 'createdAt' | 'status'>): Promise<Task> =>
  prisma.task.create({ data: { ...data, status: 'todo' } });

export const saveTaskStatus = (id: string, status: TaskStatus): Promise<Task> =>
  prisma.task.update({ where: { id }, data: { status } });
