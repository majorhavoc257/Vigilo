import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './db.js';
import authRoutes from './routes/auth.js';
import monitorRoutes from './routes/monitors.js';
import publicRoutes from './routes/public.js';
import settingsRoutes from './routes/settings.js';
import { openapi } from './openapi.js';
import { scheduler } from './monitor.js';

const PORT = Number(process.env.PORT ?? 3100);
const HOST = process.env.HOST ?? '0.0.0.0';
const here = dirname(fileURLToPath(import.meta.url));
// dist/server/index.js → dist/web ; server/index.ts (dev) → dist/web
const WEB_DIR = [join(here, '../web'), join(here, '../dist/web')].find((p) => existsSync(join(p, 'index.html')));

const app = Fastify({
  trustProxy: true,
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  disableRequestLogging: true,
});

await app.register(cookie);
app.addHook('onSend', async (req, reply) => {
  reply.header('x-content-type-options', 'nosniff');
  reply.header('referrer-policy', 'strict-origin-when-cross-origin');
  if (req.url.startsWith('/admin')) reply.header('x-frame-options', 'DENY');
});

app.get('/healthz', async () => ({ ok: true }));
app.get('/api/v1/openapi.json', async () => openapi);

await app.register(publicRoutes);
await app.register(authRoutes);
await app.register(settingsRoutes);
await app.register(monitorRoutes);

if (WEB_DIR) {
  await app.register(fastifyStatic, { root: WEB_DIR, wildcard: false, index: false });
  const spa = (_req: unknown, reply: { sendFile: (f: string) => unknown; header: (k: string, v: string) => unknown }) => {
    reply.header('cache-control', 'no-cache');
    return reply.sendFile('index.html');
  };
  app.get('/', spa as never);
  app.get('/admin', spa as never);
  app.get('/admin/*', spa as never);
  app.get('/*', (req, reply) => {
    const p = (req.params as { '*': string })['*'];
    if (p.startsWith('api/')) return reply.code(404).send({ error: 'not_found', message: 'No such endpoint.' });
    const file = join(WEB_DIR, p);
    if (!file.startsWith(WEB_DIR) || !existsSync(file)) return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
    return reply.sendFile(p);
  });
} else {
  app.get('/', async () => ({ message: 'Vigilo API is running. Build the web UI with `npm run build`.' }));
}

app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not_found', message: 'Not found.' }));

scheduler.start();
await app.listen({ port: PORT, host: HOST });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    scheduler.stopAll();
    await app.close();
    process.exit(0);
  });
}
