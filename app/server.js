const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const D = require('./db');
const I = require('./integrations');

const { db, today, addDays } = D;
D.init();

const MEDIA = process.env.OB_MEDIA || path.join(__dirname, 'media');
const UPLOADS = path.join(MEDIA, 'uploads');
const VIDEOS = path.join(MEDIA, 'videos');
fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(VIDEOS, { recursive: true });

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
  next();
});
app.use('/vendor/jsQR.js', (req, res) => res.sendFile(require.resolve('jsqr/dist/jsQR.js')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const json = express.json({ limit: '200kb' });
const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const nowIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);

function audit(user, action, entity, id, detail = '') {
  run('INSERT INTO audit(user_id,action,entity,entity_id,detail,at) VALUES(?,?,?,?,?,?)', user ? user.id : null, action, entity, String(id ?? ''), typeof detail === 'string' ? detail : JSON.stringify(detail), nowIST());
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const wrap = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.then) r.catch(next); } catch (e) { next(e); } };

function publicUser(u) {
  if (!u) return null;
  const { salt, hash, ...rest } = u;
  rest.conditions = JSON.parse(rest.conditions || '[]');
  if (rest.dietician_id) rest.dietician = one('SELECT id,name,phone FROM users WHERE id=?', rest.dietician_id);
  if (rest.member_code) rest.boxes = [rest.member_code + '-A', rest.member_code + '-B'];
  if (rest.role === 'member') rest.subscription = activeSub(rest.id) || null;
  return rest;
}

// ---------- notifications (Twilio SMS + WhatsApp, or demo log) ----------
function notify(userId, event, body) {
  const u = one('SELECT id, phone, notify_sms, notify_whatsapp FROM users WHERE id=?', userId);
  if (!u) return;
  const to = I.toE164(u.phone);
  const st = I.status();
  const channels = [u.notify_sms ? 'sms' : null, u.notify_whatsapp ? 'whatsapp' : null].filter(Boolean);
  for (const ch of channels) {
    const live = (ch === 'sms' ? st.twilio_sms : st.twilio_whatsapp) === 'live';
    const status = !to ? 'skipped (no phone)' : live ? 'queued' : 'demo';
    const id = Number(run('INSERT INTO notifications(user_id,channel,to_addr,event,body,status,created_at) VALUES(?,?,?,?,?,?,?)', u.id, ch, to, event, body, status, nowIST()).lastInsertRowid);
    if (to && live) {
      I.twilioSend(ch, to, body)
        .then((sid) => run("UPDATE notifications SET status='sent', provider_sid=? WHERE id=?", sid, id))
        .catch((e) => run("UPDATE notifications SET status='failed', error=? WHERE id=?", String(e.message).slice(0, 300), id));
    }
  }
}
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');
// Service area: Whitefield & Varthur, Bengaluru
const AREA = { latMin: 12.89, latMax: 13.03, lngMin: 77.69, lngMax: 77.82 };
const AREA_MSG = 'We currently deliver only in Whitefield and Varthur, Bengaluru.';
const inArea = (lat, lng) => lat >= AREA.latMin && lat <= AREA.latMax && lng >= AREA.lngMin && lng <= AREA.lngMax;
function checkAddress(a) {
  if (a && !/whitefield|varthur/i.test(String(a))) throw new HttpError(422, `${AREA_MSG} Please enter an address in one of these areas.`);
}
const orderLink = (id) => `${I.appUrl()}/#/order/${id}`;

// ---------- subscriptions & payments (Razorpay or demo) ----------
function activeSub(memberId) {
  return one("SELECT * FROM subscriptions WHERE member_id=? AND status='active' AND end_date>=? ORDER BY id DESC LIMIT 1", memberId, today());
}
function planPrice(model) {
  if (model === 'dietician') return Number(D.getSetting('price_dietician_month'));
  if (model === 'hybrid') return Number(D.getSetting('price_hybrid_month'));
  throw new HttpError(400, 'Unknown plan.');
}
function checkout(p, member) {
  return {
    payment_id: p.id, provider: p.provider, key: p.provider === 'razorpay' ? I.razorpayKey() : null, order_id: p.provider_order_id,
    amount: p.amount * 100, amount_rupees: p.amount, currency: 'INR', name: 'Office BOX', description: p.description,
    prefill: { name: member.name, email: member.email, contact: I.toE164(member.phone) || '' },
  };
}
async function createPayment(member, purpose, refId, description, amount) {
  const live = I.razorpayLive();
  const id = Number(run('INSERT INTO payments(member_id,purpose,ref_id,description,amount,provider,created_at) VALUES(?,?,?,?,?,?,?)',
    member.id, purpose, refId, description, amount, live ? 'razorpay' : 'demo', nowIST()).lastInsertRowid);
  let providerOrder = `demo_order_${id}`;
  if (live) {
    try { providerOrder = await I.razorpayCreateOrder(amount, `ob_pay_${id}`, { purpose, ref_id: String(refId), member: member.member_code }); }
    catch (e) { run("UPDATE payments SET status='failed' WHERE id=?", id); throw new HttpError(502, e.message); }
  }
  run('UPDATE payments SET provider_order_id=? WHERE id=?', providerOrder, id);
  return checkout(one('SELECT * FROM payments WHERE id=?', id), member);
}
function markPaid(p, providerPaymentId, method) {
  if (p.status === 'paid') return;
  run("UPDATE payments SET status='paid', provider_payment_id=?, method=?, paid_at=? WHERE id=?", providerPaymentId, method || null, nowIST(), p.id);
  const member = one('SELECT * FROM users WHERE id=?', p.member_id);
  audit(member, 'PAYMENT_PAID', 'payment', p.id, `${p.purpose} ${rupees(p.amount)} via ${p.provider}`);
  if (p.purpose === 'order') {
    const o = one('SELECT o.*, i.name item_name FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE o.id=?', p.ref_id);
    run("UPDATE orders SET status='placed', payment_id=?, status_at=? WHERE id=? AND status='awaiting_payment'", p.id, nowIST(), p.ref_id);
    notify(member.id, 'order_paid', `Office BOX: Payment of ${rupees(p.amount)} received. ${o.item_name} booked for ${o.date} in your box ${o.box_code} (${o.code}). Track: ${orderLink(o.id)}`);
  } else if (p.purpose === 'subscription') {
    const s = one('SELECT * FROM subscriptions WHERE id=?', p.ref_id);
    run("UPDATE subscriptions SET status='superseded' WHERE member_id=? AND status='active'", member.id);
    run("UPDATE subscriptions SET status='active', start_date=?, end_date=? WHERE id=?", today(), addDays(today(), 30), s.id);
    run('UPDATE users SET plan_model=? WHERE id=?', s.model, member.id);
    let created = 0;
    try { created = generatePlan(one('SELECT * FROM users WHERE id=?', member.id), 30, member).length; } catch { /* no approved items yet */ }
    notify(member.id, 'subscription_paid', `Office BOX: ${rupees(p.amount)} received – your ${s.model === 'hybrid' ? 'Hybrid' : 'Dietician Monthly'} plan is active till ${addDays(today(), 30)}. ${created} lunches scheduled. ${I.appUrl()}`);
  }
}
async function refundPayment(p, reason) {
  if (!p || p.status !== 'paid') return null;
  const refundId = p.provider === 'razorpay' ? await I.razorpayRefund(p.provider_payment_id, p.amount) : `demo_rfnd_${p.id}`;
  run("UPDATE payments SET status='refunded', refund_id=? WHERE id=?", refundId, p.id);
  notify(p.member_id, 'refund', `Office BOX: Refund of ${rupees(p.amount)} initiated (${reason}). It reaches your account in 5–7 working days. Ref ${refundId}.`);
  return refundId;
}

