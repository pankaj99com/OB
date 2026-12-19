/**
 * External integrations: Razorpay (payments) and Twilio (SMS + WhatsApp).
 * Each runs LIVE when its environment variables are set, otherwise in DEMO mode
 * (payments are simulated, messages are recorded in the notifications log only).
 */
const crypto = require('crypto');

const env = (k) => (process.env[k] || '').trim();
const rp = () => ({ key: env('RAZORPAY_KEY_ID'), secret: env('RAZORPAY_KEY_SECRET'), webhook: env('RAZORPAY_WEBHOOK_SECRET') });
const tw = () => ({ sid: env('TWILIO_ACCOUNT_SID'), token: env('TWILIO_AUTH_TOKEN'), sms: env('TWILIO_SMS_FROM'), wa: env('TWILIO_WHATSAPP_FROM') });

const razorpayLive = () => !!(rp().key && rp().secret);
const twilioLive = () => !!(tw().sid && tw().token && (tw().sms || tw().wa));

function basic(u, p) { return 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64'); }

// ---------- Razorpay ----------
async function razorpayCreateOrder(amountRupees, receipt, notes) {
  const { key, secret } = rp();
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: basic(key, secret), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt, notes }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Razorpay: ${j.error ? j.error.description : r.status}`);
  return j.id;
}
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'); const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function razorpayVerifyPayment(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', rp().secret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}
function razorpayVerifyWebhook(rawBody, signature) {
  if (!rp().webhook) return false;
  const expected = crypto.createHmac('sha256', rp().webhook).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}
async function razorpayRefund(paymentId, amountRupees) {
  const { key, secret } = rp();
  const r = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST', headers: { Authorization: basic(key, secret), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), speed: 'normal' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Razorpay refund: ${j.error ? j.error.description : r.status}`);
  return j.id;
}

// ---------- Twilio ----------
function toE164(phone) {
  const d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) return d;
  if (d.length === 10) return '+91' + d; // Indian mobile without country code
  return '+' + d;
}
async function twilioSend(channel, to, body) {
  const { sid, token, sms, wa } = tw();
  const from = channel === 'whatsapp' ? wa : sms;
  if (!from) throw new Error(`No Twilio ${channel} sender configured`);
  const params = new URLSearchParams({
    To: channel === 'whatsapp' ? `whatsapp:${to}` : to,
    From: channel === 'whatsapp' && !from.startsWith('whatsapp:') ? `whatsapp:${from}` : from,
    Body: body,
  });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST', headers: { Authorization: basic(sid, token), 'Content-Type': 'application/x-www-form-urlencoded' }, body: params,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Twilio ${j.code || r.status}: ${j.message || 'send failed'}`);
  return j.sid;
}

function status() {
  return {
    razorpay: razorpayLive() ? 'live' : 'demo',
    razorpay_webhook: rp().webhook ? 'configured' : 'not set',
    twilio_sms: twilioLive() && tw().sms ? 'live' : 'demo',
    twilio_whatsapp: twilioLive() && tw().wa ? 'live' : 'demo',
    app_url: env('APP_URL') || 'http://localhost:3000',
  };
}

module.exports = {
  razorpayLive, twilioLive, razorpayKey: () => rp().key, razorpayCreateOrder, razorpayVerifyPayment, razorpayVerifyWebhook,
  razorpayRefund, twilioSend, toE164, status, appUrl: () => env('APP_URL') || 'http://localhost:3000',
};
