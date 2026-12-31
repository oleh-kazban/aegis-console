import { describe, expect, it } from 'vitest';

import {
  createRestartScheduleSchema,
  DEFAULT_RESTART_SCHEDULE_TIMES,
  restartScheduleIdParamSchema,
  restartScheduleListResponseSchema,
  restartScheduleSchema,
  restartTimeOfDaySchema,
  updateRestartScheduleSchema,
} from './restart-schedule.contract';

describe('restart-schedule.contract', () => {
  const validServerId = '11111111-1111-4111-a111-111111111111';
  const validScheduleId = '22222222-2222-4222-8222-222222222222';

  it('defines the four 6-hour default daily times', () => {
    expect(DEFAULT_RESTART_SCHEDULE_TIMES).toEqual(['00:00', '06:00', '12:00', '18:00']);
  });

  it('validates 24-hour HH:MM strings and rejects out-of-range or malformed values', () => {
    expect(restartTimeOfDaySchema.safeParse('00:00').success).toBe(true);
    expect(restartTimeOfDaySchema.safeParse('09:05').success).toBe(true);
    expect(restartTimeOfDaySchema.safeParse('23:59').success).toBe(true);

    for (const invalid of ['24:00', '12:60', '9:00', '09:5', '12:00:00', '', 'noon']) {
      expect(restartTimeOfDaySchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('defaults enabled to true on create and rejects unknown fields', () => {
    const parsed = createRestartScheduleSchema.parse({ timeOfDay: '04:30' });
    expect(parsed).toEqual({ timeOfDay: '04:30', enabled: true });

    expect(createRestartScheduleSchema.parse({ timeOfDay: '04:30', enabled: false })).toEqual({
      timeOfDay: '04:30',
      enabled: false,
    });

    expect(createRestartScheduleSchema.safeParse({ timeOfDay: '04:30', extra: true }).success).toBe(
      false,
    );
  });

  it('requires at least one field on update and rejects unknown fields', () => {
    expect(updateRestartScheduleSchema.safeParse({}).success).toBe(false);
    expect(updateRestartScheduleSchema.safeParse({ enabled: false }).success).toBe(true);
    expect(updateRestartScheduleSchema.safeParse({ timeOfDay: '15:15' }).success).toBe(true);
    expect(
      updateRestartScheduleSchema.safeParse({ timeOfDay: '15:15', enabled: true }).success,
    ).toBe(true);
    expect(updateRestartScheduleSchema.safeParse({ enabled: true, extra: 1 }).success).toBe(false);
  });

  it('accepts the backup switch alone, and only as a boolean', () => {
    expect(updateRestartScheduleSchema.parse({ backup: false })).toEqual({ backup: false });
    expect(updateRestartScheduleSchema.safeParse({ backup: 'yes' }).success).toBe(false);
    expect(updateRestartScheduleSchema.safeParse({}).success).toBe(false);
    expect(
      createRestartScheduleSchema.safeParse({ timeOfDay: '04:30', backup: true }).success,
    ).toBe(false);
  });

  it('validates route params and response shapes', () => {
    expect(
      restartScheduleIdParamSchema.safeParse({ id: validServerId, scheduleId: validScheduleId })
        .success,
    ).toBe(true);
    expect(
      restartScheduleIdParamSchema.safeParse({ id: 'not-a-uuid', scheduleId: validScheduleId })
        .success,
    ).toBe(false);

    const schedule = {
      id: validScheduleId,
      serverId: validServerId,
      timeOfDay: '06:00',
      enabled: false,
      backup: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(restartScheduleSchema.safeParse(schedule).success).toBe(true);
    const list = { schedules: [schedule], hostTimeZone: 'Europe/Kyiv' };
    for (const nextRunAt of [null, new Date().toISOString()]) {
      expect(restartScheduleListResponseSchema.safeParse({ ...list, nextRunAt }).success).toBe(
        true,
      );
    }
    for (const nextRunAt of [undefined, 'soon']) {
      expect(restartScheduleListResponseSchema.safeParse({ ...list, nextRunAt }).success).toBe(
        false,
      );
    }
  });
});