function auth(...roles) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.t;
    const s = token && one('SELECT user_id FROM sessions WHERE token=?', token);
    if (!s) return res.status(401).json({ error: 'Please log in again.' });
    req.user = one('SELECT * FROM users WHERE id=?', s.user_id);
    if (roles.length && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Not allowed for your role.' });
    next();
  };
}

/** Members see themselves; dieticians only their assigned members; admins all. Denials are audited. */
function assertMemberAccess(user, memberId, what) {
  memberId = Number(memberId);
  const m = one("SELECT * FROM users WHERE id=? AND role='member'", memberId);
  if (!m) throw new HttpError(404, 'Member not found.');
  const ok = (user.role === 'member' && user.id === memberId) || (user.role === 'dietician' && m.dietician_id === user.id) || user.role === 'admin';
  if (!ok) {
    audit(user, 'ACCESS_DENIED', 'member', memberId, what);
    throw new HttpError(403, 'Access denied – this member is not assigned to you. The attempt has been logged.');
  }
  return m;
}

// ---------- menu rules ----------
function rulesFor(memberId) {
  const r = {};
  all('SELECT item_id, allowed FROM member_item_rules WHERE member_id=?', memberId).forEach((x) => { r[x.item_id] = x.allowed; });
  return r;
}
function allowedFor(member, item, rules) {
  const allergies = (member.allergies || '').toLowerCase().split(/[,;]/).map((s) => s.trim()).filter((s) => s && s !== 'none');
  const text = `${item.name} ${item.description} ${item.tags}`.toLowerCase();
  const allergen = allergies.find((a) => text.includes(a));
  if (allergen) return { allowed: false, reason: `Contains ${allergen} – listed in your allergies.` };
  if (rules[item.id] === 0) return { allowed: false, reason: 'Blocked by your dietician for your plan.' };
  if (rules[item.id] === 1) return { allowed: true, reason: 'Approved by your dietician.' };
  if (member.diet === 'veg' && !item.veg) return { allowed: false, reason: 'Non-vegetarian – your profile is vegetarian.' };
  if (item.category === member.category) return { allowed: true, reason: `Matches your ${member.category} plan.` };
  return { allowed: false, reason: `Not in your ${member.category} plan – ask your dietician to approve it.` };
}

