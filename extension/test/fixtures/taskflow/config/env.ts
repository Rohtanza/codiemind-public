export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  reminderWebhookUrl: string;
}

export const loadConfig = (): AppConfig => ({
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/taskflow',
  jwtSecret: process.env.JWT_SECRET ?? 'change-me',
  reminderWebhookUrl: process.env.REMINDER_WEBHOOK_URL ?? 'https://hooks.example.com/taskflow',
});
