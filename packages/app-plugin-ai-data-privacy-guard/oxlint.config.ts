import { createClientLibraryConfig } from '@nocobase/dev-config/oxlint';

export default createClientLibraryConfig({
  overrides: [
    {
      files: ['client/components/ui/**/*.tsx'],
      rules: {
        'react/only-export-components': 'off',
      },
    },
  ],
});
