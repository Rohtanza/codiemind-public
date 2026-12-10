import { Router } from 'express';
import { requireUser } from '../middleware/auth';
import { listTasksByProject } from '../repositories/taskRepository';
import { sendOverdueReminders } from '../services/taskService';

export const projectRoutes = Router();

projectRoutes.get('/:id/tasks', requireUser, async (req, res) => {
  res.json(await listTasksByProject(req.params.id));
});

projectRoutes.post('/:id/reminders', requireUser, async (req, res) => {
  res.json({ sent: await sendOverdueReminders(req.params.id) });
});
