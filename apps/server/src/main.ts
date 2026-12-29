import { buildApp } from './app/app';
import { runCli } from './cli/run-cli';
import { packageEnv, packageRoot } from './config/config-file';
import { loadEnv } from './config/env';
import { nativeModuleLoadMessage } from './config/native-module';
import { prepareIdentity } from './services/identity/startup';

async function bootstrap() {
  let config: ReturnType<typeof loadEnv>;
  let app: ReturnType<typeof buildApp>;
  try {
    // Assigned, not passed on: the vault keys are read from `process.env`.
    if (process.env.AEGIS_PACKAGE === '1') {
      Object.assign(process.env, packageEnv(process.env, packageRoot()));
    }
    config = loadEnv();
    app = buildApp({ config });
  } catch (error) {
    const message =
      nativeModuleLoadMessage(error) ?? (error instanceof Error ? error.message : String(error));
    process.stderr.write(`${message}
`);
    process.exitCode = 1;
    return;
  }

  app.log.info({ dataDir: config.DSM_DATA_DIR }, `Data directory: ${config.DSM_DATA_DIR}`);

  try {
    prepareIdentity({
      db: app.db,
      sqlite: app.sqlite,
      dataDir: config.DSM_DATA_DIR,
      log: app.log,
    });
  } catch (err) {
    app.log.error(err, 'Could not prepare the first-time setup account.');
    process.exit(1);
  }

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}. Shutting down gracefully...`);
    try {
      await app.close();
      app.closeDb();
      app.log.info('Server and database closed cleanly.');
      process.exit(0);
    } catch (err) {
      app.log.error(err, 'Error while closing server.');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    const address = await app.listen({ port: config.PORT, host: config.HOST });
    app.log.info(`Aegis running on ${address}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

const args = process.argv.slice(2);
// `exitCode`, not `exit`, so piped output is flushed.
if (args.length > 0) {
  void Promise.resolve(runCli(args)).then(code => {
    process.exitCode = code;
  });
} else void bootstrap();
