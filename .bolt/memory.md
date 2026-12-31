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
- **Mail provider is Resend, not Maileroo** — user corrected this; all Maileroo-specific instructions and assumptions are obsolete
- Inbound pipeline: Resend receives email for the domain and forwards via incoming-email webhook to a project server function ("email-inbound") that stores messages in the mail database
- An earlier replacement receiver introduced a custom shared-token requirement that does not match Resend's model; it should instead verify Resend's signing secret and parse Resend's actual incoming payload format
- Receiver should log raw deliveries before processing and record failures for all message formats (some unexpected formats previously crashed it before logging, making empty logs inconclusive)
- Known internal addresses: `info@`, `yo@`, plus catch-all `any@`; replies from `@ghetto.finance` are accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable
- Rule hardening: messages missing a "delivered to" header route to `any@` (prefer never losing mail over strict drops); explicitly foreign domains still blocked
- Provider-level bounces for external senders not implemented; silent drop is current behavior

## Open questions & assumptions

- **UNRESOLVED**: real incoming email still not arriving (neither `info@` nor `any@`); latest real delivery remains Dec 14
- Root cause of the December interruption still unknown; prior "verification" only proved local storage, not that the provider actually forwards real email
- Delivery log shows only test requests plus one "method not allowed" — no recorded real delivery attempts
- Need Resend dashboard details: receiving domain, webhook endpoint config, and error/status of the latest failed incoming-webhook attempt (secrets redacted)
- Align receiver auth with Resend's signing-secret verification; secure it (no fixed/exposed secrets in code)
- Next steps: inspect failed Resend deliveries, restore Resend-compatible reception, end-to-end test to `info@` and `any@`, retry failed deliveries
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted or get proper bounces (currently silent drop)
- Full scope of mail app beyond login/inbox/trash/catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`