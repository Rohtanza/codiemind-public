"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendOverdueReminders = exports.createTask = void 0;
exports.changeStatus = changeStatus;
const taskRepository_1 = require("../repositories/taskRepository");
const dates_1 = require("../utils/dates");
const notificationService_1 = require("./notificationService");
const createTask = async (input) => {
    return (0, taskRepository_1.insertTask)(input);
};
exports.createTask = createTask;
async function changeStatus(id, status) {
    const task = await (0, taskRepository_1.findTaskById)(id);
    if (task) {
        if (task.status !== status) {
            console.log('status change', id, task.status, '->', status);
            return (0, taskRepository_1.saveTaskStatus)(id, status);
        }
        return task;
    }
    throw new Error(`Task ${id} not found`);
}
const sendOverdueReminders = async (projectId) => {
    const tasks = await (0, taskRepository_1.listTasksByProject)(projectId);
    const overdue = tasks.filter((t) => (0, dates_1.isOverdue)(t.dueDate) && t.status !== 'done');
    await Promise.all(overdue.map(notificationService_1.sendDueReminder));
    return overdue.length;
};
exports.sendOverdueReminders = sendOverdueReminders;
//# sourceMappingURL=taskService.js.map