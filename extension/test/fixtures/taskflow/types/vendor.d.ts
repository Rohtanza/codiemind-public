// Ambient declarations so the editor type-checks without node_modules installed.
declare module 'express' { const e: any; export default e; export type Request = any; export type Response = any; export type NextFunction = any; export const Router: any; }
declare module 'zod' { export const z: any; }
declare module 'pino' { const pino: any; export default pino; }
declare module 'axios' { const axios: any; export default axios; }
declare module '@prisma/client' { export const PrismaClient: any; }
declare module 'vitest' { export const describe: any; export const it: any; export const expect: any; export const vi: any; }
