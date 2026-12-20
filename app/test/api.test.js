// API tests mapped to the QA scenarios in the Office BOX blueprint (section 9).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obtest-'));
for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']) delete process.env[k];
process.env.OB_DB = path.join(tmp, 'test.db');
process.env.OB_MEDIA = path.join(tmp, 'media');
fs.mkdirSync(path.join(tmp, 'media', 'videos'), { recursive: true });
fs.copyFileSync(path.join(__dirname, '..', 'media', 'videos', 'B-1219-03.mp4'), path.join(tmp, 'media', 'videos', 'B-1219-03.mp4'));
const app = require('../server');
const { db } = require('../db');

let server, base;
const tok = {};
async function call(p, { token, body, raw, headers = {}, method } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = 'Bearer ' + token;
  let b;
  if (raw) b = raw; else if (body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(base + '/api' + p, { method: method || (b ? 'POST' : 'GET'), headers: h, body: b });
  return { status: r.status, body: await r.json().catch(() => null), res: r };
}
const login = async (email) => (await call('/auth/login', { body: { email, password: 'demo123' } })).body.token;
const userId = (email) => db.prepare('SELECT id FROM users WHERE email=?').get(email).id;
const itemId = (name) => db.prepare('SELECT id FROM menu_items WHERE name=?').get(name).id;
// next delivery day (Mon–Sat) after today in IST
const tomorrow = () => new Date(Date.now() + 5.5 * 3600e3 + 864e5).toISOString().slice(0, 10);

before(async () => {
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, e] of Object.entries({ rahul: 'rahul@demo.in', sneha: 'sneha@demo.in', priya: 'priya@officebox.in', kavya: 'kavya@officebox.in', kitchen: 'kitchen@officebox.in', admin: 'admin@officebox.in', driver: 'driver@officebox.in', driver2: 'driver2@officebox.in' })) tok[k] = await login(e);
});
after(() => { server.close(); });

test('login rejects wrong password', async () => {
  const r = await call('/auth/login', { body: { email: 'rahul@demo.in', password: 'nope' } });
  assert.equal(r.status, 401);
});

