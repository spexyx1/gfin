# Project memory

## Product intent & audience

- Web app hosted at `ghetto.finance` with a mail/login route at `/mail`
- Mail application for `@ghetto.finance` users only; inbound mail from external domains is blocked
- Includes authentication with privileged `sitemaster` account
- Starter project built on Node.js (V8 runtime) using Vite + React

## Brand personality & voice

- Not yet inferred from user-facing copy

## Visual design & UX direction

- JSX with Tailwind CSS classes (supported by template)
- Lucide React icons used for logos/icons
- React hooks available

## Decisions, constraints & rationale

- Template restricts UI packages: avoid installing extra UI themes/icon libraries unless absolutely necessary
- Authentication uses named accounts (e.g., `sitemaster`) with password-based login; passwords verified server-side against stored account records (keep credentials out of memory)
- Inbound mail pipeline: domain MX points to Maileroo (mail provider), which forwards arriving email via webhook to a server function ("email-inbound") that stores messages in the mail database
- The original "email-inbound" program was a black box (no source in project) and had silently rejected deliveries after Dec 14; it was rebuilt as project source and verified end to end
- New inbound webhook design: shared-secret/token verification, raw-payload delivery log written *before* processing (diagnoses silent failures), stores message, attachments, and threading info; rejects unsigned probes with logging
- Known internal addresses: `info@`, `yo@`, plus a catch-all `any@` inbox; replies from `@ghetto.finance` addresses are accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable
- Rule hardening (implemented): messages missing a "delivered to" header are routed to `any@` instead of silently discarded (prefer never losing mail over strict drops); explicitly foreign domains still blocked
- Provider-level bounces for external senders possible but not implemented; silent drop remains current behavior
- Outbound mail was working while inbound was down; failure was isolated to the Maileroo→webhook handoff

## Open questions & assumptions

- User must verify in the Maileroo dashboard that the account is active and the inbound webhook URL/token is current (paused plan, edited webhook, or rotated secret could still block mail); awaiting their confirmation and a real end-to-end test from an outside address
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted in future
- Whether a proper bounce for external senders is desired (currently silent drop)
- Full scope of the mail app beyond login, inbox, trash, catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`