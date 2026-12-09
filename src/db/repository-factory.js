import { EssayRepository } from './repository.js';
import { SqliteEssayRepository } from './sqlite-repository.js';
import { checkDbHealth, closeDbPool } from './pool.js';

export function createRepository(dbConfig) {
  if (dbConfig.engine === 'mysql') {
    const repo = new EssayRepository(dbConfig);
    return {
      engine: 'mysql',
      repository: repo,
      async checkHealth() {
        const res = await checkDbHealth(dbConfig);
        return { engine: 'mysql', ...res };
      },
      async close() {
        await closeDbPool();
      }
    };
  }

  const sqliteRepo = new SqliteEssayRepository(dbConfig);
  return {
    engine: 'sqlite',
    repository: sqliteRepo,
    async checkHealth() {
      return sqliteRepo.checkHealth();
    },
    async close() {
      await sqliteRepo.close();
    }
  };
}