function nextOrderCode() {
  const r = one("SELECT MAX(CAST(SUBSTR(code,5) AS INTEGER)) n FROM orders");
  return `ORD-${Math.max(1100, (r.n || 0) + 1)}`;
}
function nextBox(member) {
  const last = one('SELECT box_code FROM orders WHERE member_id=? ORDER BY id DESC LIMIT 1', member.id);
  return `${member.member_code}-${last && last.box_code.endsWith('-A') ? 'B' : 'A'}`;
}
function createOrder(member, itemId, date, source) {
  const item = one('SELECT * FROM menu_items WHERE id=? AND active=1', itemId);
  if (!item) throw new HttpError(404, 'Menu item not found.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date < today()) throw new HttpError(400, 'Choose today or a future date.');
  if (date > addDays(today(), 30)) throw new HttpError(400, 'You can order up to 30 days ahead.');
  const a = allowedFor(member, item, rulesFor(member.id));
  if (!a.allowed) throw new HttpError(422, `Selection blocked: ${a.reason}`);
  if (one("SELECT id FROM orders WHERE member_id=? AND date=? AND status<>'cancelled'", member.id, date)) throw new HttpError(409, 'You already have a lunch booked for this date. Cancel it first to swap.');
  const sub = activeSub(member.id);
  if (!sub && member.plan_model !== 'choose') throw new HttpError(402, 'Your monthly plan is not active. Subscribe on the Plan page, or switch to "Choose your meals" and pay per meal.');
  const status = sub ? 'placed' : 'awaiting_payment';
  const code = nextOrderCode();
  const r = run('INSERT INTO orders(code,member_id,item_id,date,box_code,source,status,status_at) VALUES(?,?,?,?,?,?,?,?)', code, member.id, item.id, date, nextBox(member), source, status, nowIST());
  return Number(r.lastInsertRowid);
}
function generatePlan(member, days, by) {
  if (!activeSub(member.id)) throw new HttpError(402, 'An active Dietician or Hybrid subscription is needed before a plan can be generated.');
  const rules = rulesFor(member.id);
  const items = all('SELECT * FROM menu_items WHERE active=1 ORDER BY id').filter((i) => allowedFor(member, i, rules).allowed);
  if (!items.length) throw new HttpError(422, 'No approved items for this member yet – dietician must approve menu items first.');
  const created = [];
  let k = Number(one('SELECT COUNT(*) n FROM orders WHERE member_id=?', member.id).n);
  for (let i = 0; i < days; i++) {
    const d = addDays(today(), i + 1);
    if (one("SELECT id FROM orders WHERE member_id=? AND date=? AND status<>'cancelled'", member.id, d)) continue;
    created.push(createOrder(member, items[k++ % items.length].id, d, 'dietician-plan'));
  }
  audit(by, 'PLAN_GENERATED', 'member', member.id, `${created.length} meals`);
  return created;
}

function orderView(o, viewer) {
  if (!o) return null;
  o.item = one('SELECT * FROM menu_items WHERE id=?', o.item_id);
  o.batch = o.batch_id ? one('SELECT b.*, u.name qa_name FROM batches b LEFT JOIN users u ON u.id=b.qa_by WHERE b.id=?', o.batch_id) : null;
  o.scans = all('SELECT stage,scanned,result,at FROM scans WHERE order_id=? ORDER BY id', o.id);
  o.payment = o.payment_id ? one('SELECT id,amount,status,provider,method,paid_at,refund_id FROM payments WHERE id=?', o.payment_id) : null;
  if (o.status === 'awaiting_payment') o.pending_payment = one("SELECT id FROM payments WHERE purpose='order' AND ref_id=? AND status='created' ORDER BY id DESC LIMIT 1", o.id);
  if (o.driver_id) {
    o.driver = one('SELECT id,name,phone FROM users WHERE id=?', o.driver_id);
    if (o.status === 'dispatched') o.driver.location = one('SELECT lat,lng,at FROM driver_locations WHERE driver_id=?', o.driver_id) || null;
  }
  // Delivery OTP is shown only to the member who receives the box.
  if (!(viewer && viewer.role === 'member' && viewer.id === o.member_id && o.status === 'dispatched')) delete o.otp;
  return o;
}

// ---------- auth ----------
app.post('/api/auth/register', json, wrap((req, res) => {
  const b = req.body || {};
  if (!b.name || !b.email || !b.password) throw new HttpError(400, 'Name, email and password are required.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw new HttpError(400, 'Enter a valid email.');
  if (String(b.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  if (!b.consent) throw new HttpError(400, 'Consent to process health data is required to create an account.');
  checkAddress(b.address);
  if (one('SELECT id FROM users WHERE email=?', b.email.toLowerCase())) throw new HttpError(409, 'An account with this email already exists.');
  const conditions = (Array.isArray(b.conditions) ? b.conditions : []).filter((c) => D.CONDITIONS.includes(c));
  let code; do { code = `OB-${crypto.randomInt(1000, 9999)}`; } while (one('SELECT id FROM users WHERE member_code=?', code));
  const diet = one("SELECT u.id FROM users u LEFT JOIN users m ON m.dietician_id=u.id WHERE u.role='dietician' GROUP BY u.id ORDER BY COUNT(m.id) LIMIT 1");
  const id = D.addUser({ role: 'member', name: b.name.trim(), email: b.email, phone: b.phone, password: b.password, member_code: code,
    diet: b.diet === 'nonveg' ? 'nonveg' : 'veg', conditions, allergies: String(b.allergies || '').slice(0, 200),
    category: D.categoryFor(conditions, b.diet), plan_model: 'choose', dietician_id: diet && diet.id, address: b.address });
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id) VALUES(?,?)', token, id);
  audit({ id }, 'REGISTER', 'user', id, 'consent captured');
  notify(id, 'welcome', `Welcome to Office BOX, ${b.name.trim().split(' ')[0]}! Your member ID is ${code} – your two lunch boxes will be tagged ${code}-A and ${code}-B. Upload your lab report to get your plan: ${I.appUrl()}`);
  res.json({ token, user: publicUser(one('SELECT * FROM users WHERE id=?', id)) });
}));

app.post('/api/auth/login', json, wrap((req, res) => {
  const { email, password } = req.body || {};
  const u = email && one('SELECT * FROM users WHERE email=?', String(email).toLowerCase());
  if (!u || !D.verifyPassword(String(password || ''), u.salt, u.hash)) throw new HttpError(401, 'Wrong email or password.');
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id) VALUES(?,?)', token, u.id);
  audit(u, 'LOGIN', 'user', u.id);
  res.json({ token, user: publicUser(u) });
}));
app.post('/api/auth/logout', auth(), (req, res) => {
  run('DELETE FROM sessions WHERE token=?', (req.headers.authorization || '').slice(7));
  res.json({ ok: true });
});
app.get('/api/me', auth(), (req, res) => res.json(publicUser(req.user)));
app.put('/api/me', auth(), json, wrap((req, res) => {
  const b = req.body || {};
  const flag = (v) => (v === undefined ? null : v ? 1 : 0);
  checkAddress(b.address);
  run('UPDATE users SET phone=COALESCE(?,phone), address=COALESCE(?,address), allergies=COALESCE(?,allergies), notify_sms=COALESCE(?,notify_sms), notify_whatsapp=COALESCE(?,notify_whatsapp) WHERE id=?',
    b.phone ?? null, b.address ?? null, b.allergies ?? null, flag(b.notify_sms), flag(b.notify_whatsapp), req.user.id);
  audit(req.user, 'PROFILE_UPDATE', 'user', req.user.id, b);
  res.json(publicUser(one('SELECT * FROM users WHERE id=?', req.user.id)));
}));
const pricing = () => {
  const r = one('SELECT MIN(price) mn, MAX(price) mx FROM menu_items WHERE active=1');
  return { dietician: Number(D.getSetting('price_dietician_month')), hybrid: Number(D.getSetting('price_hybrid_month')),
    meals_per_month: Number(D.getSetting('meals_per_month')), gst_pct: Number(D.getSetting('gst_pct')), meal_min: r.mn, meal_max: r.mx };
};
app.get('/api/meta', (req, res) => res.json({ categories: D.CATEGORIES, conditions: D.CONDITIONS, today: today(), kitchen: D.KITCHEN, pricing: pricing(), integrations: I.status() }));
// Project change history for the story page (/story); lives at the repository root.
app.get('/changelog.md', (req, res) => {
  const file = path.join(__dirname, '..', 'CHANGELOG.md');
  if (!fs.existsSync(file)) return res.status(404).type('text').send('CHANGELOG.md not found');
  res.type('text/markdown; charset=utf-8').set('Cache-Control', 'no-cache').sendFile(file);
});

// ---------- menu & orders ----------
app.get('/api/menu', auth(), (req, res) => {
  const items = all('SELECT * FROM menu_items WHERE active=1 ORDER BY category, name');
  const memberId = req.user.role === 'member' ? req.user.id : Number(req.query.member) || null;
  if (memberId) {
    const m = assertMemberAccess(req.user, memberId, 'menu');
    const rules = rulesFor(m.id);
    items.forEach((i) => Object.assign(i, allowedFor(m, i, rules), { rule: rules[i.id] ?? null }));
  } else items.forEach((i) => { i.allowed = true; });
  res.json(items);
});

app.get('/api/orders', auth('member'), (req, res) => {
  res.json(all("SELECT * FROM orders WHERE member_id=? AND status<>'cancelled' ORDER BY date DESC", req.user.id).map((o) => orderView(o, req.user)));
});
app.get('/api/orders/:id', auth(), wrap((req, res) => {
  const o = one('SELECT * FROM orders WHERE id=?', req.params.id);
  if (!o) throw new HttpError(404, 'Order not found.');
  if (req.user.role === 'driver') { if (o.driver_id !== req.user.id) throw new HttpError(403, 'Not your delivery.'); }
  else if (!['kitchen', 'admin'].includes(req.user.role)) assertMemberAccess(req.user, o.member_id, `order ${o.code}`);
  res.json(orderView(o, req.user));
}));
app.post('/api/orders', auth('member'), json, wrap(async (req, res) => {
  const id = createOrder(req.user, Number(req.body.item_id), req.body.date, activeSub(req.user.id) ? 'swap' : 'member');
  audit(req.user, 'ORDER_CREATE', 'order', id);
  const o = orderView(one('SELECT * FROM orders WHERE id=?', id), req.user);
  if (o.status === 'awaiting_payment') {
    try { o.checkout = await createPayment(req.user, 'order', id, `${o.item.name} · ${o.date} · ${o.code}`, o.item.price); }
    catch (e) { run("UPDATE orders SET status='cancelled' WHERE id=?", id); throw e; }
  } else notify(req.user.id, 'order_booked', `Office BOX: ${o.item.name} booked for ${o.date} (included in your plan). Box ${o.box_code}.`);
  res.json(o);
}));
app.post('/api/orders/:id/pay', auth('member'), wrap(async (req, res) => {
  const o = orderView(one('SELECT * FROM orders WHERE id=? AND member_id=?', req.params.id, req.user.id), req.user);
  if (!o) throw new HttpError(404, 'Order not found.');
  if (o.status !== 'awaiting_payment') throw new HttpError(409, 'This meal is already paid.');
  res.json(await createPayment(req.user, 'order', o.id, `${o.item.name} · ${o.date} · ${o.code}`, o.item.price));
}));
app.delete('/api/orders/:id', auth('member'), wrap(async (req, res) => {
  const o = one('SELECT * FROM orders WHERE id=? AND member_id=?', req.params.id, req.user.id);
  if (!o) throw new HttpError(404, 'Order not found.');
  if (!['placed', 'awaiting_payment'].includes(o.status)) throw new HttpError(409, 'This meal is already being cooked and cannot be cancelled.');
  run("UPDATE orders SET status='cancelled', status_at=? WHERE id=?", nowIST(), o.id);
  run("UPDATE payments SET status='cancelled' WHERE purpose='order' AND ref_id=? AND status='created'", o.id);
  audit(req.user, 'ORDER_CANCEL', 'order', o.id);
  let refund = null;
  if (o.payment_id) refund = await refundPayment(one('SELECT * FROM payments WHERE id=?', o.payment_id), `cancelled ${o.code}`);
  res.json({ ok: true, refund });
}));

// ---------- billing ----------
app.get('/api/billing', auth('member'), (req, res) => {
  res.json({ subscription: activeSub(req.user.id) || null, pricing: pricing(),
    payments: all('SELECT * FROM payments WHERE member_id=? AND status<>\'created\' AND status<>\'cancelled\' ORDER BY id DESC', req.user.id) });
});
app.post('/api/subscriptions', auth('member'), json, wrap(async (req, res) => {
  const model = req.body.model;
  const amount = planPrice(model);
  const s = Number(run("INSERT INTO subscriptions(member_id,model,amount,status,created_at) VALUES(?,?,?,'pending',?)", req.user.id, model, amount, nowIST()).lastInsertRowid);
  const co = await createPayment(req.user, 'subscription', s, `${model === 'hybrid' ? 'Hybrid' : 'Dietician Monthly'} plan · 1 month (${D.getSetting('meals_per_month')} lunches + consults)`, amount);
  run('UPDATE subscriptions SET payment_id=? WHERE id=?', co.payment_id, s);
  res.json(co);
}));
function ownPayment(req) {
  const p = one('SELECT * FROM payments WHERE id=? AND member_id=?', req.params.id, req.user.id);
  if (!p) throw new HttpError(404, 'Payment not found.');
  return p;
}
app.post('/api/payments/:id/verify', auth('member'), json, wrap((req, res) => {
  const p = ownPayment(req);
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  if (p.provider !== 'razorpay' || razorpay_order_id !== p.provider_order_id || !I.razorpayVerifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    audit(req.user, 'PAYMENT_SIGNATURE_INVALID', 'payment', p.id);
    throw new HttpError(400, 'Payment could not be verified. If money was debited it will be auto-refunded by the bank.');
  }
  markPaid(p, razorpay_payment_id, 'razorpay');
  res.json({ ok: true, payment: one('SELECT * FROM payments WHERE id=?', p.id) });
}));
app.post('/api/payments/:id/demo-pay', auth('member'), json, wrap((req, res) => {
  const p = ownPayment(req);
  if (p.provider !== 'demo' || I.razorpayLive()) throw new HttpError(400, 'Demo payments are disabled – Razorpay is live.');
  if (p.status !== 'created') throw new HttpError(409, `Payment is already ${p.status}.`);
  const method = ['upi', 'card', 'netbanking'].includes(req.body.method) ? req.body.method : 'upi';
  markPaid(p, `demo_pay_${p.id}_${Date.now()}`, method);
  res.json({ ok: true, payment: one('SELECT * FROM payments WHERE id=?', p.id) });
}));
app.post('/api/payments/webhook', express.raw({ type: () => true, limit: '1mb' }), wrap((req, res) => {
  if (!I.razorpayVerifyWebhook(req.body, req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'bad signature' });
  const evt = JSON.parse(req.body.toString('utf8'));
  const ent = evt.payload && evt.payload.payment && evt.payload.payment.entity;
  if (ent && ['payment.captured', 'order.paid'].includes(evt.event)) {
    const p = one('SELECT * FROM payments WHERE provider_order_id=?', ent.order_id);
    if (p) markPaid(p, ent.id, ent.method);
  }
  res.json({ ok: true });
}));
app.get('/api/notifications', auth(), (req, res) => {
  res.json(all('SELECT id,channel,to_addr,event,body,status,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', req.user.id));
});
app.put('/api/plan', auth('member'), json, wrap((req, res) => {
  if (!['dietician', 'choose', 'hybrid'].includes(req.body.model)) throw new HttpError(400, 'Unknown plan model.');
  const sub = activeSub(req.user.id);
  if (req.body.model !== 'choose' && (!sub || sub.model !== req.body.model)) throw new HttpError(402, `Subscribe to the ${req.body.model === 'hybrid' ? 'Hybrid' : 'Dietician Monthly'} plan to switch to it.`);
  run('UPDATE users SET plan_model=? WHERE id=?', req.body.model, req.user.id);
  audit(req.user, 'PLAN_MODEL', 'user', req.user.id, req.body.model);
  res.json(publicUser(one('SELECT * FROM users WHERE id=?', req.user.id)));
}));
app.post('/api/plan/generate', auth('member'), json, wrap((req, res) => {
  res.json({ created: generatePlan(req.user, Math.min(Number(req.body.days) || 7, 30), req.user).length });
}));

// ---------- health: reports, metrics, recommendations, chat ----------
const SIGS = [{ mime: 'application/pdf', ext: '.pdf', test: (b) => b.slice(0, 5).toString() === '%PDF-' },
  { mime: 'image/png', ext: '.png', test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }];
const MAX_REPORT = 10 * 1024 * 1024;

app.post('/api/reports', auth('member'), express.raw({ type: () => true, limit: MAX_REPORT }), wrap((req, res) => {
  const buf = req.body;
  const filename = decodeURIComponent(req.get('x-filename') || 'report').replace(/[^\w.\- ]/g, '_').slice(0, 120);
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'The file is empty.');
  const sig = SIGS.find((s) => s.test(buf));
  if (!sig) { audit(req.user, 'UPLOAD_REJECTED', 'report', '', filename); throw new HttpError(415, `"${filename}" is not a real PDF, JPG or PNG file. Nothing was stored.`); }
  if (buf.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) { audit(req.user, 'UPLOAD_MALWARE', 'report', '', filename); throw new HttpError(422, 'Malware signature detected. Nothing was stored.'); }
  const type = String(req.get('x-report-type') || 'Lab report').slice(0, 80);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.get('x-report-date') || '') ? req.get('x-report-date') : today();
  const stored = crypto.randomUUID() + sig.ext;
  fs.writeFileSync(path.join(UPLOADS, stored), buf);
  const v = one('SELECT MAX(version) v FROM lab_reports WHERE member_id=? AND report_type=?', req.user.id, type).v || 0;
  const r = run('INSERT INTO lab_reports(member_id,filename,stored,mime,size,report_type,report_date,version,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    req.user.id, filename, stored, sig.mime, buf.length, type, date, v + 1, nowIST());
  audit(req.user, 'REPORT_UPLOAD', 'report', r.lastInsertRowid, filename);
  if (req.user.dietician_id) notify(req.user.dietician_id, 'report_uploaded', `Office BOX: ${req.user.name} (${req.user.member_code}) uploaded a new ${type} report for review.`);
  res.json(one('SELECT id,filename,mime,size,report_type,report_date,version,created_at FROM lab_reports WHERE id=?', r.lastInsertRowid));
}));
const memberParam = (req) => (req.user.role === 'member' ? req.user.id : Number(req.query.member));
app.get('/api/reports', auth('member', 'dietician', 'admin'), wrap((req, res) => {
  const m = assertMemberAccess(req.user, memberParam(req), 'reports');
  res.json(all('SELECT r.id,r.filename,r.mime,r.size,r.report_type,r.report_date,r.version,r.reviewed_at,r.created_at,u.name reviewer FROM lab_reports r LEFT JOIN users u ON u.id=r.reviewed_by WHERE r.member_id=? ORDER BY r.report_date DESC, r.id DESC', m.id));
}));
app.get('/api/reports/:id/file', auth('member', 'dietician', 'admin'), wrap((req, res) => {
  const r = one('SELECT * FROM lab_reports WHERE id=?', req.params.id);
  if (!r) throw new HttpError(404, 'Report not found.');
  assertMemberAccess(req.user, r.member_id, `report ${r.id}`);
  audit(req.user, 'REPORT_VIEW', 'report', r.id);
  res.type(r.mime).set('Content-Disposition', `inline; filename="${r.filename}"`).sendFile(path.join(UPLOADS, r.stored));
}));
app.post('/api/reports/:id/review', auth('dietician'), wrap((req, res) => {
  const r = one('SELECT * FROM lab_reports WHERE id=?', req.params.id);
  if (!r) throw new HttpError(404, 'Report not found.');
  assertMemberAccess(req.user, r.member_id, `review ${r.id}`);
  run('UPDATE lab_reports SET reviewed_by=?, reviewed_at=? WHERE id=?', req.user.id, nowIST(), r.id);
  audit(req.user, 'REPORT_REVIEW', 'report', r.id);
  notify(r.member_id, 'report_reviewed', `Office BOX: ${req.user.name} has reviewed your ${r.report_type} report. See recommendations: ${I.appUrl()}/#/health`);
  res.json({ ok: true });
}));

app.get('/api/metrics', auth('member', 'dietician', 'admin'), wrap((req, res) => {
  const m = assertMemberAccess(req.user, memberParam(req), 'metrics');
  res.json(all('SELECT * FROM metrics WHERE member_id=? ORDER BY date', m.id));
}));
app.post('/api/metrics', auth('member', 'dietician'), json, wrap((req, res) => {
  const b = req.body || {};
  const m = assertMemberAccess(req.user, req.user.role === 'member' ? req.user.id : b.member_id, 'add metric');
  const value = Number(b.value);
  if (!b.name || !Number.isFinite(value)) throw new HttpError(400, 'Metric name and numeric value are required.');
  run('INSERT INTO metrics(member_id,name,value,unit,date,entered_by) VALUES(?,?,?,?,?,?)', m.id, String(b.name).slice(0, 40), value, String(b.unit || '').slice(0, 12), b.date || today(), req.user.id);
  audit(req.user, 'METRIC_ADD', 'member', m.id, `${b.name}=${value}`);
  res.json({ ok: true });
}));

app.get('/api/recommendations', auth('member', 'dietician', 'admin'), wrap((req, res) => {
  const m = assertMemberAccess(req.user, memberParam(req), 'recommendations');
  res.json(all('SELECT r.*, u.name dietician FROM recommendations r JOIN users u ON u.id=r.dietician_id WHERE member_id=? ORDER BY r.id DESC', m.id));
}));
app.post('/api/recommendations', auth('dietician'), json, wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.body.member_id, 'add recommendation');
  if (!String(req.body.body || '').trim()) throw new HttpError(400, 'Recommendation text is required.');
  run('INSERT INTO recommendations(member_id,dietician_id,body,created_at) VALUES(?,?,?,?)', m.id, req.user.id, String(req.body.body).slice(0, 2000), nowIST());
  audit(req.user, 'RECOMMENDATION_ADD', 'member', m.id);
  notify(m.id, 'recommendation', `Office BOX: New diet recommendation from ${req.user.name}: "${String(req.body.body).slice(0, 120)}"`);
  res.json({ ok: true });
}));

