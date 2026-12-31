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
- Authentication uses named accounts (e.g., `sitemaster`) with password-based login, verified server-side against stored account records (never store credentials in memory)
- Inbound mail pipeline: domain MX points to Maileroo (mail provider), which forwards arriving email via webhook to a project server function ("email-inbound") that stores messages in the mail database
- Original "email-inbound" was a black box (no source in project) that had silently rejected deliveries after Dec 14; it was rebuilt as project source
- New receiver design: shared-secret token verification, raw-payload delivery log written *before* processing, stores message/attachments/threading, rejects unsigned probes with logging
- Known internal addresses: `info@`, `yo@`, plus catch-all `any@`; replies from `@ghetto.finance` are accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable
- Rule hardening: messages missing a "delivered to" header route to `any@` (prefer never losing mail over strict drops); explicitly foreign domains still blocked
- Provider-level bounces for external senders not implemented; silent drop is current behavior
- Outbound mail works; failure isolated to the Maileroo→webhook handoff

## Open questions & assumptions

- **UNRESOLVED**: real incoming email still not arriving (neither `info@` nor `any@`); latest real delivery remains Dec 14
- Prior "verification" was overstated: a direct test to the receiver only proved local storage, not that Maileroo actually forwards real email
- Delivery log shows only test requests plus one "method not allowed" (likely a browser hit) — no recorded real delivery attempts
- Discovered flaw: some unexpected message formats crash the replacement receiver *before* writing the log, so an empty log does not conclusively prove Maileroo isn't calling it; receiver should record failures for all formats
- Replacement receiver requires a new shared token, but we have not confirmed Maileroo is sending it; receiver comments mention provider-signature verification but does not implement it
- Next steps agreed: trace a real failed email in Maileroo's delivery history, confirm forwarding URL/account status, align receiver's auth/format with what Maileroo actually sends, secure the token (no fixed/exposed secrets in code), then end-to-end test to `info@` and `any@` and attempt retry of failed deliveries
- User asked to share Maileroo inbound forwarding settings + delivery result (secrets redacted); awaiting their input
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted or get proper bounces (currently silent drop)
- Full scope of mail app beyond login/inbox/trash/catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`