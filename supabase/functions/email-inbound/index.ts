import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4';
import { Webhook } from 'npm:svix@1.42.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey, svix-id, svix-timestamp, svix-signature',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
type RecordData = Record<string, unknown>;
const object = (value: unknown): RecordData => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';
const address = (value: unknown) => {
  const data = object(value);
  const raw = string(value) || string(data.address) || string(data.email);
  const match = raw.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  return { address: (match?.[2] ?? raw).trim().toLowerCase(), name: string(data.name) || (match?.[1] ?? '').replace(/^"|"$/g, '') };
};
const addresses = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []).map(address).filter(item => item.address);
const stripAngle = (value: string) => value.trim().replace(/^<|>$/g, '');
const checked = <T extends { error: unknown }>(result: T): T => {
  if (result.error) throw result.error;
  return result;
};

async function receivingApi(path: string): Promise<RecordData> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Error('Receiving API key missing');
  const response = await fetch(`https://api.resend.com/emails/receiving${path.startsWith('?') ? '' : '/'}${path}`, {
    headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Receiving API returned ${response.status}`);
  const result = object(await response.json());
  if (!Object.keys(result).length) throw new Error('Invalid receiving API response');
  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let admin: SupabaseClient | undefined;
  let logId: string | undefined;
  try {
    const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
    if (!secret) throw new Error('Webhook signing secret missing');
    const raw = await req.text();
    let verified: unknown;
    let requested: RecordData = {};
    try { requested = object(JSON.parse(raw)); } catch { return json({ error: 'Invalid JSON' }, 400); }
    if (requested.action === 'recover' || requested.action === 'list-recovery') {
      const userClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      });
      const { data: user, error: authError } = await userClient.auth.getUser();
      if (authError || !user.user) return json({ error: 'Not signed in' }, 401);
      const { data: allowed, error: roleError } = await userClient.rpc('is_current_user_sitemaster');
      if (roleError || allowed !== true) return json({ error: 'Not allowed' }, 403);
      if (requested.action === 'list-recovery') {
        const cursor = string(requested.after);
        if (cursor && !/^[a-zA-Z0-9_-]{1,200}$/.test(cursor)) return json({ error: 'Invalid cursor' }, 400);
        const list = await receivingApi(`?limit=50${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`);
        if (!Array.isArray(list.data)) throw new Error('Recovery list missing');
        const ids = list.data.map(item => string(object(item).id)).filter(Boolean);
        const next = ids.at(-1);
        if (list.has_more === true && (!next || next === cursor)) throw new Error('Invalid recovery pagination');
        return json({ ids, after: list.has_more === true ? next : null });
      }
      verified = { type: 'email.received', data: { email_id: requested.email_id } };
    } else {
      try {
        verified = new Webhook(secret).verify(raw, {
          'svix-id': req.headers.get('svix-id') ?? '',
          'svix-timestamp': req.headers.get('svix-timestamp') ?? '',
          'svix-signature': req.headers.get('svix-signature') ?? '',
        });
      } catch {
        return json({ error: 'Invalid webhook signature' }, 401);
      }
    }
    const event = object(verified);
    admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const log = checked(await admin.from('email_inbound_log').insert({
      token_valid: true, payload: event,
    }).select('id').maybeSingle());
    logId = log.data?.id;
    const finish = async (messageId?: string, note?: string) => {
      if (logId) checked(await admin!.from('email_inbound_log').update({
        processed: true, message_id: messageId ?? null, error: note ?? null,
      }).eq('id', logId));
      return json({ ok: true });
    };
    const type = string(event.type);
    const data = object(event.data);
    if (!['email.received', 'inbox.email.received'].includes(type)) {
      const statuses: Record<string, string> = { 'email.sent': 'sent', 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.failed': 'failed' };
      if (statuses[type] && string(data.email_id)) {
        checked(await admin.from('email_messages').update({ status: statuses[type] })
          .eq('resend_id', string(data.email_id)).eq('direction', 'outbound').in('status', ['queued', 'sent']));
      }
      return await finish(undefined, 'Unrelated event acknowledged');
    }
    let email = Object.keys(object(data.email)).length ? object(data.email) : data;
    const emailId = string(email.email_id) || string(email.id) || string(data.email_id);
    if (!emailId || !/^[a-zA-Z0-9_-]{1,200}$/.test(emailId)) throw new Error('Received email ID missing or invalid');
    const known = checked(await admin.from('email_messages').select('id').eq('resend_id', emailId).maybeSingle()).data;
    if (known && requested.action === 'recover') return await finish(known.id, 'Already stored');
    let envelope = addresses(email.received_for ?? data.received_for ?? email.delivered_to);
    let recipients = addresses(email.to);
    const actualRecipients = envelope.length ? envelope : recipients;
    let deliveredTo = actualRecipients.find(item => item.address === 'info@ghetto.finance')?.address || actualRecipients.find(item => item.address.endsWith('@ghetto.finance'))?.address || actualRecipients[0]?.address || '';
    if (deliveredTo.includes('@') && !deliveredTo.endsWith('@ghetto.finance')) return await finish(undefined, 'Foreign recipient dropped');
    if (typeof email.html !== 'string' && typeof email.text !== 'string') {
      const full = await receivingApi(encodeURIComponent(emailId));
      if (!string(full.id) && !string(full.email_id)) throw new Error('Receiving API email missing');
      email = { ...email, ...full };
      if (!envelope.length) envelope = addresses(full.received_for ?? full.delivered_to);
    }
    recipients = addresses(email.to);
    if (!deliveredTo) {
      const delivered = envelope.length ? envelope : recipients;
      deliveredTo = delivered.find(item => item.address === 'info@ghetto.finance')?.address || delivered.find(item => item.address.endsWith('@ghetto.finance'))?.address || delivered[0]?.address || '';
    }
    const headers: Record<string, string> = {};
    if (Array.isArray(email.headers)) {
      for (const item of email.headers) {
        const header = object(item);
        headers[string(header.name).toLowerCase()] = string(header.value);
      }
    } else {
      for (const [key, value] of Object.entries(object(email.headers))) headers[key.toLowerCase()] = string(value);
    }
    deliveredTo = deliveredTo || address(headers['delivered-to'] || headers['x-delivered-to']).address || recipients.find(item => item.address.endsWith('@ghetto.finance'))?.address || recipients[0]?.address || '';
    if (deliveredTo.includes('@') && !deliveredTo.endsWith('@ghetto.finance')) return await finish(undefined, 'Foreign recipient dropped');
    const mailbox = checked(await admin.from('email_mailboxes').select('id').eq('address', 'info@ghetto.finance').eq('active', true).maybeSingle()).data;
    if (!mailbox) throw new Error('Main mailbox unavailable');
    const from = address(email.from);
    if (!from.address.includes('@')) throw new Error('Sender missing');
    const messageHeader = stripAngle(headers['message-id'] || string(email.message_id));
    const inReplyTo = stripAngle(headers['in-reply-to'] || string(email.in_reply_to));
    const references = headers.references || string(email.references);
    let threadId = crypto.randomUUID();
    for (const reference of [inReplyTo, ...references.split(/\s+/).reverse().map(stripAngle)].filter(Boolean)) {
      const parent = checked(await admin.from('email_messages').select('thread_id').eq('message_id_header', reference).limit(1).maybeSingle()).data;
      if (parent) { threadId = parent.thread_id; break; }
    }
    let message = known;
    let created = false;
    if (!message) {
      const text = string(email.text) || string(email.body_text);
      const html = string(email.html) || string(email.body_html);
      const timestamp = string(email.created_at) || string(event.created_at);
      const inserted = await admin.from('email_messages').insert({
        mailbox_id: mailbox.id, direction: 'inbound', folder: 'inbox', status: 'received',
        from_address: from.address, from_name: from.name,
        to_addresses: recipients.map(item => item.address), cc_addresses: addresses(email.cc).map(item => item.address),
        bcc_addresses: addresses(email.bcc).map(item => item.address),
        reply_to: address(email.reply_to || headers['reply-to']).address || null,
        delivered_to: deliveredTo, subject: string(email.subject) || '(no subject)',
        body_html: html, body_text: text,
        snippet: (text || html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 180),
        message_id_header: messageHeader || null, in_reply_to: inReplyTo || null,
        references_header: references || null, resend_id: emailId, thread_id: threadId,
        received_at: timestamp && Number.isFinite(Date.parse(timestamp)) ? new Date(timestamp).toISOString() : new Date().toISOString(),
        is_read: false,
      }).select('id').maybeSingle();
      if (inserted.error?.code === '23505') {
        message = checked(await admin.from('email_messages').select('id').eq('resend_id', emailId).maybeSingle()).data;
      } else {
        checked(inserted); message = inserted.data; created = !!message;
      }
      if (!message) throw new Error('Message was not stored');
    }
    const attachmentMetadata = Array.isArray(email.attachments) ? email.attachments : [];
    if (attachmentMetadata.length) {
      const allAttachments: unknown[] = [];
      let cursor = '';
      do {
        const list = await receivingApi(`${encodeURIComponent(emailId)}/attachments?limit=100${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`);
        if (!Array.isArray(list.data)) throw new Error('Attachment list missing');
        allAttachments.push(...list.data);
        const next = string(object(list.data.at(-1)).id);
        if (list.has_more === true && (!next || next === cursor)) throw new Error('Invalid attachment pagination');
        cursor = list.has_more === true ? next : '';
      } while (cursor);
      for (let index = 0; index < allAttachments.length; index++) {
        const attachment = object(allAttachments[index]);
        const filename = string(attachment.filename) || 'attachment';
        const path = `inbound/${message.id}/${index}-${filename.replace(/[^\w.-]+/g, '_').slice(-120)}`;
        const contentType = string(attachment.content_type) || 'application/octet-stream';
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path)));
        const hex = Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
        const attachmentId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        const existing = checked(await admin.from('email_attachments').select('id').eq('id', attachmentId).maybeSingle()).data;
        if (existing) continue;
        checked(await admin.from('email_attachments').upsert({
          id: attachmentId, message_id: message.id, filename, content_type: contentType,
          size_bytes: Math.max(0, Math.min(2147483647, Number(attachment.size) || 0)), storage_path: '',
          provider_attachment_id: string(attachment.id), content_id: string(attachment.content_id) || null,
        }, { onConflict: 'id' }));
        checked(await admin.from('email_messages').update({ has_attachments: true }).eq('id', message.id));
      }
    }
    if (created) checked(await admin.from('email_activity_log').insert({ action: 'received', message_id: message.id, details: { delivered_to: deliveredTo } }));
    return await finish(message.id);
  } catch (error) {
    console.error('Inbound delivery failed', error instanceof Error ? error.message : object(error).code);
    if (admin && logId) await admin.from('email_inbound_log').update({ processed: false, error: error instanceof Error ? error.message : 'Database operation failed' }).eq('id', logId);
    return json({ error: 'Email processing failed; delivery can be retried' }, 500);
  }
});
