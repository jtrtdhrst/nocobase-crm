import { createClientLibraryConfig } from '@nocobase/dev-config/oxlint';

const config = createClientLibraryConfig({
  overrides: [
    {
      files: ['client/components/ui/**/*.tsx'],
      rules: {
        'react/only-export-components': 'off',
      },
    },
    {
      // Pages load their data from the API in an effect, the pattern the host
      // application uses; the state they set is the fetched response.
      files: ['client/pages/**/*.tsx'],
      rules: {
        'react/set-state-in-effect': 'off',
      },
    },
  ],
});

// The App root lint discovers nested configs and rejects `options.typeAware`
// outside the root config; the plugin lint script passes `--type-aware` on
// the CLI instead, so the shared config is re-exported without `options`.
const { options: _options, ...rest } = config;

export default rest;
