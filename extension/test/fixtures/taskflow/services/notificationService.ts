import axios from 'axios';
import { loadConfig } from '../config/env';
import { Task } from '../models/task';
import { logger } from '../utils/logger';

export const sendDueReminder = async (task: Task): Promise<void> => {
  const { reminderWebhookUrl } = loadConfig();
  try {
    await axios.post(reminderWebhookUrl, { taskId: task.id, title: task.title, dueDate: task.dueDate });
  } catch (err: unknown) {
    logger.warn({ err, taskId: task.id }, 'reminder webhook failed');
  }
};
