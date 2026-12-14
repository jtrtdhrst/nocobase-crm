import { describe, expect, it } from 'vitest';

import {
  formatTaskDurationInput,
  formatTrackedDuration,
  parseTaskDuration,
} from '../../client/pages/crm/task-time-utils.js';

describe('task time duration helpers', () => {
  it('parses compact, spaced and second-based durations', () => {
    expect(parseTaskDuration('3h 20m')).toBe(12_000);
    expect(parseTaskDuration('3h20m')).toBe(12_000);
    expect(parseTaskDuration('45m')).toBe(2_700);
    expect(parseTaskDuration('1h 2m 5s')).toBe(3_725);
  });

  it('rejects empty and malformed duration input', () => {
    expect(parseTaskDuration('')).toBeNull();
    expect(parseTaskDuration('3 hours')).toBeNull();
    expect(parseTaskDuration('1h 2h')).toBeNull();
  });

  it('formats totals with localized unit callbacks', () => {
    const unit = (key: string, count: number) => `${count}${key}`;
    expect(formatTrackedDuration(12_000, unit)).toBe(
      '3hourShort 20minuteShort',
    );
    expect(formatTrackedDuration(0, unit)).toBe('0hourShort');
  });

  it('keeps zh-CN timer durations parseable after stopping', () => {
    const seconds = 12_001;
    const localizedTimerText = formatTrackedDuration(
      seconds,
      (unit, count) =>
        `${count}${{ hourShort: '小时', minuteShort: '分钟', secondShort: '秒' }[unit]}`,
    );
    expect(localizedTimerText).toBe('3小时 20分钟 1秒');

    const editableDuration = formatTaskDurationInput(seconds);
    expect(editableDuration).toBe('3h 20m 1s');
    expect(parseTaskDuration(editableDuration)).toBe(seconds);
  });
});
