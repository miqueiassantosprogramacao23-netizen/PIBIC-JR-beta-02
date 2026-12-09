import { getConfig } from './config/env.js';
import { createApp } from './app.js';

const config = getConfig();
const app = createApp(config);
const { dbAdapter } = app.locals;

const server = app.listen(config.port, async () => {
  const db = await dbAdapter.checkHealth();
  console.log(`[Tutor ENEM IC] Servidor ativo em http://localhost:${config.port}`);
  console.log(`[Tutor ENEM IC] Provedor de IA padrão: ${config.ai.provider}`);
  console.log(
    db.connected
      ? `[Tutor ENEM IC] Banco (${db.engine}) conectado com sucesso`
      : `[Tutor ENEM IC] Aviso banco (${db.engine}): ${db.error}`
  );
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
