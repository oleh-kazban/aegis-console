import path from 'node:path';

export interface DataPaths {
  dataDir: string;
  database: string;
  databaseBackups: string;
  configBackups: string;
  serverBackups: string;
  logArchives: string;
  steamCmd: string;
}

/** The one place that knows the layout of the data folder. */
export function dataPaths(dataDir: string): DataPaths {
  return {
    dataDir,
    database: path.join(dataDir, 'database', 'manager.sqlite'),
    databaseBackups: path.join(dataDir, 'backups', 'database'),
    configBackups: path.join(dataDir, 'backups', 'configs'),
    serverBackups: path.join(dataDir, 'backups', 'servers'),
    logArchives: path.join(dataDir, 'archives', 'logs'),
    steamCmd: path.join(dataDir, 'steamcmd'),
  };
}
