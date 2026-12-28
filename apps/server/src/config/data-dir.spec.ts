import path from 'node:path';

import { dataPaths } from './data-dir';

describe('dataPaths', () => {
  const dataDir = path.resolve('some', 'data');

  it('returns the data directory unchanged', () => {
    expect(dataPaths(dataDir).dataDir).toBe(dataDir);
  });

  it('puts the database under database/manager.sqlite', () => {
    expect(dataPaths(dataDir).database).toBe(path.join(dataDir, 'database', 'manager.sqlite'));
  });

  it('puts the config backups under backups/configs', () => {
    expect(dataPaths(dataDir).configBackups).toBe(path.join(dataDir, 'backups', 'configs'));
  });

  it('puts the database copies under backups/database', () => {
    expect(dataPaths(dataDir).databaseBackups).toBe(path.join(dataDir, 'backups', 'database'));
  });

  it('puts the log archives under archives/logs', () => {
    expect(dataPaths(dataDir).logArchives).toBe(path.join(dataDir, 'archives', 'logs'));
  });

  it('is pure: it does not read the working directory', () => {
    const cwdSpy = vi.spyOn(process, 'cwd');

    dataPaths(dataDir);

    expect(cwdSpy).not.toHaveBeenCalled();
    cwdSpy.mockRestore();
  });
});
