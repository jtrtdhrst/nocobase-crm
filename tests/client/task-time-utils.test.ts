import { describe, expect, it } from 'vitest';

import {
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
});