app.get('/api/messages', auth('member', 'dietician'), wrap((req, res) => {
  const m = assertMemberAccess(req.user, memberParam(req), 'messages');
  res.json(all('SELECT x.*, u.name sender, u.role sender_role FROM messages x JOIN users u ON u.id=x.sender_id WHERE member_id=? ORDER BY x.id', m.id));
}));
app.post('/api/messages', auth('member', 'dietician'), json, wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.user.role === 'member' ? req.user.id : req.body.member_id, 'send message');
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) throw new HttpError(400, 'Message is empty.');
  run('INSERT INTO messages(member_id,sender_id,body,created_at) VALUES(?,?,?,?)', m.id, req.user.id, body, nowIST());
  if (req.user.role === 'dietician') notify(m.id, 'chat', `Office BOX: New message from ${req.user.name} – reply in the app: ${I.appUrl()}/#/chat`);
  res.json({ ok: true });
}));

// ---------- dietician ----------
app.get('/api/dietician/members', auth('dietician'), (req, res) => {
  const ms = all("SELECT * FROM users WHERE role='member' AND dietician_id=? ORDER BY name", req.user.id).map(publicUser);
  ms.forEach((m) => {
    m.latest = all('SELECT name,value,unit,date FROM metrics WHERE id IN (SELECT MAX(id) FROM metrics WHERE member_id=? GROUP BY name)', m.id);
    m.unreviewed = one('SELECT COUNT(*) n FROM lab_reports WHERE member_id=? AND reviewed_at IS NULL', m.id).n;
    m.next = one("SELECT o.date, i.name FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE member_id=? AND date>=? AND status<>'cancelled' ORDER BY date LIMIT 1", m.id, today());
  });
  res.json(ms);
});
app.get('/api/dietician/members/:id', auth('dietician', 'admin'), wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.params.id, 'open member record');
  audit(req.user, 'MEMBER_VIEW', 'member', m.id);
  const u = publicUser(m);
  u.orders = all("SELECT o.*, i.name item_name FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE member_id=? AND status<>'cancelled' ORDER BY date DESC LIMIT 20", m.id);
  res.json(u);
}));
app.get('/api/members/lookup', auth('dietician', 'admin'), wrap((req, res) => {
  const m = one("SELECT id FROM users WHERE role='member' AND member_code=?", String(req.query.code || '').toUpperCase());
  if (!m) throw new HttpError(404, 'No member with that code.');
  assertMemberAccess(req.user, m.id, 'lookup by code');
  res.json({ id: m.id });
}));
app.put('/api/dietician/members/:id', auth('dietician'), json, wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.params.id, 'update plan');
  const cat = req.body.category;
  if (cat && !D.CATEGORIES.some((c) => c.key === cat)) throw new HttpError(400, 'Unknown category.');
  const before = { category: m.category };
  run('UPDATE users SET category=COALESCE(?,category) WHERE id=?', cat || null, m.id);
  audit(req.user, 'PLAN_EDIT', 'member', m.id, { before, after: { category: cat } });
  res.json({ ok: true });
}));
app.put('/api/dietician/members/:id/rules', auth('dietician'), json, wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.params.id, 'menu rule');
  const itemId = Number(req.body.item_id);
  const before = rulesFor(m.id)[itemId] ?? null;
  if (req.body.allowed === null) run('DELETE FROM member_item_rules WHERE member_id=? AND item_id=?', m.id, itemId);
  else run('INSERT OR REPLACE INTO member_item_rules VALUES(?,?,?,?)', m.id, itemId, req.body.allowed ? 1 : 0, req.user.id);
  audit(req.user, 'MENU_RULE', 'member', m.id, { item_id: itemId, before, after: req.body.allowed });
  res.json({ ok: true });
}));
app.post('/api/dietician/members/:id/generate', auth('dietician'), json, wrap((req, res) => {
  const m = assertMemberAccess(req.user, req.params.id, 'generate plan');
  res.json({ created: generatePlan(m, Math.min(Number(req.body.days) || 7, 30), req.user).length });
}));

