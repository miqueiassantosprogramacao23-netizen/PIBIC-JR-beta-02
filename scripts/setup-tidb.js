import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(rootDir, '.env.tidb');

try {
  await fs.access(envFile);
  dotenv.config({ path: envFile });
} catch {
  // .env.tidb é opcional; também aceita variáveis DB_* já exportadas no shell.
}

function readConfig() {
  const host = process.env.DB_HOST || process.env.TIDB_HOST;
  const port = Number.parseInt(process.env.DB_PORT || process.env.TIDB_PORT || '4000', 10);
  const user = process.env.DB_USER || process.env.TIDB_USER;
  const password = process.env.DB_PASSWORD || process.env.TIDB_PASSWORD;
  const database = process.env.DB_NAME || process.env.TIDB_DATABASE || 'enem_tutor_ic';
  const ssl = String(process.env.DB_SSL ?? 'true').toLowerCase() !== 'false';

  const missing = [];
  if (!host) missing.push('DB_HOST');
  if (!user) missing.push('DB_USER');
  if (!password) missing.push('DB_PASSWORD');

  if (missing.length > 0) {
    throw new Error(
      `Variáveis ausentes: ${missing.join(', ')}. Crie o arquivo .env.tidb na raiz do projeto ` +
        'com DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME e DB_SSL=true.'
    );
  }

  if (!Number.isFinite(port) || port <= 0) {
    throw new Error('DB_PORT inválido. No TiDB Cloud use 4000.');
  }

  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('DB_NAME deve conter apenas letras, números e underline.');
  }

  return { host, port, user, password, database, ssl };
}

export function sanitizeSchema(sql) {
  return sql
    .replace(/CREATE\s+DATABASE\s+IF\s+NOT\s+EXISTS[\s\S]*?;/gi, '')
    .replace(/^\s*USE\s+[^;]+;\s*$/gim, '')
    .trim();
}

async function main() {
  const config = readConfig();
  const schemaPath = path.join(rootDir, 'database', 'schema.sql');
  const schemaRaw = await fs.readFile(schemaPath, 'utf8');
  const schemaSql = sanitizeSchema(schemaRaw);

  const connection = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    connectTimeout: 15000,
    multipleStatements: true,
    ...(config.ssl ? { ssl: { rejectUnauthorized: false } } : {})
  });

  try {
    console.log(`Conectado ao TiDB Cloud em ${config.host}:${config.port}.`);
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await connection.changeUser({ database: config.database });
    console.log(`Banco "${config.database}" pronto. Importando database/schema.sql...`);

    await connection.query(schemaSql);

    const [tableRows] = await connection.query('SHOW TABLES');
    const tables = tableRows.map((row) => Object.values(row)[0]);
    const requiredTables = [
      'users',
      'oauth_accounts',
      'essay_themes',
      'tutor_sessions',
      'essay_submissions',
      'tutor_messages',
      'competency_evaluations'
    ];
    const missingTables = requiredTables.filter((table) => !tables.includes(table));
    if (missingTables.length > 0) {
      throw new Error(`Tabelas ausentes após importação: ${missingTables.join(', ')}`);
    }

    const [themeRows] = await connection.query('SELECT COUNT(*) AS total FROM essay_themes');
    const totalThemes = Number(themeRows[0]?.total ?? 0);

    console.log('Importação concluída com sucesso.');
    console.log(`Tabelas criadas/verificadas: ${tables.length}. Temas cadastrados: ${totalThemes}.`);
    console.log('Agora use estes mesmos DB_* no Render (DB_ENGINE=mysql e DB_SSL=true).');
  } finally {
    await connection.end();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(`Falha ao preparar o TiDB Cloud: ${error.message}`);
    process.exitCode = 1;
  });
}
