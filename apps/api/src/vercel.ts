// Função da Vercel. O scripts/vercel-build.mjs empacota este arquivo com o
// esbuild e copia o index.html do front para o lado dele (rota /p/:code).
import { readFile } from 'node:fs/promises';
import { getRequestListener } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createProductionServices } from './services.ts';

const services = createProductionServices(loadConfig(process.env));

let indexHtml: Promise<string> | null = null;
services.loadIndexHtml = () => (indexHtml ??= readFile(new URL('./index.html', import.meta.url), 'utf8'));

export default getRequestListener(createApp(services).fetch);
