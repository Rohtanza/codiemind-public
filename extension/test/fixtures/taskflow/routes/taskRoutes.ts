import { Router } from 'express';
import { createTaskSchema, updateStatusSchema } from '../schemas/taskSchemas';
import { changeStatus, createTask } from '../services/taskService';
import { requireUser } from '../middleware/auth';

export const taskRoutes = Router();

taskRoutes.post('/', requireUser, async (req, res) => {
  const input = createTaskSchema.parse(req.body);
  res.status(201).json(await createTask(input));
});

taskRoutes.patch('/:id/status', requireUser, async (req, res) => {
  const { status } = updateStatusSchema.parse(req.body);
  res.json(await changeStatus(req.params.id, status));
});
