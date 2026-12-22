/** App-owned copy: never fall back to an English-only or unknown server message. */
export function authErrorKey(
  error: { readonly code?: string } | undefined,
  fallback: string,
): string | undefined {
  if (!error) return undefined;
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
    case 'INVALID_USERNAME_OR_PASSWORD':
      return 'auth.invalidCredentials';
    case 'SESSION_EXPIRED':
      return 'auth.sessionExpired';
    case 'ACCOUNT_DISABLED':
      return 'auth.accountDisabled';
    case 'RATE_LIMITED':
      return 'auth.rateLimited';
    case 'NETWORK_ERROR':
      return 'auth.networkError';
    case 'PASSWORD_TOO_SHORT':
    case 'PASSWORD_TOO_LONG':
      return 'auth.passwordRequirements';
    case 'INVALID_TOKEN':
    case 'TOKEN_EXPIRED':
      return 'auth.invalidResetLink';
    default:
      return fallback;
  }
}
