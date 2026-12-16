import { describe, expect, it } from 'vitest';

import routes from '../../client/routes.js';

describe('@nocobase/app-plugin-ai-data-privacy-guard', () => {
  it('declares the AI settings administration page', () => {
    expect(routes).toHaveLength(1);
  });
});
