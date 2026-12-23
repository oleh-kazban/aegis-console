import path from 'node:path';

export interface DataPaths {
  dataDir: string;
  database: string;
  configBackups: string;
  serverBackups: string;
  maps: string;
  logArchives: string;
  steamCmd: string;
}

/** The one place that knows the layout of the data folder. */
export function dataPaths(dataDir: string): DataPaths {
  return {
    dataDir,
    database: path.join(dataDir, 'database', 'manager.sqlite'),
    configBackups: path.join(dataDir, 'backups', 'configs'),
    serverBackups: path.join(dataDir, 'backups', 'servers'),
    maps: path.join(dataDir, 'maps'),
    logArchives: path.join(dataDir, 'archives', 'logs'),
    steamCmd: path.join(dataDir, 'steamcmd'),
  };
}
