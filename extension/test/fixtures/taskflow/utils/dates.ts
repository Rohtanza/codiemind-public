export const isOverdue = (dueDate: Date | null, now: Date = new Date()): boolean =>
  dueDate !== null && dueDate.getTime() < now.getTime();

export const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