// ---------- kitchen ----------
app.get('/api/kitchen/day', auth('kitchen', 'admin'), (req, res) => {
  const date = req.query.date || today();
  const orders = all(`SELECT o.id,o.code,o.box_code,o.status,o.batch_id,o.item_id,o.status_at,o.driver_id,u.name member,u.member_code,u.address,u.allergies,i.name item_name,d.name driver
    FROM orders o JOIN users u ON u.id=o.member_id JOIN menu_items i ON i.id=o.item_id LEFT JOIN users d ON d.id=o.driver_id
    WHERE o.date=? AND o.status NOT IN ('cancelled','awaiting_payment') ORDER BY i.name, o.code`, date);
  const batches = all('SELECT b.*, i.name item_name, u.name qa_name FROM batches b JOIN menu_items i ON i.id=b.item_id LEFT JOIN users u ON u.id=b.qa_by WHERE b.date=? ORDER BY b.code', date);
  res.json({ date, orders, batches });
});
app.post('/api/kitchen/batches', auth('kitchen'), json, wrap((req, res) => {
  const date = req.body.date || today();
  const itemId = Number(req.body.item_id);
  const pending = all("SELECT id FROM orders WHERE date=? AND item_id=? AND status='placed' AND batch_id IS NULL", date, itemId);
  if (!pending.length) throw new HttpError(400, 'No pending orders for this dish on this date.');
  const n = one('SELECT COUNT(*) n FROM batches WHERE date=?', date).n;
  let code; let k = n + 1;
  do { code = `B-${date.slice(5, 7)}${date.slice(8, 10)}-${String(k++).padStart(2, '0')}`; } while (one('SELECT id FROM batches WHERE code=?', code));
  const r = run('INSERT INTO batches(code,item_id,date,chef,lot,started_at) VALUES(?,?,?,?,?,?)', code, itemId, date, String(req.body.chef || 'Kitchen team').slice(0, 60), String(req.body.lot || '').slice(0, 30), nowIST());
  run("UPDATE orders SET batch_id=?, status='cooking', status_at=? WHERE date=? AND item_id=? AND status='placed' AND batch_id IS NULL", r.lastInsertRowid, nowIST(), date, itemId);
  audit(req.user, 'BATCH_START', 'batch', r.lastInsertRowid, code);
  for (const o of all('SELECT o.id, o.member_id, o.box_code, i.name FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE batch_id=?', r.lastInsertRowid)) {
    notify(o.member_id, 'cooking', `Office BOX: Your ${o.name} is being cooked now (batch ${code}) and will be packed in box ${o.box_code}. Watch the kitchen video: ${orderLink(o.id)}`);
  }
  res.json(one('SELECT * FROM batches WHERE id=?', r.lastInsertRowid));
}));
app.post('/api/kitchen/batches/:id/qa', auth('kitchen'), json, wrap((req, res) => {
  const b = one('SELECT * FROM batches WHERE id=?', req.params.id);
  if (!b) throw new HttpError(404, 'Batch not found.');
  if (b.status !== 'cooking') throw new HttpError(409, 'QA has already been signed off for this batch.');
  const temp = Number(req.body.core_temp); const weight = Number(req.body.weight_g);
  if (!(temp >= 75)) { audit(req.user, 'QA_FAIL', 'batch', b.id, `core temp ${temp}`); throw new HttpError(422, 'QA failed: core temperature must be at least 75 °C. Re-heat and re-check.'); }
  if (!(weight > 0)) throw new HttpError(400, 'Enter the portion weight in grams.');
  run("UPDATE batches SET status='qa_passed', core_temp=?, weight_g=?, qa_by=?, qa_at=? WHERE id=?", temp, weight, req.user.id, nowIST(), b.id);
  run("UPDATE orders SET status='qa_passed', status_at=? WHERE batch_id=? AND status='cooking'", nowIST(), b.id);
  audit(req.user, 'QA_SIGNOFF', 'batch', b.id, { temp, weight });
  res.json({ ok: true });
}));
app.post('/api/kitchen/batches/:id/video', auth('kitchen'), express.raw({ type: () => true, limit: '300mb' }), wrap((req, res) => {
  const b = one('SELECT * FROM batches WHERE id=?', req.params.id);
  if (!b) throw new HttpError(404, 'Batch not found.');
  const buf = req.body;
  const isMp4 = buf.length > 12 && buf.slice(4, 8).toString() === 'ftyp';
  const isWebm = buf.length > 4 && buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (!isMp4 && !isWebm) throw new HttpError(415, 'Upload an MP4 or WebM video.');
  const name = `${b.code}-${Date.now()}${isMp4 ? '.mp4' : '.webm'}`;
  fs.writeFileSync(path.join(VIDEOS, name), buf);
  run('UPDATE batches SET video=? WHERE id=?', name, b.id);
  audit(req.user, 'VIDEO_LINK', 'batch', b.id, name);
  res.json({ ok: true, video: name });
}));

