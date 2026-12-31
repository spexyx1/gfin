# Project memory

## Product intent & audience

- Web app at `ghetto.finance` with a mail/login route at `/mail`
- Mail application for `@ghetto.finance` users only; explicitly foreign domains blocked
- Includes authentication with privileged `sitemaster` account
- Starter project built on Node.js (V8 runtime) using Vite + React

## Brand personality & voice

- Not yet inferred from user-facing copy

## Visual design & UX direction

- JSX with Tailwind CSS classes, React hooks, Lucide React icons for logos
- Avoid extra UI/icon packages unless necessary (template constraint)

## Decisions, constraints & rationale

- Template restricts UI packages; avoid installing extra UI themes/icon libraries unless absolutely necessary
- Authentication uses named accounts (e.g., `sitemaster`) with password-based login verified server-side; never store credentials in memory
- **Mail provider is Resend, not Maileroo** (user correction); Maileroo assumptions obsolete
- Pipeline: Resend receives email for the domain → incoming-email webhook → server function "email-inbound" → stores messages in mail database
- Confirmed via Resend dashboard screenshot: earlier deliveries failed with 401 `{"error":"invalid token"}` due to a custom shared-token check incompatible with Resend's model
- **Fix implemented and deployed**: token check removed, replaced with Resend signing-secret verification (no fixed/exposed secrets in code), webhook address unchanged
- Receiver now supports both message formats, including Resend's `data.email` nested payload; retrieves content and attachments
- Duplicate protection added so retries/replays don't create duplicate messages
- Receiver logs raw deliveries before processing and records failures for all message formats
- Known internal addresses: `info@`, `yo@`, catch-all `any@`; replies from `@ghetto.finance` accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable
- Messages missing a "delivered to" header route to `any@` (never lose mail); external senders remain allowed
- Provider-level bounces for external senders not implemented; silent drop is current behavior
- User instructed to click **Replay** on failed Resend events and send fresh test emails to `info@` and `any@`

## Open questions & assumptions

- **Real Resend reception still unverified** after the fix; only simulated deliveries confirmed signed-check handling for both addresses
- Recovery of previously failed deliveries (via Replay) pending
- Cause of the original December delivery interruption still unknown
- Need to verify stored signing secret matches the Resend webhook (secrets redacted)
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted or get proper bounces (currently silent drop)
- Full scope of mail app beyond login/inbox/trash/catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`