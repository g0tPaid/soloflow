const templateName = 'soloflow_project_meeting_minutes_v1';
const header = 'Project Meeting Minutes';
const body = 'Hello {{1}},\n\nThank you for meeting with us. Please find the meeting record below.\n\n*Project:* {{2}}\n*Date and time:* {{3}}\n*Participants:* {{4}}\n*Discussion summary:* {{5}}\n\nPlease reply if you would like to clarify any point or add anything to this record.';
const footer = 'Sourcing Center | Seven Color Trading Co Ltd';

async function sendProjectMinutes(env, message, reply) {
  const { WHATSAPP_WABA_ID: account, WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_PHONE_NUMBER_ID: sender } = env;
  if (!account || !token || !sender) return reply(409, { state: 'not_configured' });
  const check = message.action === 'check';
  const maxLengths = [70, 100, 80, 120, 360];
  if (!check && (message.action !== 'send' || !/^[1-9]\d{6,14}$/.test(message.to || '') ||
      !Array.isArray(message.values) || message.values.length !== maxLengths.length ||
      message.values.some((value, index) => typeof value !== 'string' || !value.trim() || value.length > maxLengths[index] || /[\r\n\t]/.test(value)))) {
    return reply(422, { state: 'rejected' });
  }

  const graph = 'https://graph.facebook.com/v25.0/';
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const endpoint = graph + account + '/message_templates';
  const query = new URLSearchParams({ name: templateName, fields: 'name,status,language,category,components', limit: '20' });
  let template;
  try {
    const response = await fetch(endpoint + '?' + query, { headers, signal: AbortSignal.timeout(7000) });
    const result = await response.json();
    if (!response.ok || !Array.isArray(result.data)) return reply(409, { state: 'template_not_ready' });
    template = result.data.find(item => item.name === templateName && item.language === 'en');
    if (!template) {
      const created = await fetch(endpoint, {
        method: 'POST', headers, signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          name: templateName, language: 'en', category: 'UTILITY',
          components: [
            { type: 'HEADER', format: 'TEXT', text: header },
            { type: 'BODY', text: body, example: { body_text: [['Amira', 'Packaging samples', '8 December 2026 at 14:30 (Asia/Shanghai)', 'Amira and the sourcing team', 'Reviewed material options and confirmed the sample dimensions.']] } },
            { type: 'FOOTER', text: footer },
          ],
        }),
      });
      const result = await created.json();
      return reply(409, { state: created.ok || result.error?.code === 2388024 ? 'template_pending' : 'template_not_ready' });
    }
  } catch { return reply(409, { state: 'template_not_ready' }); }

  if (template.status === 'PENDING') return reply(409, { state: 'template_pending' });
  if (template.status !== 'APPROVED' || template.category !== 'UTILITY' ||
      template.components?.find(part => part.type === 'BODY')?.text !== body) {
    return reply(409, { state: 'template_not_ready' });
  }
  if (check) return reply(200, { state: 'ready' });

  try {
    const response = await fetch(graph + sender + '/messages', {
      method: 'POST', headers, signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: message.to, type: 'template',
        template: {
          name: template.name, language: { code: template.language },
          components: [{ type: 'body', parameters: message.values.map(text => ({ type: 'text', text })) }],
        },
      }),
    });
    const result = await response.json();
    if (response.ok && result.messages?.[0]?.id) return reply(200, { accepted: true, message_id: result.messages[0].id });
    if (response.status >= 400 && response.status < 500 && result.error) return reply(422, { state: 'rejected' });
  } catch { /* Delivery may already have been accepted. */ }
  return reply(502, { state: 'unknown' });
}

module.exports = { sendProjectMinutes };