const NEXT = { pack: ['qa_passed', 'packed'], dispatch: ['packed', 'dispatched'], deliver: ['dispatched', 'delivered'] };
app.post('/api/kitchen/scan', auth('kitchen', 'driver'), json, wrap((req, res) => {
  const { order_id, stage } = req.body || {};
  let location = (req.body || {}).location;
  if (location) { const [la, ln] = String(location).split(',').map(Number); if (!inArea(la, ln)) location = `${D.KITCHEN.lat},${D.KITCHEN.lng}`; }
  const scanned = String(req.body.scanned || '').trim().toUpperCase();
  const o = one('SELECT o.*, u.member_code, u.name member_name, i.name item_name FROM orders o JOIN users u ON u.id=o.member_id JOIN menu_items i ON i.id=o.item_id WHERE o.id=?', order_id);
  if (!o) throw new HttpError(404, 'Order not found.');
  if (!NEXT[stage]) throw new HttpError(400, 'Unknown scan stage.');
  if ((stage === 'deliver') !== (req.user.role === 'driver')) throw new HttpError(403, stage === 'deliver' ? 'Doorstep delivery is confirmed by the delivery partner app.' : 'Packing and dispatch scans are done in the kitchen.');
  if (stage === 'deliver' && o.driver_id !== req.user.id) throw new HttpError(403, 'This delivery is assigned to another partner.');
  let driver = null;
  if (stage === 'dispatch') {
    driver = one("SELECT id,name,phone FROM users WHERE id=? AND role='driver'", Number(req.body.driver_id));
    if (!driver) throw new HttpError(400, 'Choose the delivery partner for this box before dispatch.');
  }
  if (!/^OB-\d{4}-[AB]$/.test(scanned)) throw new HttpError(400, `"${scanned}" is not an Office BOX label (format OB-1234-A).`);
  const match = scanned.startsWith(o.member_code + '-');
  run('INSERT INTO scans(order_id,scanned,stage,result,by_user,at,location) VALUES(?,?,?,?,?,?,?)', o.id, scanned, stage, match ? 'match' : 'mismatch', req.user.id, nowIST(), location || null);
  if (!match) {
    const owner = one('SELECT code FROM orders o JOIN users u ON u.id=o.member_id WHERE u.member_code=? AND o.date=? ORDER BY o.id LIMIT 1', scanned.slice(0, 7), o.date);
    audit(req.user, 'SCAN_MISMATCH', 'order', o.id, { stage, scanned, expected: o.member_code });
    return res.json({ result: 'mismatch', expected: `${o.member_code}-A / ${o.member_code}-B`, scanned, belongs_to: owner ? owner.code : 'another member' });
  }
  const [from, to] = NEXT[stage];
  if (o.status !== from) throw new HttpError(409, `ID matches, but order is "${o.status}" – it must be "${from}" before ${stage}.`);
  if (stage === 'deliver' && String(req.body.otp || '').trim() !== o.otp) {
    audit(req.user, 'OTP_MISMATCH', 'order', o.id);
    throw new HttpError(422, 'Box ID matches, but the delivery OTP is wrong. Ask the member for the 4-digit OTP sent by SMS/WhatsApp.');
  }
  run('UPDATE orders SET status=?, status_at=?, box_code=?, delivered_location=COALESCE(?,delivered_location) WHERE id=?', to, nowIST(), scanned, stage === 'deliver' ? location || 'scanned at door' : null, o.id);
  if (stage === 'pack' && o.batch_id && !one("SELECT id FROM orders WHERE batch_id=? AND status IN ('cooking','qa_passed')", o.batch_id)) run("UPDATE batches SET status='packed' WHERE id=?", o.batch_id);
  if (stage === 'dispatch') {
    const otp = String(crypto.randomInt(1000, 10000));
    run('UPDATE orders SET driver_id=?, otp=? WHERE id=?', driver.id, otp, o.id);
    notify(o.member_id, 'dispatched', `Office BOX: Your ${o.item_name} (box ${scanned}) is out for delivery with ${driver.name} (${driver.phone}). Share delivery OTP ${otp} only at handover. Track live: ${orderLink(o.id)}`);
    notify(driver.id, 'assigned', `Office BOX: New delivery ${o.code} – box ${scanned} for ${o.member_name}. Open the partner app: ${I.appUrl()}/#/deliveries`);
  }
  if (stage === 'deliver') notify(o.member_id, 'delivered', `Office BOX: Delivered ✓ Your box ${scanned} (${o.item_name}) was scanned at your door at ${nowIST().slice(11, 16)}. Enjoy your meal!`);
  audit(req.user, 'SCAN_MATCH', 'order', o.id, { stage, scanned, driver: driver && driver.id });
  res.json({ result: 'match', status: to, scanned, order: o.code, driver: driver && driver.name });
}));
app.get('/api/drivers', auth('kitchen', 'admin'), (req, res) => {
  res.json(all(`SELECT u.id,u.name,u.phone,(SELECT COUNT(*) FROM orders o WHERE o.driver_id=u.id AND o.date=? AND o.status='dispatched') active
    FROM users u WHERE role='driver' ORDER BY name`, today()));
});

