import { getConfig } from './config/env.js';
import { createApp } from './app.js';

const config = getConfig();
const app = createApp(config);
const { dbAdapter } = app.locals;

// Render (e a maioria dos proxies/containers) exige bind explícito em 0.0.0.0.
// Sem o host, o Node pode escutar apenas em IPv6 (::) e o health check falha.
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(config.port, HOST, async () => {
  const db = await dbAdapter.checkHealth();
  console.log(`[Tutor ENEM IC] Servidor ativo em http://${HOST}:${config.port}`);
  console.log(`[Tutor ENEM IC] Provedor de IA padrão: ${config.ai.provider}`);
  console.log(
    db.connected
      ? `[Tutor ENEM IC] Banco (${db.engine}) conectado com sucesso`
      : `[Tutor ENEM IC] Aviso banco (${db.engine}): ${db.error}`
  );
  const ephemeralSqlite =
    config.db.engine === 'sqlite' &&
    (config.db.sqlitePath === ':memory:' ||
      String(config.db.sqlitePath || '').startsWith('/tmp/') ||
      (config.nodeEnv === 'production' && Boolean(process.env.RENDER)));
  if (ephemeralSqlite) {
    console.warn(
      '[Tutor ENEM IC] AVISO: SQLite em armazenamento efêmero. Contas e redações serão perdidas ao reiniciar/redeployar. Para produção, use DB_ENGINE=mysql com DATABASE_URL ou um disco persistente.'
    );
  }
});

server.on('error', (error) => {
  console.error('[Tutor ENEM IC] Erro ao iniciar o servidor HTTP:', error);
  process.exit(1);
});

async function shutdown(signal) {
  console.log(`\n[Tutor ENEM IC] Encerrando (${signal})...`);
  server.close(async () => {
    await dbAdapter.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
