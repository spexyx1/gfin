# Project memory

## Product intent & audience

- Web app at `ghetto.finance` with a mail application at `/mail`, for `@ghetto.finance` users only; foreign domains blocked
- Includes authentication with privileged `sitemaster` account
- Starter project built on Node.js (V8 runtime) using Vite + React

## Brand personality & voice

- Not yet inferred from user-facing copy

## Visual design & UX direction

- JSX with Tailwind CSS classes, React hooks, Lucide React icons for logos
- Avoid extra UI/icon packages unless necessary (template constraint)
- Mail app has Inbox and Trash; Trash ~30-day retention, user-emptiable
- Security-driven UX: attachments shown as name/size only, fetched only on explicit user click; remote images/tracking pixels/embedded media blocked in message view; spam reviewable without loading content

## Decisions, constraints & rationale

- Template restricts UI packages; avoid installing extra UI themes/icon libraries unless necessary
- Password-based login verified server-side; never store credentials in memory
- **Mail provider is Resend, not Maileroo** (user correction)
- Pipeline: Resend receives email → incoming-email webhook → server function "email-inbound" → mail database
- Earlier 401 `invalid token` failures were caused by a custom shared-token check; replaced with Resend signing-secret verification (no secrets in code), webhook address unchanged
- Receiver supports Resend's `data.email` nested payload plus other formats; duplicate protection against retries/replays; raw deliveries logged before processing
- **Only `info@ghetto.finance` is a valid recipient** (user decision); unknown addresses like `contact@` (frequent scam target) must be quarantined to spam and auto-deleted; replaces prior `any@`/`yo@` catch-all setup
- No automatic downloads of files/images from any sender across all inboxes (user security requirement)
- Spam auto-deletion after a retention period; recovered/replayed old mail must pass the same spam rules without bypassing protections

## Open questions & assumptions

- Real Resend reception verified only by user's "success" report; confirm end-to-end in the Mail app
- Recovery of earlier failed deliveries via Replay/Receiving history pending; depends on Resend retention
- Cause of original December delivery interruption still unknown
- Spam retention period unconfirmed (7 days proposed)
- Whether `info@` messages should appear in an `info@` mailbox rather than the old `any@` arrangement
- Whether other recipient addresses are silently discarded vs. kept in spam
- Non-sitemaster accounts/roles beyond known mail addresses unclear; backend/database engine only partially surfaced
- Attachment-click fetch and remote-image blocking not yet implemented — security gap before recovering older mail