// ---------- delivery partner app ----------
app.get('/api/driver/deliveries', auth('driver'), (req, res) => {
  const date = req.query.date || today();
  const rows = all(`SELECT o.id,o.code,o.box_code,o.status,o.status_at,o.delivered_location,u.name member,u.phone,u.address,u.member_code,i.name item_name,i.image
    FROM orders o JOIN users u ON u.id=o.member_id JOIN menu_items i ON i.id=o.item_id     WHERE o.driver_id=? AND (o.status='dispatched' OR (o.date=? AND o.status='delivered'))
    ORDER BY o.status='delivered', o.code`, req.user.id, date);
  rows.forEach((r) => { r.issues = all("SELECT scanned reason, at FROM scans WHERE order_id=? AND stage='attempt' ORDER BY id", r.id); });
  res.json({ date, deliveries: rows, location: one('SELECT lat,lng,at FROM driver_locations WHERE driver_id=?', req.user.id) || null });
});
app.post('/api/driver/location', auth('driver'), json, wrap((req, res) => {
  let lat = Number(req.body.lat), lng = Number(req.body.lng);
  // Anything outside Whitefield/Varthur (or invalid) falls back to the Bengaluru kitchen base.
  if (!inArea(lat, lng)) { lat = D.KITCHEN.lat; lng = D.KITCHEN.lng; }
  run('INSERT OR REPLACE INTO driver_locations VALUES(?,?,?,?)', req.user.id, lat, lng, nowIST());
  res.json({ ok: true, lat, lng });
}));
app.post('/api/driver/issue', auth('driver'), json, wrap((req, res) => {
  const o = one("SELECT * FROM orders WHERE id=? AND driver_id=? AND status='dispatched'", req.body.order_id, req.user.id);
  if (!o) throw new HttpError(404, 'Active delivery not found.');
  const reason = String(req.body.reason || '').trim().slice(0, 200);
  if (!reason) throw new HttpError(400, 'Describe the issue.');
  run("INSERT INTO scans(order_id,scanned,stage,result,by_user,at) VALUES(?,?,'attempt','issue',?,?)", o.id, reason, req.user.id, nowIST());
  audit(req.user, 'DELIVERY_ISSUE', 'order', o.id, reason);
  notify(o.member_id, 'delivery_issue', `Office BOX: Your delivery partner ${req.user.name} reported: "${reason}". Call them on ${req.user.phone} or reply in the app.`);
  res.json({ ok: true });
}));
app.get('/api/kitchen/labels', auth('kitchen'), wrap(async (req, res) => {
  const date = req.query.date || today();
  const rows = all(`SELECT o.code,o.box_code,o.status,u.name member,u.member_code,u.allergies,i.name item_name,i.category FROM orders o
    JOIN users u ON u.id=o.member_id JOIN menu_items i ON i.id=o.item_id WHERE o.date=? AND o.status NOT IN ('cancelled','awaiting_payment') ORDER BY o.code`, date);
  for (const r of rows) r.qr = await QRCode.toString(r.box_code, { type: 'svg', margin: 1, color: { dark: '#1d2b2e', light: '#ffffff' } });
  res.json(rows);
}));

