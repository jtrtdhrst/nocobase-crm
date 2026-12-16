import { describe, expect, it } from 'vitest';

import { AiDataPrivacyGuardComponent } from '../../client/components/plugin-component.js';

describe('@nocobase/app-plugin-ai-data-privacy-guard', () => {
  it('renders its Client component', () => {
    expect(AiDataPrivacyGuardComponent()).toMatchObject({
      type: 'div',
      props: { children: 'Ai Data Privacy Guard App Plugin' },
    });
  });
});
