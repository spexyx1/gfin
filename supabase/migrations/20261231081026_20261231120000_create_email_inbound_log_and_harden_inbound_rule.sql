/*
# Inbound mail diagnostics log + never-lose-mail hardening

1. Purpose
- While troubleshooting the inbound outage we could not see what the webhook
  actually received. This migration adds a raw-payload log so every inbound
  delivery attempt is recorded BEFORE processing, making future failures
  diagnosable in seconds instead of days.
- Also hardens the inbound filter so mail is never silently lost: messages
  missing a "delivered to" address are routed to the any@ catch-all inbox
  instead of being discarded.

2. New Tables
- `email_inbound_log`
  - `id` (uuid, primary key)
  - `created_at` (timestamptz, default now())
  - `source_ip` (text, nullable): IP the webhook POST came from, if available.
  - `token_valid` (boolean, not null): whether the request presented the shared
    webhook token.
  - `payload` (jsonb, not null): the raw JSON body exactly as received.
  - `processed` (boolean, not null, default false): true when the message was
    stored successfully.
  - `error` (text, nullable): failure reason, if any.
  - `message_id` (uuid, nullable): the stored message, on success.

3. Security
- RLS enabled, deny-by-default: NO policies, so only the service role (the
  webhook function itself) can read or write. Even the sitemaster cannot see
  raw payloads from the browser, keeping potentially malicious content out of
  the client.
- Grants: service_role gets INSERT/SELECT/UPDATE only. Nothing granted to
  anon or authenticated.

4. Trigger hardening (email_messages_block_external_inbound)
- Old behavior: inbound rows with an empty delivered_to were dropped
  (domain <> 'ghetto.finance' matched the empty string).
- New behavior: empty/missing delivered_to is routed to the any@ catch-all
  mailbox instead of dropped. Explicitly foreign domains (other than
  ghetto.finance) are still dropped.
- Idempotent: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS first.
*/

CREATE TABLE IF NOT EXISTS public.email_inbound_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  source_ip text,
  token_valid boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed boolean NOT NULL DEFAULT false,
  error text,
  message_id uuid
);

ALTER TABLE public.email_inbound_log ENABLE ROW LEVEL SECURITY;

GRANT INSERT, SELECT, UPDATE ON public.email_inbound_log TO service_role;

CREATE OR REPLACE FUNCTION public.email_messages_block_external_inbound()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  delivered_domain text;
  catchall_mailbox uuid;
BEGIN
  IF NEW.direction <> 'inbound' THEN
    RETURN NEW;
  END IF;

  delivered_domain := lower(split_part(coalesce(NEW.delivered_to, ''), '@', 2));

  IF delivered_domain <> 'ghetto.finance' AND delivered_domain <> '' THEN
    RETURN NULL;
  END IF;

  SELECT id INTO catchall_mailbox
  FROM public.email_mailboxes
  WHERE address = 'any@ghetto.finance' AND active
  LIMIT 1;

  IF catchall_mailbox IS NOT NULL THEN
    NEW.mailbox_id := catchall_mailbox;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS email_messages_external_sender_block ON public.email_messages;

CREATE TRIGGER email_messages_external_sender_block
BEFORE INSERT ON public.email_messages
FOR EACH ROW
EXECUTE FUNCTION public.email_messages_block_external_inbound();
