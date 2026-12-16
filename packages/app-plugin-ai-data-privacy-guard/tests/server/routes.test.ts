import { describe, expect, it } from 'vitest';

import routes from '../../server/routes/index.js';

describe('@nocobase/app-plugin-ai-data-privacy-guard', () => {
  it('declares its protected administration API contribution', () => {
    expect(routes).toHaveLength(1);
  });
});