test('registration requires health-data consent', async () => {
  const r = await call('/auth/register', { body: { name: 'A', email: 'a@x.in', password: 'secret1' } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Consent/);
  const ok = await call('/auth/register', { body: { name: 'A', email: 'a@x.in', password: 'secret1', consent: true, conditions: ['Thyroid'] } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.category, 'Thyroid Balanced');
  assert.ok(ok.body.user.dietician_id, 'auto-assigned a dietician');
  assert.equal(ok.body.user.boxes.length, 2, 'two ID-tagged boxes');
});

test('QA-01 valid PDF lab report is stored, dated and in history', async () => {
  const pdf = Buffer.from('%PDF-1.4\n% sample\n%%EOF');
  const r = await call('/reports', { token: tok.rahul, raw: pdf, headers: { 'x-filename': 'hba1c.pdf', 'x-report-type': 'HbA1c + Lipid Profile', 'x-report-date': '2026-12-01' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.report_date, '2026-12-01');
  assert.ok(r.body.version >= 2, 'version history increments');
  const list = await call('/reports', { token: tok.rahul });
  assert.ok(list.body.some((x) => x.id === r.body.id));
});

test('QA-02 executable renamed as PDF is rejected and nothing stored', async () => {
  const before = db.prepare('SELECT COUNT(*) n FROM lab_reports').get().n;
  const r = await call('/reports', { token: tok.rahul, raw: Buffer.from('MZ\x90\x00 this is an exe'), headers: { 'x-filename': 'virus.pdf' } });
  assert.equal(r.status, 415);
  assert.match(r.body.error, /not a real PDF/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM lab_reports').get().n, before);
});

test('QA-03 generated plan respects dietician rules and allergies', async () => {
  const sneha = userId('sneha@demo.in');
  const noSub = await call(`/dietician/members/${sneha}/generate`, { token: tok.kavya, body: { days: 6 } });
  assert.equal(noSub.status, 402, 'pay-per-meal member has no subscription to plan against');
  const menu = await call('/menu', { token: tok.sneha });
  assert.equal(menu.body.find((i) => i.name === 'Power Paneer Wrap').allowed, false, 'peanut allergy blocks the wrap');
  const nisha = userId('nisha@demo.in');
  const r = await call(`/dietician/members/${nisha}/generate`, { token: tok.kavya, body: { days: 6 } });
  assert.equal(r.status, 200);
  assert.ok(r.body.created > 0);
  const items = db.prepare("SELECT i.*, o.status FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE o.member_id=? AND o.source='dietician-plan'").all(nisha);
  assert.ok(items.length);
  for (const i of items) {
    assert.equal(i.category, 'PCOS & Weight');
    assert.equal(i.status, 'placed', 'covered by the subscription, no payment needed');
  }
});

test('QA-04 member cannot order outside the approved menu', async () => {
  const r = await call('/orders', { token: tok.rahul, body: { item_id: itemId('Grilled Salmon Oat Bowl'), date: tomorrow() } });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /Selection blocked/);
});

test('meals can be ordered for Sundays', async () => {
  let d = new Date(Date.now() + 5.5 * 3600e3 + 864e5);
  while (d.getUTCDay() !== 0) d = new Date(d.getTime() + 864e5);
  const r = await call('/orders', { token: tok.sneha, body: { item_id: itemId('Quinoa Chickpea Bowl'), date: d.toISOString().slice(0, 10) } });
  assert.equal(r.status, 200);
});

test('addresses and driver locations are limited to Whitefield & Varthur', async () => {
  const bad = await call('/me', { token: tok.sneha, method: 'PUT', body: { address: 'DLF Phase 3, Gurugram' } });
  assert.equal(bad.status, 422);
  const ok = await call('/me', { token: tok.sneha, method: 'PUT', body: { address: 'Varthur Road, Varthur, Bengaluru' } });
  assert.equal(ok.status, 200);
  const far = await call('/driver/location', { token: tok.driver, body: { lat: 28.5, lng: 77.09 } });
  assert.equal(far.status, 200);
  assert.equal(far.body.lat, 12.9392, 'outside the area falls back to the Bengaluru kitchen base');
});

test('pay-per-meal: order waits for payment, is hidden from kitchen, and payment confirms it', async () => {
  const sneha = userId('sneha@demo.in');
  db.prepare("UPDATE orders SET status='cancelled' WHERE member_id=? AND date=?").run(sneha, tomorrow());
  const r = await call('/orders', { token: tok.sneha, body: { item_id: itemId('Quinoa Chickpea Bowl'), date: tomorrow() } });
  assert.equal(r.status, 200);
  assert.match(r.body.box_code, /^OB-3318-[AB]$/);
  assert.equal(r.body.status, 'awaiting_payment');
  assert.equal(r.body.checkout.provider, 'demo');
  assert.equal(r.body.checkout.amount, 49000, '₹490 in paise');
  const k = await call(`/kitchen/day?date=${tomorrow()}`, { token: tok.kitchen });
  assert.ok(!k.body.orders.some((o) => o.id === r.body.id), 'unpaid orders never reach the kitchen');
  const fake = await call(`/payments/${r.body.checkout.payment_id}/verify`, { token: tok.sneha, body: { razorpay_order_id: 'x', razorpay_payment_id: 'y', razorpay_signature: 'z' } });
  assert.equal(fake.status, 400);
  const other = await call(`/payments/${r.body.checkout.payment_id}/demo-pay`, { token: tok.rahul, body: { method: 'upi' } });
  assert.equal(other.status, 404, 'cannot pay for someone else');
  const pay = await call(`/payments/${r.body.checkout.payment_id}/demo-pay`, { token: tok.sneha, body: { method: 'upi' } });
  assert.equal(pay.status, 200);
  const o = db.prepare('SELECT status, payment_id FROM orders WHERE id=?').get(r.body.id);
  assert.equal(o.status, 'placed');
  assert.equal(o.payment_id, r.body.checkout.payment_id);
  const again = await call(`/payments/${r.body.checkout.payment_id}/demo-pay`, { token: tok.sneha, body: {} });
  assert.equal(again.status, 409, 'cannot pay twice');
});

test('monthly subscription purchase activates the plan and schedules the whole month', async () => {
  const reg = await call('/auth/register', { body: { name: 'Vikram Sethi', email: 'vikram@x.in', phone: '9811122233', password: 'secret1', consent: true, conditions: ['Diabetes'] } });
  const t = reg.body.token;
  const blocked = await call('/plan', { token: t, method: 'PUT', body: { model: 'dietician' } });
  assert.equal(blocked.status, 402, 'cannot switch to a paid plan without paying');
  const co = await call('/subscriptions', { token: t, body: { model: 'dietician' } });
  assert.equal(co.body.amount_rupees, 11999);
  await call(`/payments/${co.body.payment_id}/demo-pay`, { token: t, body: { method: 'card' } });
  const me = await call('/me', { token: t });
  assert.equal(me.body.plan_model, 'dietician');
  assert.equal(me.body.subscription.status, 'active');
  const n = db.prepare("SELECT COUNT(*) n FROM orders WHERE member_id=? AND status='placed'").get(me.body.id).n;
  assert.ok(n >= 28 && n <= 31, `about a month of daily lunches (got ${n})`);
  const msgs = await call('/notifications', { token: t });
  const receipt = msgs.body.find((m) => m.event === 'subscription_paid');
  assert.ok(receipt, 'payment receipt sent');
  assert.equal(receipt.to_addr, '+919811122233', 'phone normalised to E.164');
  assert.deepEqual(msgs.body.filter((m) => m.event === 'subscription_paid').map((m) => m.channel).sort(), ['sms', 'whatsapp']);
});

test('Razorpay signatures: valid HMAC accepted, tampered rejected; webhook needs a valid signature', async () => {
  const I = require('../integrations');
  const crypto = require('crypto');
  process.env.RAZORPAY_KEY_SECRET = 'test_secret';
  const sig = crypto.createHmac('sha256', 'test_secret').update('order_1|pay_1').digest('hex');
  assert.equal(I.razorpayVerifyPayment('order_1', 'pay_1', sig), true);
  assert.equal(I.razorpayVerifyPayment('order_1', 'pay_2', sig), false);
  delete process.env.RAZORPAY_KEY_SECRET;
  const wh = await call('/payments/webhook', { raw: Buffer.from('{"event":"payment.captured"}'), headers: { 'x-razorpay-signature': 'bad' } });
  assert.equal(wh.status, 400);
});

test('QA-05/QA-07 dispatch assigns a partner + OTP; delivery needs the right box AND the OTP', async () => {
  const sneha = userId('sneha@demo.in');
  const o = db.prepare("SELECT id FROM orders WHERE code='ORD-1043'").get(); // Sneha, packed
  const noDriver = await call('/kitchen/scan', { token: tok.kitchen, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'dispatch' } });
  assert.equal(noDriver.status, 400);
  const disp = await call('/kitchen/scan', { token: tok.kitchen, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'dispatch', driver_id: userId('driver@officebox.in') } });
  assert.equal(disp.body.result, 'match');
  const { otp } = db.prepare('SELECT otp FROM orders WHERE id=?').get(o.id);
  assert.match(otp, /^\d{4}$/);
  const sms = db.prepare("SELECT body FROM notifications WHERE user_id=? AND event='dispatched'").get(sneha);
  assert.ok(sms.body.includes(otp), 'OTP sent to member');
  const kitchenView = await call(`/orders/${o.id}`, { token: tok.kitchen });
  assert.equal(kitchenView.body.otp, undefined, 'kitchen never sees the OTP');
  const memberView = await call(`/orders/${o.id}`, { token: tok.sneha });
  assert.equal(memberView.body.otp, otp);
  assert.equal(memberView.body.driver.name, 'Suresh Yadav');

  const byKitchen = await call('/kitchen/scan', { token: tok.kitchen, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'deliver', otp } });
  assert.equal(byKitchen.status, 403);
  const otherDriver = await call('/kitchen/scan', { token: tok.driver2, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'deliver', otp } });
  assert.equal(otherDriver.status, 403);
  const bad = await call('/kitchen/scan', { token: tok.driver, body: { order_id: o.id, scanned: 'OB-2471-A', stage: 'deliver', otp } });
  assert.equal(bad.body.result, 'mismatch');
  const wrongOtp = await call('/kitchen/scan', { token: tok.driver, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'deliver', otp: '0000' === otp ? '1111' : '0000' } });
  assert.equal(wrongOtp.status, 422);
  assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(o.id).status, 'dispatched');
  const ok = await call('/kitchen/scan', { token: tok.driver, body: { order_id: o.id, scanned: 'OB-3318-A', stage: 'deliver', otp, location: '12.97,77.75' } });
  assert.equal(ok.body.result, 'match');
  const row = db.prepare('SELECT status, status_at, delivered_location FROM orders WHERE id=?').get(o.id);
  assert.equal(row.status, 'delivered');
  assert.ok(row.status_at);
  assert.equal(row.delivered_location, '12.97,77.75');
});

