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
- Inbound mail pipeline: domain MX points to Maileroo (mail provider), which forwards arriving email via webhook to a server program ("email-inbound") that stores messages in the mail database
- Inbound filtering enforced at database level (triggers/rules): messages whose sender domain is not `@ghetto.finance` are silently dropped, no bounce sent to external senders
- Known internal addresses: `info@`, `yo@`, plus a catch-all `any@` inbox; replies from `@ghetto.finance` addresses are accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable; 22 pre-existing external messages moved to Trash rather than hard-deleted
- Troubleshooting (inbound failure): DNS/MX records verified intact; database and filtering rules healthy; last inbound message arrived Dec 14 while outbound still worked — failure isolated to the Maileroo→webhook handoff; the deployed "email-inbound" program had no source code in the project (black box) and rejects unsigned pings with "invalid signature"
- Fix plan: rebuild the inbound webhook as project source with signature verification, a shared-secret check for the provider, and raw-payload logging (log requests before processing) so future failures are diagnosable
- Rule hardening: change the anti-junk trigger so messages missing a "delivered to" header are routed to `any@` instead of silently discarded (prefer never losing mail over strict drops)
- Provider-level bounces for external senders possible but not implemented; silent drop remains current behavior

## Open questions & assumptions

- Whether the user has access to the Maileroo dashboard (account/webhook/secret state there unverified; paused plan or rotated webhook secret could explain the outage)
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted in future
- Whether a proper bounce for external senders is desired (currently silent drop)
- Full scope of the mail app beyond login, inbox, trash, catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`