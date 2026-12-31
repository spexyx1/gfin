import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const userClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: user, error: authError } = await userClient.auth.getUser();
    if (authError || !user.user) return json({ error: 'Not signed in' }, 401);
    const { data: allowed, error: roleError } = await userClient.rpc('is_current_user_sitemaster');
    if (roleError || allowed !== true) return json({ error: 'Not allowed' }, 403);
    const body = await req.json();
    if (typeof body.attachment_id !== 'string' || body.confirmed !== true) return json({ error: 'Download confirmation required' }, 400);
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const { data: attachment, error } = await admin.from('email_attachments').select('*').eq('id', body.attachment_id).maybeSingle();
    if (error) throw error;
    if (!attachment) return json({ error: 'Attachment unavailable' }, 404);
    if (attachment.storage_path) {
      const { data, error: urlError } = await admin.storage.from('email-attachments').createSignedUrl(attachment.storage_path, 60, { download: attachment.filename });
      if (urlError || !data) throw urlError;
      return json({ url: data.signedUrl });
    }
    const { data: message, error: messageError } = await admin.from('email_messages').select('resend_id').eq('id', attachment.message_id).maybeSingle();
    if (messageError) throw messageError;
    if (!message?.resend_id || !attachment.provider_attachment_id) return json({ error: 'Attachment unavailable' }, 404);
    const response = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(message.resend_id)}/attachments/${encodeURIComponent(attachment.provider_attachment_id)}`, {
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY') ?? ''}` }, redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Attachment metadata request failed: ${response.status}`);
    const metadata = await response.json();
    if (typeof metadata.download_url !== 'string') throw new Error('Attachment URL missing');
    const url = new URL(metadata.download_url);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      !['cdn.resend.app', 'cdn.resend.com'].includes(url.hostname)) throw new Error('Attachment URL not allowed');
    return json({ url: url.href });
  } catch (error) {
    console.error('Attachment download request failed', error instanceof Error ? error.message : 'Database error');
    return json({ error: 'Could not retrieve this attachment. It may no longer be retained by the mail provider.' }, 500);
  }
});