test('driver app lists only own deliveries and shares live location with the member', async () => {
  const d = await call('/driver/deliveries', { token: tok.driver });
  assert.ok(d.body.deliveries.length >= 2);
  const d2 = await call('/driver/deliveries', { token: tok.driver2 });
  assert.equal(d2.body.deliveries.length, 0);
  await call('/driver/location', { token: tok.driver, body: { lat: 12.97, lng: 77.75 } });
  const o = db.prepare("SELECT id FROM orders WHERE code='ORD-1042'").get();
  const v = await call(`/orders/${o.id}`, { token: tok.rahul });
  assert.equal(v.body.driver.location.lat, 12.97);
  const issue = await call('/driver/issue', { token: tok.driver, body: { order_id: o.id, reason: 'Reception closed' } });
  assert.equal(issue.status, 200);
  assert.ok(db.prepare("SELECT id FROM notifications WHERE event='delivery_issue'").get());
  assert.equal((await call('/driver/deliveries', { token: tok.rahul })).status, 403);
});

test('cancelling a paid meal refunds it', async () => {
  const arjun = await login('arjun@demo.in');
  const r = await call('/orders', { token: arjun, body: { item_id: itemId('Grilled Salmon Oat Bowl'), date: tomorrow() } });
  await call(`/payments/${r.body.checkout.payment_id}/demo-pay`, { token: arjun, body: {} });
  const c = await call(`/orders/${r.body.id}`, { token: arjun, method: 'DELETE' });
  assert.equal(c.status, 200);
  assert.match(c.body.refund, /^demo_rfnd_/);
  assert.equal(db.prepare('SELECT status FROM payments WHERE id=?').get(r.body.checkout.payment_id).status, 'refunded');
});

