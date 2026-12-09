import mysql from 'mysql2/promise';

let pool = null;
let lastDbError = null;

export function buildPoolOptions(dbConfig) {
  if (dbConfig.url) {
    return {
      uri: dbConfig.url,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      connectTimeout: 8000,
      ...(dbConfig.ssl ? { ssl: { rejectUnauthorized: false } } : {})
    };
  }

  return {
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    connectTimeout: 8000,
    ...(dbConfig.ssl ? { ssl: { rejectUnauthorized: false } } : {})
  };
}

export function initDbPool(dbConfig) {
  if (pool) return pool;
  const opts = buildPoolOptions(dbConfig);
  pool = opts.uri ? mysql.createPool(opts.uri) : mysql.createPool(opts);
  return pool;
}

export async function checkDbHealth(dbConfig) {
  try {
    const activePool = initDbPool(dbConfig);
    await activePool.query('SELECT 1 AS ok');
    lastDbError = null;
    return { connected: true, error: null };
  } catch (error) {
    lastDbError = error.message;
    return { connected: false, error: error.message };
  }
}

export function getDbPool(dbConfig) {
  return initDbPool(dbConfig);
}

export function getLastDbError() {
  return lastDbError;
}

export async function closeDbPool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
