import { z } from 'zod';

export const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().min(1).max(200),
  assigneeId: z.string().uuid().nullable().default(null),
  dueDate: z.coerce.date().nullable().default(null),
});

export const updateStatusSchema = z.object({
  status: z.enum(['todo', 'in_progress', 'done']),
});
