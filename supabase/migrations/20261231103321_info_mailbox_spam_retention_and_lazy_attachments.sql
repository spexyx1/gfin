/*
# Info mailbox routing and safe attachment metadata
1. Changes
- email_messages gains spam_since and quarantine_reason for 14-day spam retention.
- email_attachments gains provider_attachment_id for click-only retrieval; storage_path remains empty until a file is explicitly requested.
- Incoming mail is assigned once to info@. Other internal recipients are quarantined.
- Existing incoming messages are reassigned without deleting their content; existing Trash stays in Trash.
2. Security
- Existing RLS is preserved. Server grants cover attachment retrieval and recovery.
- Retention helpers are not publicly executable. Scheduled cleanup deletes only expired Spam and its dependent metadata.
3. Scheduling
- Hourly cleanup runs even when nobody opens Mail. Restoring a message clears its spam timer.
*/
ALTER TABLE public.email_messages ADD COLUMN IF NOT EXISTS spam_since timestamptz;
ALTER TABLE public.email_messages ADD COLUMN IF NOT EXISTS quarantine_reason text;
ALTER TABLE public.email_attachments ADD COLUMN IF NOT EXISTS provider_attachment_id text;
GRANT SELECT,INSERT,UPDATE ON public.email_attachments TO service_role;
GRANT SELECT,INSERT,UPDATE ON public.email_messages TO service_role;
GRANT SELECT ON public.email_mailboxes TO service_role;
CREATE OR REPLACE FUNCTION public.email_messages_block_external_inbound() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE main_mailbox uuid; recipient text;
BEGIN
IF NEW.direction <> 'inbound' THEN RETURN NEW; END IF;
recipient := lower(trim(coalesce(NEW.delivered_to,'')));
IF recipient LIKE '%@%' AND split_part(recipient,'@',2) <> 'ghetto.finance' THEN RETURN NULL; END IF;
SELECT id INTO main_mailbox FROM public.email_mailboxes WHERE address='info@ghetto.finance' AND active LIMIT 1;
IF main_mailbox IS NULL THEN RAISE EXCEPTION 'Main mailbox unavailable'; END IF;
NEW.mailbox_id := main_mailbox;
IF recipient <> 'info@ghetto.finance' THEN
NEW.folder := 'spam'; NEW.quarantine_reason := 'Unrecognized delivery recipient: ' || coalesce(nullif(recipient,''),'unknown');
END IF;
RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.email_spam_timer() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
IF NEW.folder='spam' THEN
IF TG_OP='INSERT' THEN NEW.spam_since := now();
ELSIF OLD.folder <> 'spam' OR OLD.spam_since IS NULL THEN NEW.spam_since := now();
ELSE NEW.spam_since := OLD.spam_since; END IF;
ELSE NEW.spam_since := NULL; END IF;
RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS email_z_spam_timer ON public.email_messages;
CREATE TRIGGER email_z_spam_timer BEFORE INSERT OR UPDATE ON public.email_messages FOR EACH ROW EXECUTE FUNCTION public.email_spam_timer();
UPDATE public.email_mailboxes SET is_catch_all=false,can_receive=(address='info@ghetto.finance');
UPDATE public.email_messages SET mailbox_id=(SELECT id FROM public.email_mailboxes WHERE address='info@ghetto.finance' LIMIT 1)
WHERE direction='inbound' AND mailbox_id IS DISTINCT FROM (SELECT id FROM public.email_mailboxes WHERE address='info@ghetto.finance' LIMIT 1);
UPDATE public.email_messages SET folder='spam',quarantine_reason='Unrecognized delivery recipient: ' || coalesce(nullif(delivered_to,''),'unknown')
WHERE direction='inbound' AND lower(trim(coalesce(delivered_to,''))) <> 'info@ghetto.finance' AND folder='inbox';
UPDATE public.email_messages SET spam_since=now() WHERE folder='spam' AND spam_since IS NULL;
CREATE INDEX IF NOT EXISTS email_spam_expiry_idx ON public.email_messages(spam_since) WHERE folder='spam';
REVOKE EXECUTE ON FUNCTION public.email_spam_timer() FROM PUBLIC,anon,authenticated;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='mail-spam-14-day-cleanup') THEN
PERFORM cron.schedule('mail-spam-14-day-cleanup','0 * * * *',$command$DELETE FROM public.email_messages WHERE folder='spam' AND spam_since < now()-interval '14 days';$command$);
END IF;
END $$;