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
- Planned spam UX: show original recipient + quarantine reason; allow restore/delete before expiry

## Decisions, constraints & rationale

- Template restricts UI packages; avoid installing extra UI themes/icon libraries unless necessary
- Password-based login verified server-side; never store credentials in memory
- **Mail provider is Resend**; pipeline: Resend → incoming-email webhook → server function "email-inbound" → mail database
- Webhook uses Resend signing-secret verification (not custom shared tokens); supports `data.email` nested payload, duplicate/retry protection, raw deliveries logged before processing
- **info@ghetto.finance is the main inbox** and default mailbox; deliveries to info@ go only there, never duplicated to other inboxes (user decision replacing prior `any@`/`yo@` catch-all)
- Unknown/unrecognized addresses (e.g. `contact@`, `any@`) quarantined to Spam
- **Spam retained 14 days**, then auto-deleted; restored messages excluded from auto-deletion
- No automatic downloads of files/images from any sender across all inboxes (user security requirement)
- Recovered/replayed old mail must pass same spam rules without bypassing protections

## Open questions & assumptions

- Real Resend reception verified only by user's "success" report; confirm end-to-end in the Mail app
- Recovery of earlier failed deliveries via Replay/Receiving history pending; depends on Resend retention
- Cause of original December delivery interruption still unknown
- Non-sitemaster accounts/roles beyond known mail addresses unclear; backend/database engine only partially surfaced
- Attachment-click fetch and remote-image blocking not yet implemented — security gap before recovering older mail