test('admin can change prices; change is audited', async () => {
  const r = await call('/admin/settings', { token: tok.admin, method: 'PUT', body: { hybrid: 12499 } });
  assert.equal(r.body.pricing.hybrid, 12499);
  assert.ok(db.prepare("SELECT id FROM audit WHERE action='PRICING_UPDATE'").get());
  assert.equal((await call('/admin/settings', { token: tok.rahul, method: 'PUT', body: { hybrid: 1 } })).status, 403);
});

test('QA-06 batch is linked to video and QA sign-off; low temperature fails QA', async () => {
  const sneha = userId('sneha@demo.in');
  const item = itemId('Quinoa Chickpea Bowl');
  const b = await call('/kitchen/batches', { token: tok.kitchen, body: { item_id: item, date: tomorrow(), chef: 'Chef Meera', lot: 'L-1' } });
  assert.equal(b.status, 200);
  const cold = await call(`/kitchen/batches/${b.body.id}/qa`, { token: tok.kitchen, body: { core_temp: 60, weight_g: 450 } });
  assert.equal(cold.status, 422);
  const qa = await call(`/kitchen/batches/${b.body.id}/qa`, { token: tok.kitchen, body: { core_temp: 82, weight_g: 452 } });
  assert.equal(qa.status, 200);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(32)]);
  const v = await call(`/kitchen/batches/${b.body.id}/video`, { token: tok.kitchen, raw: mp4 });
  assert.equal(v.status, 200);
  const row = db.prepare('SELECT * FROM batches WHERE id=?').get(b.body.id);
  assert.ok(row.video && row.qa_by && row.qa_at);
  const o = db.prepare('SELECT * FROM orders WHERE member_id=? AND date=? AND batch_id=?').get(sneha, tomorrow(), b.body.id);
  assert.equal(o.status, 'qa_passed');
});

