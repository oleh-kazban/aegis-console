import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../http-client';

import { createRestartSchedulesEndpoint } from './restart-schedules';

describe('Restart Schedules Endpoint', () => {
  let client: HttpClient;
  let endpoint: ReturnType<typeof createRestartSchedulesEndpoint>;

  const serverId = '11111111-1111-4111-a111-111111111111';
  const scheduleId = '22222222-2222-4222-8222-222222222222';
  const scheduleDto = {
    id: scheduleId,
    serverId,
    timeOfDay: '06:00',
    enabled: false,
    backup: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  beforeEach(() => {
    client = new HttpClient({ baseUrl: 'https://test-server' });
    endpoint = createRestartSchedulesEndpoint(client);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists restart schedules for a server', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ schedules: [scheduleDto], hostTimeZone: 'UTC', nextRunAt: null }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const result = await endpoint.list(serverId);
    expect(result.schedules).toHaveLength(1);
    expect(result.hostTimeZone).toBe('UTC');
    expect(result.nextRunAt).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${serverId}/restart-schedules`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('creates a restart schedule', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ...scheduleDto, timeOfDay: '03:30', enabled: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const created = await endpoint.create(serverId, { timeOfDay: '03:30' });
    expect(created.timeOfDay).toBe('03:30');
    expect(created.enabled).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${serverId}/restart-schedules`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('updates a restart schedule', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ...scheduleDto, enabled: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const updated = await endpoint.update(serverId, scheduleId, { enabled: true });
    expect(updated.enabled).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${serverId}/restart-schedules/${scheduleId}`,
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('switches the backup of a restart time', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ...scheduleDto, backup: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(endpoint.update(serverId, scheduleId, { backup: true })).resolves.toMatchObject({
      backup: true,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${serverId}/restart-schedules/${scheduleId}`,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ backup: true }) }),
    );
  });

  it('deletes a restart schedule', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await endpoint.delete(serverId, scheduleId);
    expect(res).toEqual({ success: true });
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://test-server/api/v1/servers/${serverId}/restart-schedules/${scheduleId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
