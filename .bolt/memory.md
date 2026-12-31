# Project memory

## Product intent & audience

- Web app at `ghetto.finance` with a mail/login route at `/mail`
- Mail application for `@ghetto.finance` users only; inbound mail from external domains is blocked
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
- **Confirmed via Resend dashboard screenshot**: webhook is enabled and reachable, but the app rejects deliveries with **401 `{"error":"invalid token"}`** — caused by the custom shared-token check that doesn't match Resend's model
- Receiver must verify Resend's webhook signing secret (no fixed/exposed secrets in code) instead of a custom token
- **Resend payload nests the message inside `data.email`**; receiver's parsing expects top-level fields and must be fixed too
- Receiver should log raw deliveries before processing and record failures for all message formats (earlier crashes before logging made empty logs inconclusive)
- Known internal addresses: `info@`, `yo@`, catch-all `any@`; replies from `@ghetto.finance` accepted
- Mail app has Inbox and Trash; Trash retains items ~30 days and is user-emptiable
- Messages missing a "delivered to" header route to `any@` (never lose mail); explicitly foreign domains still blocked
- Provider-level bounces for external senders not implemented; silent drop is current behavior
- Planned fixes (not yet implemented, in plan mode): replace token check with Resend signing-secret verification, parse `data.email` structure preserving sender/recipient/content/attachments, route to `any@`, replay failed event, retry older failed deliveries without duplicates, fresh end-to-end tests to `info@` and `any@`

## Open questions & assumptions

- Real incoming mail blocked by the 401 token rejection; latest delivery cause now identified from the screenshot, but older December interruption cause still unknown
- Need to verify stored signing secret matches the Resend webhook (secrets redacted)
- Whether non-sitemaster accounts/roles exist beyond known mail addresses
- Whether external sender domains should be allowlisted or get proper bounces (currently silent drop)
- Full scope of mail app beyond login/inbox/trash/catch-all unclear; backend/database engine details only partially surfaced
- Domain/deployment target assumed to be `ghetto.finance`