test('batch video is only visible to members whose meal was in that batch', async () => {
  const b = db.prepare("SELECT id FROM batches WHERE code='B-1219-03'").get();
  const own = await fetch(`${base}/api/media/batch/${b.id}/video?t=${tok.rahul}`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(own.status, 206);
  assert.equal(own.headers.get('content-type'), 'video/mp4');
  const other = await call(`/media/batch/${b.id}/video`, { token: tok.sneha });
  assert.equal(other.status, 403);
  const anon = await call(`/media/batch/${b.id}/video`);
  assert.equal(anon.status, 401);
});

test('QA-08 dietician from another team is denied and the attempt is logged', async () => {
  const rahul = userId('rahul@demo.in');
  const r = await call(`/dietician/members/${rahul}`, { token: tok.kavya });
  assert.equal(r.status, 403);
  const rep = await call(`/reports?member=${rahul}`, { token: tok.kavya });
  assert.equal(rep.status, 403);
  const log = db.prepare("SELECT * FROM audit WHERE action='ACCESS_DENIED' AND entity_id=?").all(String(rahul));
  assert.ok(log.length >= 2);
});

test('QA-09 dietician plan edit is audited with before/after values', async () => {
  const rahul = userId('rahul@demo.in');
  const r = await call(`/dietician/members/${rahul}`, { token: tok.priya, method: 'PUT', body: { category: 'Cholesterol Friendly' } });
  assert.equal(r.status, 200);
  const a = db.prepare("SELECT * FROM audit WHERE action='PLAN_EDIT' ORDER BY id DESC").get();
  const d = JSON.parse(a.detail);
  assert.deepEqual(d, { before: { category: 'Blood Sugar Friendly' }, after: { category: 'Cholesterol Friendly' } });
  assert.equal(a.user_id, userId('priya@officebox.in'));
});

test('role checks: members cannot use kitchen or admin APIs', async () => {
  assert.equal((await call('/kitchen/day', { token: tok.rahul })).status, 403);
  assert.equal((await call('/admin/audit', { token: tok.rahul })).status, 403);
});

test('labels endpoint returns a QR code per box', async () => {
  const r = await call('/kitchen/labels', { token: tok.kitchen });
  assert.equal(r.status, 200);
  assert.ok(r.body.length);
  assert.match(r.body[0].qr, /^<svg/);
});

test('story page and its live change history are served', async () => {
  const story = await fetch(base + '/story');
  assert.equal(story.status, 200);
  assert.match(await story.text(), /The Office BOX Story/);
  const log = await fetch(base + '/changelog.md');
  assert.equal(log.status, 200);
  assert.match(await log.text(), /^## \[Unreleased\]/m);
});
