import { describe, expect, it } from 'vitest();

// E2E gate probe: deliberately failing test. Must block merge via required check.
describe('e2e negative gate probe', () => {
  it('fails on purpose', () => {
    expect(1).toBe(2);
  });
});
