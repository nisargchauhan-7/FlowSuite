import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDb, disconnectDb } from './db/connect.js';
import { startMaintenanceJob } from './jobs/maintenance.js';
import { logger } from './lib/logger.js';
import { captureException, initMonitoring } from './lib/monitoring.js';
import { ensurePlans } from './services/entitlements.js';
import { mailEnabled } from './services/mailer.js';

async function main() {
  await initMonitoring();
  await connectDb();
  logger.info('database connected', { uri: env.mongoUri.replace(/\/\/[^@]*@/, '//***@') });
  if (env.seedPlans) await ensurePlans();

  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info(`FlowSuite API on :${env.port}`, { env: env.nodeEnv, billing: env.billingMode, email: mailEnabled() ? 'smtp' : 'log-only' });
    logger.info(`API docs at http://localhost:${env.port}/api/docs`);
  });
  const stopJob = startMaintenanceJob();

  const shutdown = async (signal) => {
    logger.info(`${signal} received, shutting down`);
    stopJob();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
    server.closeAllConnections?.(); // open live-update streams would otherwise hold the server open
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (error) => {
  logger.error('unhandled promise rejection', { error });
  captureException(error instanceof Error ? error : new Error(String(error)));
});

main().catch((error) => {
  logger.error('failed to start', { error: error.message });
  process.exit(1);
});
