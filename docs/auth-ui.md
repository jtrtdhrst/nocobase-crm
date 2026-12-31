# Authentication screens

Deliverable update for **Dokumentacja systemu — NocoBase CRM** in the CRM
Knowledge tab. This changes presentation only; the authentication plugin,
guards, endpoints, registration policy and password-reset configuration remain
unchanged.

## Signing in and recovering access

- `/login` accepts a username or email and password. Password visibility has a
  labelled toggle. Failed sign-in keeps the entered values and shows a localized
  error. A return link shows guidance to sign in again if the session has ended;
  it does not claim that every anonymous visit means an expired session.
- Registration is offered only when allowed by the server. `/register` checks
  matching passwords. An accepted request without a session gives neutral
  guidance, not a promise that an account or verification email was created.
- Password recovery is offered only when available. `/forgot-password` reports
  an account-independent accepted-request message. `/reset-password` requires
  a token; invalid links offer recovery and successful changes stop offering a
  second submission. Disabled recovery directs the person to an administrator;
  failed capability lookups offer retry.
- `/device` retains the requested code through sign-in. Compare it with the
  terminal before approving. Approve, deny, invalid/expired codes and retry
  retain the existing device flow. Pending session loading has visible feedback.

## Accessibility and appearance

All Auth and device copy is available in English, Chinese and Polish, including
validation and failure states. Controls have labels, visible keyboard focus and
at least 44 CSS px touch targets, including in Compact density. The brand panel
uses the theme's existing `--auth-brand-*` tokens and stays dark in both modes;
forms use the application palette rather than a local hard-coded palette.

## Verification

Component checks cover localized states and error mapping. Browser acceptance
must use the exact pushed commit on an isolated preview and exercise real
authentication. A missing reset mail sender or valid reset link is an
unverified recovery-success path, not a passing test.
