// Ponto de entrada da Vercel: o Hono exportado como default vira Vercel Functions.
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createProductionServices } from './services.ts';

const app = createApp(createProductionServices(loadConfig(process.env)));

export default app;
