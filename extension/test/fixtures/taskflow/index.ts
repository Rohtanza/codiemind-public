import express from 'express';
import { loadConfig } from './config/env';
import { handleErrors } from './middleware/errorHandler';
import { projectRoutes } from './routes/projectRoutes';
import { taskRoutes } from './routes/taskRoutes';
import { logger } from './utils/logger';

const app = express();
app.use(express.json());
app.use('/tasks', taskRoutes);
app.use('/projects', projectRoutes);
app.use(handleErrors);

const { port } = loadConfig();
app.listen(port, () => logger.info({ port }, 'TaskFlow API listening'));
