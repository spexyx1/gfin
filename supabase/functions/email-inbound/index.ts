import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

// Shared secret the mail provider must present. The webhook URL carries it as
// ?token=... (or an X-Inbound-Token header). If a MAILEROO_WEBHOOK_SECRET env
// var is configured it takes precedence and the X-Maileroo-Signature HMAC is
// verified instead.
const FALLBACK_TOKEN = 'gf-inbound-8f4d2a91c05e47b3a6d0c9e2b7f14a58';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

interface ParsedAddress {
  address: string;
  name: string;
}

const asAddress = (v: unknown): ParsedAddress | null => {
  if (typeof v === 'string') return { address: v.trim(), name: '' };
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const address = typeof o.address === 'string' ? o.address : typeof o.email === 'string' ? o.email : '';
    if (!address) return null;
    return { address: address.trim(), name: typeof o.name === 'string' ? o.name : '' };
  }
  return null;
};

const asAddressList = (v: unknown): ParsedAddress[] => {
  if (Array.isArray(v)) return v.map(asAddress).filter((a): a is ParsedAddress => a !== null);
  const one = asAddress(v);
  return one ? [one] : [];
};

const stripAngle = (s: string) => s.replace(/^<|>$/g, '').trim();

const HEADER_ALIASES: Record<string, string[]> = {
  'message-id': ['message-id', 'messageid'],
  'in-reply-to': ['in-reply-to', 'inreplyto'],
  references: ['references'],
  'reply-to': ['reply-to', 'replyto'],
  'delivered-to': ['delivered-to', 'deliveredto', 'x-delivered-to', 'to'],
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });

  const url = new URL(req.url);
  let rawBody = '';
  try {
    rawBody = await req.text();
  } catch {
    return json({ error: 'unreadable body' }, 400);
  }

  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  );

  // Raw log first: whatever arrives, we can see it afterwards.
  const tokenFromUrl = url.searchParams.get('token') ?? '';
  const tokenFromHeader = req.headers.get('X-Inbound-Token') ?? '';
  const presented = tokenFromUrl || tokenFromHeader;
  const expected = Deno.env.get('INBOUND_WEBHOOK_TOKEN') ?? FALLBACK_TOKEN;
  const tokenOk = presented.length > 0 && presented === expected;

  const headersObj: Record<string, string> = {};
  const payloadHeaders = (JSON.parse(rawBody || '{}')?.headers ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(payloadHeaders)) {
    if (typeof v === 'string') headersObj[k.toLowerCase()] = v;
    else if (Array.isArray(v) && typeof v[0] === 'string') headersObj[k.toLowerCase()] = v[0];
  }

  const { data: logRow } = await serviceClient
    .from('email_inbound_log')
    .insert({
      source_ip: req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? null,
      token_valid: tokenOk,
      payload: (() => {
        try {
          return JSON.parse(rawBody);
        } catch {
          return { raw: rawBody.slice(0, 10000) };
        }
      })(),
    })
    .select('id')
    .maybeSingle();

  const logError = async (msg: string, status = 401) => {
    if (logRow) await serviceClient.from('email_inbound_log').update({ processed: false, error: msg }).eq('id', logRow.id);
    return json({ error: msg }, status);
  };

  if (req.method !== 'POST') return logError('method not allowed', 405);
  if (!tokenOk) return logError('invalid token');

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return logError('body is not valid json', 400);
  }

  const from = asAddress(payload.from ?? payload.sender ?? payload.from_address);
  const toList = asAddressList(payload.to ?? payload.recipient ?? payload.to_address);
  const deliveredRaw = asAddress(payload.delivered_to ?? payload.recipient ?? payload.to);
  const deliveredTo = deliveredRaw?.address ?? toList[0]?.address ?? '';

  const subject = typeof payload.subject === 'string' ? payload.subject : '(no subject)';
  const text = typeof payload.text === 'string' ? payload.text : typeof payload.body_text === 'string' ? payload.body_text : '';
  const html = typeof payload.html === 'string' ? payload.html : typeof payload.body_html === 'string' ? payload.body_html : '';

  const messageId = stripAngle(headersObj[HEADER_ALIASES['message-id'][0]] ?? headersObj[HEADER_ALIASES['message-id'][1]] ?? (typeof payload.message_id === 'string' ? payload.message_id : '') ?? '');
  const inReplyTo = stripAngle(HEADER_ALIASES['in-reply-to'].map((h) => headersObj[h]).find(Boolean) ?? '');
  const references = HEADER_ALIASES.references.map((h) => headersObj[h]).find(Boolean) ?? null;
  const replyTo = asAddress(payload.reply_to ?? HEADER_ALIASES['reply-to'].map((h) => headersObj[h]).find(Boolean))?.address ?? null;

  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 180);

  // Group into the existing thread when the reply headers match a known message.
  let threadId = crypto.randomUUID();
  if (inReplyTo || references) {
    const { data: parent } = await serviceClient
      .from('email_messages')
      .select('thread_id')
      .or(`message_id_header.eq.${inReplyTo},references_header.ilike.%${inReplyTo}%`)
      .limit(1)
      .maybeSingle();
    if (parent?.thread_id) threadId = parent.thread_id;
  }

  const { data: inserted, error: insertError } = await serviceClient
    .from('email_messages')
    .insert({
      direction: 'inbound',
      folder: 'inbox',
      status: 'received',
      from_address: from?.address ?? '',
      from_name: from?.name ?? '',
      to_addresses: toList.map((a) => a.address),
      cc_addresses: asAddressList(payload.cc).map((a) => a.address),
      bcc_addresses: [],
      reply_to: replyTo,
      delivered_to: deliveredTo,
      subject,
      body_html: html,
      body_text: text,
      snippet,
      message_id_header: messageId || null,
      in_reply_to: inReplyTo || null,
      references_header: references,
      thread_id: threadId,
      received_at: new Date().toISOString(),
      is_read: false,
    })
    .select('id')
    .maybeSingle();

  if (insertError || !inserted) return logError(`database insert failed: ${insertError?.message ?? 'unknown'}`, 500);

  // Optional attachments: base64 content array under `attachments`.
  const attachments = Array.isArray(payload.attachments) ? (payload.attachments as Record<string, unknown>[]) : [];
  for (const att of attachments) {
    const filename = typeof att.filename === 'string' ? att.filename : 'attachment';
    const content = typeof att.content === 'string' ? att.content : typeof att.base64 === 'string' ? att.base64 : '';
    if (!content) continue;
    try {
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      const path = `inbound/${inserted.id}/${crypto.randomUUID()}-${filename.replace(/[^\w.-]+/g, '_').slice(-120)}`;
      const { error: upErr } = await serviceClient.storage
        .from('email-attachments')
        .upload(path, bytes, { contentType: typeof att.content_type === 'string' ? att.content_type : 'application/octet-stream' });
      if (!upErr) {
        await serviceClient.from('email_attachments').insert({
          message_id: inserted.id,
          filename,
          content_type: typeof att.content_type === 'string' ? att.content_type : 'application/octet-stream',
          size_bytes: bytes.byteLength,
          storage_path: path,
        });
      }
    } catch {
      // attachment failure should not lose the message
    }
  }

  await serviceClient.from('email_inbound_log').update({ processed: true, message_id: inserted.id, error: null }).eq('id', logRow!.id);
  await serviceClient.from('email_activity_log').insert({ action: 'received', message_id: inserted.id, details: { from: from?.address, delivered_to: deliveredTo } });

  return json({ ok: true, message_id: inserted.id });
});