// ---------- media (auth-gated) ----------
app.get('/api/media/batch/:id/:kind(video|poster)', auth(), wrap((req, res) => {
  const b = one('SELECT * FROM batches WHERE id=?', req.params.id);
  if (!b || !b.video) throw new HttpError(404, 'No video recorded for this batch yet.');
  if (!['kitchen', 'admin'].includes(req.user.role)) {
    const mine = req.user.role === 'member'
      ? one('SELECT id FROM orders WHERE batch_id=? AND member_id=?', b.id, req.user.id)
      : one('SELECT o.id FROM orders o JOIN users u ON u.id=o.member_id WHERE o.batch_id=? AND u.dietician_id=?', b.id, req.user.id);
    if (!mine) { audit(req.user, 'ACCESS_DENIED', 'batch_video', b.id); throw new HttpError(403, 'This batch video is not linked to your meals.'); }
  }
  if (req.params.kind === 'poster') {
    const p = path.join(VIDEOS, b.video.replace(/\.(mp4|webm)$/, '.jpg'));
    return fs.existsSync(p) ? res.sendFile(p) : res.redirect('/img/portion-khichdi.jpg');
  }
  res.set('Cache-Control', 'private, max-age=3600').sendFile(path.join(VIDEOS, b.video));
}));

// ---------- admin ----------
app.get('/api/admin/audit', auth('admin'), (req, res) => {
  res.json(all('SELECT a.*, u.name user_name, u.role FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300'));
});
app.get('/api/admin/stats', auth('admin'), (req, res) => {
  res.json({
    members: one("SELECT COUNT(*) n FROM users WHERE role='member'").n,
    today: all("SELECT status, COUNT(*) n FROM orders WHERE date=? AND status NOT IN ('cancelled','awaiting_payment') GROUP BY status", today()),
    mismatches: one("SELECT COUNT(*) n FROM scans WHERE result='mismatch'").n,
    denied: one("SELECT COUNT(*) n FROM audit WHERE action='ACCESS_DENIED'").n,
    revenue_month: one("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE status='paid' AND substr(paid_at,1,7)=?", today().slice(0, 7)).n,
    active_subs: one("SELECT COUNT(*) n FROM subscriptions WHERE status='active' AND end_date>=?", today()).n,
    integrations: I.status(),
  });
});
app.get('/api/admin/settings', auth('admin'), (req, res) => {
  res.json({ pricing: pricing(), items: all('SELECT id,name,category,price,active FROM menu_items ORDER BY category,name'), integrations: I.status() });
});
app.put('/api/admin/settings', auth('admin'), json, wrap((req, res) => {
  const b = req.body || {};
  const num = (v, lo, hi, label) => { const n = Math.round(Number(v)); if (!(n >= lo && n <= hi)) throw new HttpError(400, `${label} must be between ${lo} and ${hi}.`); return n; };
  const before = pricing();
  if (b.dietician !== undefined) run("UPDATE settings SET value=? WHERE key='price_dietician_month'", String(num(b.dietician, 1000, 100000, 'Dietician plan price')));
  if (b.hybrid !== undefined) run("UPDATE settings SET value=? WHERE key='price_hybrid_month'", String(num(b.hybrid, 1000, 100000, 'Hybrid plan price')));
  if (b.meals_per_month !== undefined) run("UPDATE settings SET value=? WHERE key='meals_per_month'", String(num(b.meals_per_month, 1, 31, 'Meals per month')));
  for (const it of Array.isArray(b.items) ? b.items : []) run('UPDATE menu_items SET price=? WHERE id=?', num(it.price, 50, 5000, 'Meal price'), Number(it.id));
  audit(req.user, 'PRICING_UPDATE', 'settings', '', { before, after: pricing() });
  res.json({ ok: true, pricing: pricing() });
}));
app.get('/api/admin/payments', auth('admin'), (req, res) => {
  res.json(all("SELECT p.*, u.name member, u.member_code FROM payments p JOIN users u ON u.id=p.member_id WHERE p.status<>'created' ORDER BY p.id DESC LIMIT 200"));
});
app.get('/api/admin/notifications', auth('admin'), (req, res) => {
  res.json(all('SELECT n.*, u.name user_name, u.role FROM notifications n LEFT JOIN users u ON u.id=n.user_id ORDER BY n.id DESC LIMIT 200'));
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is larger than the allowed limit (10 MB for reports).' });
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong.' });
});

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) app.listen(PORT, '0.0.0.0', () => console.log(`Office BOX running on http://localhost:${PORT}`));
module.exports = app;
