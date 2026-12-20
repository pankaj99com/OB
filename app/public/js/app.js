/* Office BOX – single-page app (web + installable mobile PWA) */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { token: localStorage.getItem('ob_token'), user: null, meta: null, timers: [], cleanups: [], installEvt: null };

async function api(p, o = {}) {
  const opt = { method: o.method || (o.body !== undefined || o.raw ? 'POST' : 'GET'), headers: { ...(o.headers || {}) } };
  if (S.token) opt.headers.Authorization = 'Bearer ' + S.token;
  if (o.raw) opt.body = o.raw;
  else if (o.body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(o.body); }
  const r = await fetch('/api' + p, opt);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token) { logoutLocal(); throw new Error(j.error || 'Session expired'); }
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
function toast(msg, kind = '') {
  const d = document.createElement('div'); d.className = kind; d.textContent = msg;
  $('#toast').append(d); setTimeout(() => d.remove(), kind === 'err' ? 5200 : 3200);
}
function modal(html, cls = '') {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="box ${cls}"><button class="x" aria-label="Close">✕</button>${html}</div>`;
  const close = () => { m.dispatchEvent(new Event('close')); m.remove(); };
  m.addEventListener('click', (e) => { if (e.target === m || e.target.classList.contains('x')) close(); });
  m.close = close; document.body.append(m); return m;
}
const every = (fn, ms) => S.timers.push(setInterval(fn, ms));
const media = (b, kind) => `/api/media/batch/${b.id}/${kind}?t=${encodeURIComponent(S.token)}`;
const fmtD = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtT = (ts) => (ts ? ts.slice(11, 16) : '');
const initials = (n) => n.replace(/^Dt\.\s*/, '').replace(/\(.*?\)/g, '').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const STEPS = [['placed', 'Booked', '📝'], ['cooking', 'Cooking', '👩‍🍳'], ['qa_passed', 'QA check', '✅'], ['packed', 'Packed', '🏷️'], ['dispatched', 'Out for delivery', '🛵'], ['delivered', 'Delivered', '🍱']];
const stIdx = (s) => STEPS.findIndex((x) => x[0] === s);
const stChip = (s) => {
  if (s === 'awaiting_payment') return '<span class="chip chip-r">💳 Payment pending</span>';
  const i = stIdx(s); const c = s === 'delivered' ? 'chip-g' : s === 'cancelled' ? 'chip-x' : i >= 4 ? 'chip-o' : 'chip-t'; return `<span class="chip ${c}">${i >= 0 ? STEPS[i][1] : esc(s)}</span>`;
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const PLAN_NAMES = { dietician: 'Dietician Monthly Plan', hybrid: 'Hybrid Plan', choose: 'Choose Your Meals' };

/** Opens Razorpay Checkout (live) or the built-in demo checkout, resolves true when paid. */
async function payFlow(co) {
  if (co.provider === 'razorpay') {
    if (!window.Razorpay) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok; s.onerror = () => bad(new Error('Could not load Razorpay')); document.head.append(s); });
    return new Promise((resolve) => {
      const rz = new window.Razorpay({
        key: co.key, amount: co.amount, currency: co.currency, order_id: co.order_id, name: co.name, description: co.description,
        image: location.origin + '/img/icon-192.png', prefill: co.prefill, theme: { color: '#008080' },
        handler: async (r) => {
          try { await api(`/payments/${co.payment_id}/verify`, { body: r }); toast('Payment successful 🎉', 'ok'); resolve(true); }
          catch (e) { toast(e.message, 'err'); resolve(false); }
        },
        modal: { ondismiss: () => resolve(false) },
      });
      rz.on('payment.failed', (r) => toast(r.error.description || 'Payment failed', 'err'));
      rz.open();
    });
  }
  return new Promise((resolve) => {
    let method = 'upi', paid = false;
    const m = modal(`<div class="pad"><div class="row"><img src="/img/logo.svg" style="width:44px"><div class="grow"><b>Office BOX</b><br><span class="small muted">${esc(co.description)}</span></div></div>
      <div class="center mt2"><div class="muted small">Amount payable (incl. GST)</div><div style="font-size:38px;font-weight:800;color:var(--teal-d)">${inr(co.amount_rupees)}</div></div>
      <div class="chips mt" id="pm" style="justify-content:center">${[['upi', '📱 UPI'], ['card', '💳 Card'], ['netbanking', '🏦 Netbanking']].map(([k, l]) => `<span class="chip ${k === 'upi' ? 'on' : ''}" data-m="${k}">${l}</span>`).join('')}</div>
      <div id="pmf" class="mt"></div>
      <button class="btn btn-o btn-block mt2" id="payb">Pay ${inr(co.amount_rupees)}</button>
      <p class="small muted center mt">🔒 Demo checkout – no money is charged. Add your Razorpay keys to accept real UPI, cards and netbanking.</p></div>`);
    const fields = { upi: '<input class="in" value="rahul@okhdfc" aria-label="UPI ID">', card: '<input class="in" value="4111 1111 1111 1111" aria-label="Card number"><div class="row mt"><input class="in" value="12/29"><input class="in" value="123"></div>', netbanking: '<select class="in"><option>HDFC Bank</option><option>ICICI Bank</option><option>State Bank of India</option><option>Axis Bank</option></select>' };
    const draw = () => { $('#pmf', m).innerHTML = fields[method]; $$('#pm .chip', m).forEach((c) => c.classList.toggle('on', c.dataset.m === method)); };
    $$('#pm .chip', m).forEach((c) => (c.onclick = () => { method = c.dataset.m; draw(); }));
    draw();
    m.addEventListener('close', () => resolve(paid));
    $('#payb', m).onclick = async () => {
      $('#payb', m).disabled = true; $('#payb', m).textContent = 'Processing…';
      try { await api(`/payments/${co.payment_id}/demo-pay`, { body: { method } }); paid = true; toast('Payment successful 🎉', 'ok'); m.close(); }
      catch (e) { toast(e.message, 'err'); $('#payb', m).disabled = false; $('#payb', m).textContent = 'Pay ' + inr(co.amount_rupees); }
    };
  });
}
function receipt(p) {
  const gst = S.meta.pricing.gst_pct, base = p.amount / (1 + gst / 100);
  modal(`<div class="pad" id="rc"><div class="row between"><div class="brand"><img src="/img/logo.svg" alt=""><div><b>OFFICE BOX</b><small>TAX RECEIPT</small></div></div><span class="chip ${p.status === 'paid' ? 'chip-g' : 'chip-x'}">${esc(p.status)}</span></div>
    <table class="tbl mt2"><tr><td>Receipt no.</td><td><b>OB-R-${String(p.id).padStart(6, '0')}</b></td></tr><tr><td>Date</td><td>${esc(p.paid_at || p.created_at)}</td></tr>
    <tr><td>Description</td><td>${esc(p.description)}</td></tr><tr><td>Taxable value</td><td>${inr(base.toFixed(2))}</td></tr>
    <tr><td>CGST ${gst / 2}%</td><td>${inr(((p.amount - base) / 2).toFixed(2))}</td></tr><tr><td>SGST ${gst / 2}%</td><td>${inr(((p.amount - base) / 2).toFixed(2))}</td></tr>
    <tr><td><b>Total paid</b></td><td><b>${inr(p.amount)}</b></td></tr><tr><td>Payment</td><td>${esc(p.method || '')} · ${esc(p.provider)} · ${esc(p.provider_payment_id || '')}</td></tr>
    ${p.refund_id ? `<tr><td>Refund</td><td>${esc(p.refund_id)}</td></tr>` : ''}</table>
    <button class="btn btn-w btn-sm mt noprint" onclick="print()">🖨 Print</button></div>`);
}

function timeline(status) {
  const i = stIdx(status);
  return `<div class="tl"><span class="bar" style="width:calc(${(Math.max(i, 0) / (STEPS.length - 1)) * 100}% - ${i === STEPS.length - 1 ? 32 : 16}px)"></span>${STEPS.map(([k, l], j) =>
    `<div class="s ${j < i || status === 'delivered' ? 'ok' : j === i ? 'now' : ''}"><i>${j < i || status === 'delivered' ? '✓' : j === i ? STEPS[j][2] : ''}</i>${l}</div>`).join('')}</div>`;
}
function lineChart(pts, { color = '#008080', target } = {}) {
  if (pts.length < 2) return '<div class="empty small">Need at least two readings to draw a trend.</div>';
  const W = 600, H = 170, P = 26, vs = pts.map((p) => p.value);
  let mn = Math.min(...vs, target ?? Infinity), mx = Math.max(...vs, target ?? -Infinity); const pad = (mx - mn) * 0.15 || 1; mn -= pad; mx += pad;
  const x = (i) => P + (i * (W - 2 * P)) / (pts.length - 1), y = (v) => H - P - ((v - mn) / (mx - mn)) * (H - 2 * P);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H + 18}" style="width:100%;height:auto">
    <defs><linearGradient id="g${color.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${target != null ? `<line x1="${P}" x2="${W - P}" y1="${y(target)}" y2="${y(target)}" stroke="#F28C28" stroke-dasharray="6 5"/><text x="${W - P}" y="${y(target) - 6}" font-size="11" fill="#F28C28" text-anchor="end">target ${target}</text>` : ''}
    <path d="${line} L${x(pts.length - 1)} ${H - P} L${P} ${H - P}Z" fill="url(#g${color.slice(1)})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="5" fill="#fff" stroke="${color}" stroke-width="3"><title>${p.value} · ${p.date}</title></circle>
      <text x="${x(i)}" y="${y(p.value) - 11}" font-size="11" text-anchor="middle" fill="#1d2b2e" font-weight="600">${p.value}</text>
      <text x="${x(i)}" y="${H + 10}" font-size="11" text-anchor="middle" fill="#5d6f72">${new Date(p.date).toLocaleDateString('en-IN', { month: 'short' })}</text>`).join('')}
  </svg>`;
}
const TARGETS = { HbA1c: 6.5, 'Fasting Sugar': 100, LDL: 100 };

// ---------------- auth ----------------
function logoutLocal() { localStorage.removeItem('ob_token'); S.token = null; S.user = null; location.hash = '#/'; render(); }
async function setSession(r) { S.token = r.token; localStorage.setItem('ob_token', r.token); S.user = r.user; location.hash = '#/' + NAV[r.user.role][0][0]; render(); }

function authView(app) {
  let mode = 'login';
  const draw = () => {
    app.innerHTML = `<div class="auth">
      <div class="hero">
        <div class="brand"><img src="/img/logo.svg" alt=""><div><b style="color:#fff">OFFICE BOX</b><small>EAT RIGHT · LIVE LIGHT</small></div></div>
        <div><div class="small" style="letter-spacing:3px;color:#ffd2a3;font-weight:600">DIETICIAN PLANNED · DOCTOR GUIDED · DELIVERED FRESH</div>
          <h1>Eat Right For <em>Your Report.</em><br>Live Light Every Day.</h1>
          <p class="big" style="opacity:.9;max-width:480px">Meals planned around your lab results, cooked on camera, packed in your own ID-tagged lunch box and scanned at your door.</p></div>
        <div class="flow"><span>📄 Upload report</span><span>👩‍⚕️ Talk to dietician</span><span>🏷️ Get ID box</span><span>🍱 Fresh meal at door</span></div>
        <div class="flow" style="margin-top:10px"><span>🩺 Monthly plan ${inr(S.meta.pricing.dietician)}</span><span>🍽️ Per meal ${inr(S.meta.pricing.meal_min)}–${inr(S.meta.pricing.meal_max).slice(1)}</span><a href="/story" style="background:#fff;color:var(--teal-d);padding:6px 12px;border-radius:99px">📖 Our story</a></div>
      </div>
      <div class="pane"><form id="af" autocomplete="on">
        <div class="tabs"><button type="button" data-m="login" class="${mode === 'login' ? 'on' : ''}">Log in</button><button type="button" data-m="register" class="${mode === 'register' ? 'on' : ''}">Join Office BOX</button></div>
        ${mode === 'login' ? `
          <h2>Welcome back 👋</h2><p class="muted small">Log in to your meals, reports and dietician.</p>
          <label class="f">Email</label><input class="in" name="email" type="email" required autocomplete="username">
          <label class="f">Password</label><input class="in" name="password" type="password" required autocomplete="current-password">
          <button class="btn btn-o btn-block mt2">Log in</button>
          <p class="small muted mt2">Demo accounts (password <b>demo123</b>):</p>
          <div class="demo">
            <button type="button" data-demo="rahul@demo.in"><b>🧑 Rahul</b>Member · Blood sugar</button>
            <button type="button" data-demo="sneha@demo.in"><b>👩 Sneha</b>Member · PCOS</button>
            <button type="button" data-demo="priya@officebox.in"><b>👩‍⚕️ Dt. Priya</b>Dietician</button>
            <button type="button" data-demo="kitchen@officebox.in"><b>👨‍🍳 Kitchen</b>Batches & scans</button>
            <button type="button" data-demo="kavya@officebox.in"><b>👩‍⚕️ Dt. Kavya</b>Dietician</button>
            <button type="button" data-demo="admin@officebox.in"><b>📊 Admin</b>Pricing, payments, audit</button>
            <button type="button" data-demo="driver@officebox.in"><b>🛵 Suresh</b>Delivery partner</button>
            <button type="button" data-demo="arjun@demo.in"><b>🧑 Arjun</b>Member · pay per meal</button>
          </div>` : `
          <h2>Create your account</h2><p class="muted small">We'll match you with a dietician and two free ID-tagged lunch boxes.</p>
          <label class="f">Full name</label><input class="in" name="name" required>
          <div class="row"><div class="grow"><label class="f">Email</label><input class="in" name="email" type="email" required></div>
          <div class="grow"><label class="f">Phone</label><input class="in" name="phone" type="tel"></div></div>
          <label class="f">Password</label><input class="in" name="password" type="password" minlength="6" required autocomplete="new-password">
          <label class="f">Food preference</label>
          <div class="chips" id="diet"><span class="chip on" data-v="veg">🟢 Vegetarian</span><span class="chip" data-v="nonveg">🟤 Non-vegetarian</span></div>
          <label class="f">Health conditions (select all that apply)</label>
          <div class="chips wrap" id="conds" style="flex-wrap:wrap">${S.meta.conditions.map((c) => `<span class="chip" data-v="${esc(c)}">${esc(c)}</span>`).join('')}</div>
          <label class="f">Allergies / intolerances</label><input class="in" name="allergies" placeholder="e.g. peanut, gluten – or none">
          <label class="f">Delivery address (Whitefield or Varthur, Bengaluru)</label><input class="in" name="address" placeholder="e.g. ITPL Main Road, Whitefield">
          <label class="check"><input type="checkbox" name="consent" required><span>I consent to Office BOX processing my health data (lab reports, metrics) to plan my meals. Only my assigned dietician can see it. <b>Dietary support only – not a replacement for my doctor or medicine.</b></span></label>
          <button class="btn btn-o btn-block mt2">Create account</button>`}
        ${S.installEvt ? '<button type="button" class="btn btn-g btn-block mt" id="inst">📲 Install the app</button>' : ''}
      </form></div></div>`;
    $$('[data-m]', app).forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    $$('#diet .chip, #conds .chip', app).forEach((c) => (c.onclick = () => {
      if (c.parentElement.id === 'diet') $$('#diet .chip', app).forEach((x) => x.classList.remove('on'));
      c.classList.toggle('on', c.parentElement.id === 'diet' ? true : undefined);
    }));
    $$('[data-demo]', app).forEach((b) => (b.onclick = async () => {
      try { await setSession(await api('/auth/login', { body: { email: b.dataset.demo, password: 'demo123' } })); } catch (e) { toast(e.message, 'err'); }
    }));
    if ($('#inst', app)) $('#inst', app).onclick = () => S.installEvt.prompt();
    $('#af', app).onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try {
        if (mode === 'login') await setSession(await api('/auth/login', { body: f }));
        else await setSession(await api('/auth/register', { body: { ...f, consent: !!f.consent, diet: $('#diet .on', app).dataset.v, conditions: $$('#conds .on', app).map((c) => c.dataset.v) } }));
      } catch (err) { toast(err.message, 'err'); }
    };
  };
  draw();
}

// ---------------- shell & router ----------------
const NAV = {
  member: [['home', '🏠', 'Home'], ['menu', '🍱', 'Menu'], ['orders', '🚚', 'My Meals'], ['health', '📈', 'Health'], ['chat', '💬', 'Dietician'], ['plan', '💳', 'Plan & Payments'], ['alerts', '🔔', 'SMS & WhatsApp'], ['profile', '👤', 'Profile']],
  dietician: [['members', '👥', 'My Members'], ['alerts', '🔔', 'Notifications'], ['profile', '👤', 'Profile']],
  kitchen: [['kitchen', '👩‍🍳', "Today's Batches"], ['scan', '📷', 'Scan Station'], ['labels', '🏷️', 'Print Labels'], ['profile', '👤', 'Profile']],
  driver: [['deliveries', '🛵', 'My Deliveries'], ['alerts', '🔔', 'Notifications'], ['profile', '👤', 'Profile']],
  admin: [['admin', '📊', 'Overview'], ['pricing', '💰', 'Pricing'], ['payments', '💳', 'Payments'], ['messages', '📨', 'SMS & WhatsApp'], ['audit', '🧾', 'Audit Trail'], ['profile', '👤', 'Profile']],
};
const TABS = {
  member: [['home', '🏠', 'Home'], ['orders', '🚚', 'Meals'], ['menu', '＋', 'Order', 1], ['health', '📈', 'Health'], ['plan', '💳', 'Plan']],
  dietician: [['members', '👥', 'Members'], ['alerts', '🔔', 'Alerts'], ['profile', '👤', 'Profile']],
  kitchen: [['kitchen', '👩‍🍳', 'Batches'], ['scan', '📷', 'Scan', 1], ['labels', '🏷️', 'Labels']],
  driver: [['deliveries', '🛵', 'Deliveries', 1], ['alerts', '🔔', 'Alerts'], ['profile', '👤', 'Profile']],
  admin: [['admin', '📊', 'Overview'], ['pricing', '💰', 'Pricing'], ['payments', '💳', 'Payments'], ['messages', '📨', 'Messages']],
};

async function render() {
  S.timers.forEach(clearInterval); S.timers = [];
  S.cleanups.forEach((f) => f()); S.cleanups = [];
  const app = $('#app');
  if (!S.meta) S.meta = await fetch('/api/meta').then((r) => r.json());
  if (!S.token) return authView(app);
  if (!S.user) { try { S.user = await api('/me'); } catch { return; } }
  const role = S.user.role;
  const [route, ...args] = location.hash.replace(/^#\/?/, '').split('/');
  const page = route || NAV[role][0][0];
  const fn = PAGES[role][page];
  if (!fn) { location.hash = '#/' + NAV[role][0][0]; return; }
  const active = { order: 'orders', member: 'members' }[page] || page;
  const roleLbl = { member: `Member · ${S.user.member_code}`, dietician: 'Dietician', kitchen: 'Kitchen & dispatch', driver: 'Delivery partner', admin: 'Administrator' }[role];
  S.meta = await fetch('/api/meta').then((r) => r.json());
  app.innerHTML = `<div class="shell">
    <aside class="side"><div class="brand"><img src="/img/logo.svg" alt=""><div><b>OFFICE BOX</b><small>${role === 'member' ? 'HEALTH PORTAL' : role.toUpperCase() + ' CONSOLE'}</small></div></div>
      <nav>${NAV[role].map(([k, i, l]) => `<a href="#/${k}" class="${k === active ? 'on' : ''}"><span>${i}</span>${l}</a>`).join('')}</nav>
      <div class="who"><b>${esc(S.user.name)}</b>${esc(roleLbl)}<br><a href="#" id="lo" style="color:#ffd2a3">Log out</a></div></aside>
    <main class="main"><div class="mhead"><div class="brand"><img src="/img/logo.svg" alt=""><div><b>OFFICE BOX</b><small>EAT RIGHT · LIVE LIGHT</small></div></div><a href="#/profile" class="av ${role === 'member' ? '' : 't'}">${initials(S.user.name)}</a></div>
      <div id="page"><div class="spin"></div></div></main>
    <nav class="tabbar">${TABS[role].map(([k, i, l, fab]) => `<a href="#/${k}" class="${k === active ? 'on' : ''} ${fab ? 'fab' : ''}"><b>${i}</b>${l}</a>`).join('')}</nav></div>`;
  $('#lo').onclick = async (e) => { e.preventDefault(); try { await api('/auth/logout', { body: {} }); } catch {} logoutLocal(); };
  try { await fn($('#page'), ...args); } catch (e) { $('#page').innerHTML = `<div class="card empty"><div class="e">⚠️</div>${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
const pageTop = (title, sub = '', right = '') => `<div class="topbar"><div><h2>${title}</h2>${sub ? `<p class="muted small">${sub}</p>` : ''}</div><div class="row">${right}<a href="#/profile" class="av hide-m ${S.user.role === 'member' ? '' : 't'}">${initials(S.user.name)}</a></div></div>`;
const disclaimer = '<div class="disc">⚕️ <b>Dietary support only, not medical treatment.</b> Do not stop or change medicine based on a food plan. Kidney, pregnancy, children and complex conditions need doctor clearance first.</div>';

// ---------------- member ----------------
function videoBlock(b, boxCode) {
  if (!b || !b.video) return `<div class="empty"><div class="e">🎥</div>The batch video appears here once your meal goes into the kitchen.</div>`;
  return `<div class="vid"><video controls playsinline preload="metadata" poster="${media(b, 'poster')}" src="${media(b, 'video')}"></video></div>
    <p class="small muted mt">🎥 Batch <b>${esc(b.code)}</b>${boxCode ? ' · your box <b>' + esc(boxCode) + '</b>' : ''} · 👨‍🍳 ${esc(b.chef)} · lot ${esc(b.lot || '—')} · core temp ${b.core_temp ?? '—'} °C · portion ${b.weight_g ?? '—'} g · QA ${esc(b.qa_name || 'pending')}</p>`;
}
function mealCard(o, { link = true } = {}) {
  const it = o.item;
  return `<div class="meal"><img class="im" src="/img/${esc(it.image)}" alt="">
    <div class="grow"><div class="row between wrap"><span class="chip chip-t">${esc(it.category)}</span>${stChip(o.status)}</div>
      <h3 style="font-size:19px;margin:8px 0 2px">${esc(it.name)}</h3><p class="muted small">${esc(it.description)}</p>
      <div class="row wrap mt"><span class="idtag">🏷️ ${esc(o.box_code)}</span><span class="chip chip-x">${esc(o.code)}</span><span class="chip chip-o">${it.kcal} kcal · ${it.protein} g protein</span>${o.payment ? `<span class="chip ${o.payment.status === 'refunded' ? 'chip-x' : 'chip-g'}">${inr(o.payment.amount)} ${esc(o.payment.status)}</span>` : o.status !== 'awaiting_payment' ? '<span class="chip chip-g">Included in plan</span>' : ''}</div>
      ${o.status === 'awaiting_payment' ? `<button class="btn btn-o btn-sm mt" data-pay="${o.id}">💳 Pay ${inr(it.price)} to confirm</button>` : ''}
      ${link ? `<a class="btn btn-t btn-sm mt" href="#/order/${o.id}">Track & watch kitchen video →</a>` : ''}</div></div>${o.status === 'awaiting_payment' ? '' : timeline(o.status)}`;
}
async function payOrder(id) {
  try { const co = await api(`/orders/${id}/pay`, { body: {} }); if (await payFlow(co)) render(); } catch (e) { toast(e.message, 'err'); }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-pay]'); if (b) { e.preventDefault(); payOrder(b.dataset.pay); } });
function latestMetrics(ms) {
  const by = {}; ms.forEach((m) => (by[m.name] = by[m.name] || []).push(m));
  return Object.entries(by).map(([n, a]) => ({ name: n, unit: a.at(-1).unit, v: a.at(-1).value, d: a.length > 1 ? +(a.at(-1).value - a.at(-2).value).toFixed(1) : null, pts: a }));
}

async function pHome(el) {
  const [orders, metrics, recs] = await Promise.all([api('/orders'), api('/metrics'), api('/recommendations')]);
  const t = S.meta.today, u = S.user;
  const up = orders.filter((o) => o.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const cur = up[0];
  const km = latestMetrics(metrics);
  const cat = S.meta.categories.find((c) => c.key === u.category) || {};
  const hr = new Date().getHours();
  el.innerHTML = pageTop(`Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, ${esc(u.name.split(' ')[0])} 👋`, `${fmtD(t)} · ${esc(cat.icon || '')} ${esc(u.category)} · ${{ dietician: 'Dietician monthly plan', choose: 'Choose your meals', hybrid: 'Hybrid plan' }[u.plan_model]}`,
    '<a class="btn btn-o btn-sm hide-m" href="#/health">＋ Upload report</a>') + `
  ${!u.subscription ? `<div class="card mb row wrap between" style="background:linear-gradient(110deg,#004F55,#008080);color:#fff;border:0"><div><h3 style="color:#fff;margin:0">Let your dietician plan the whole month</h3>
    <p class="small" style="opacity:.9">${S.meta.pricing.meals_per_month} lunches + consultations for ${inr(S.meta.pricing.dietician)}/month (≈ ${inr(Math.round(S.meta.pricing.dietician / S.meta.pricing.meals_per_month))}/meal). You're paying per meal today.</p></div><a class="btn btn-o" href="#/plan">See plans</a></div>` : ''}
  <div class="grid">
    <div class="card s8">${cur ? `<h3>${cur.date === t ? "Today's lunch" : 'Next lunch · ' + fmtD(cur.date)} <small>${cur.status === 'dispatched' ? '🛵 Arriving by 12:45 PM' : cur.status === 'delivered' ? 'Delivered ✓' : 'Lunch slot 12:00–13:30'}</small></h3>${mealCard(cur)}`
      : `<div class="empty"><div class="e">🍱</div>No upcoming meals booked.<br><a class="btn btn-o mt" href="#/${u.plan_model === 'choose' ? 'menu' : 'plan'}">${u.plan_model === 'choose' ? 'Choose meals' : 'Generate my plan'}</a></div>`}</div>
    <div class="card s4"><h3>Your ID lunch boxes</h3><p class="small muted">Two complimentary boxes, both tagged with your member ID. Every box is scanned before it leaves the kitchen and again at your door.</p>
      <div class="row mt">${u.boxes.map((b) => `<div class="grow center" style="background:var(--teal-l);border-radius:14px;padding:14px 6px"><div style="font-size:30px">🍱</div><span class="idtag">${esc(b)}</span></div>`).join('')}</div>
      <div class="row mt"><div class="av t">${initials(u.dietician ? u.dietician.name : 'OB')}</div><div class="grow small"><b style="display:block">${esc(u.dietician ? u.dietician.name : 'Dietician pending')}</b><span class="muted">Your dedicated dietician</span></div><a class="btn btn-g btn-sm" href="#/chat">Chat</a></div></div>
    <div class="s12 kgrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px">${km.slice(0, 4).map((m) => `<div class="card kpi"><span class="muted small">${esc(m.name)}</span><br><span class="v">${m.v}</span> <span class="u">${esc(m.unit)}</span>
      ${m.d !== null ? `<span class="d" style="color:${m.d <= 0 ? 'var(--green)' : 'var(--red)'}">${m.d <= 0 ? '▼' : '▲'} ${Math.abs(m.d)}</span>` : ''}<div class="prog"><i style="width:${Math.min(100, 40 + m.pts.length * 10)}%"></i></div></div>`).join('') || `<div class="card kpi" style="grid-column:span 4"><b>No health readings yet.</b> <span class="muted small">Upload a lab report – your dietician will add your markers.</span></div>`}</div>
    <div class="card s7"><h3>${km[0] ? esc(km[0].name) + ' trend' : 'Progress'} <a href="#/health">All markers →</a></h3>${km[0] ? lineChart(km[0].pts.slice(-6), { target: TARGETS[km[0].name] }) : '<div class="empty small">Your trends appear after your first report review.</div>'}</div>
    <div class="card s5"><h3>Latest from your dietician</h3>${recs[0] ? `<p style="font-size:14px;line-height:1.6">“${esc(recs[0].body)}”</p><p class="small muted mt">— ${esc(recs[0].dietician)}, ${esc(recs[0].created_at.slice(0, 10))}</p>` : '<div class="empty small">No recommendations yet.</div>'}
      <h3 class="mt2">Coming up</h3>${up.slice(1, 4).map((o) => `<a class="li" href="#/order/${o.id}"><img class="th" src="/img/${esc(o.item.image)}" alt=""><div class="grow"><b>${esc(o.item.name)}</b><span class="muted">${fmtD(o.date)} · ${esc(o.box_code)}</span></div>${stChip(o.status)}</a>`).join('') || '<p class="small muted">Nothing else booked.</p>'}</div>
  </div>${disclaimer}`;
  if (cur && !['delivered', 'placed'].includes(cur.status)) every(async () => { const o = await api('/orders/' + cur.id); if (o.status !== cur.status) render(); }, 15000);
}

async function pMenu(el) {
  const items = await api('/menu');
  const t = S.meta.today;
  const dates = Array.from({ length: 8 }, (_, i) => { const d = new Date(t + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d; })
    .map((d) => d.toISOString().slice(0, 10));
  let cat = 'mine', date = dates.find((d) => d > t) || dates[0];
  const cats = ['mine', 'all', ...S.meta.categories.map((c) => c.key)];
  const draw = () => {
    const list = items.filter((i) => cat === 'all' || (cat === 'mine' ? i.allowed : i.category === cat));
    const sub = S.user.subscription;
    const priceTag = (i) => (sub ? '<span class="chip chip-g">Included in plan</span>' : `<b style="color:var(--teal-d);font-size:17px">${inr(i.price)}</b>`);
    el.innerHTML = pageTop('Choose your meals', sub ? `Your ${PLAN_NAMES[sub.model]} covers every lunch until ${fmtD(sub.end_date)} – swaps are free.` : `Pay per meal (${inr(S.meta.pricing.meal_min)}–${inr(S.meta.pricing.meal_max)}, incl. GST) or save with a monthly plan.`) + `
      <div class="card mb"><label class="f" style="margin-top:0">Deliver on</label><div class="chips" id="dates">${dates.map((d) => `<span class="chip ${d === date ? 'on' : ''}" data-d="${d}">${d === t ? 'Today' : fmtD(d)}</span>`).join('')}</div>
      <label class="f">Category</label><div class="chips" id="cats">${cats.map((c) => `<span class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${c === 'mine' ? '✅ Approved for me' : c === 'all' ? 'All dishes' : esc((S.meta.categories.find((x) => x.key === c) || {}).icon + ' ' + c)}</span>`).join('')}</div></div>
      <div class="menu-grid">${list.map((i) => `<div class="mi ${i.allowed ? '' : 'locked'}" data-id="${i.id}"><div class="ph"><img src="/img/${esc(i.image)}" alt="" loading="lazy"><span class="chip">${esc(i.category)}</span><span class="veg ${i.veg ? '' : 'nv'}"></span></div>
        <div class="bd"><div class="row between"><h4>${esc(i.name)}</h4></div><p>${esc(i.description)}</p><div class="nut"><div><b>${i.kcal}</b>kcal</div><div><b>${i.protein}g</b>protein</div><div><b>${i.fibre}g</b>fibre</div></div>
        <div class="row between mb">${priceTag(i)}</div>
        ${i.allowed ? `<button class="btn btn-o btn-sm btn-block" data-add="${i.id}">${sub ? '＋ Add for' : '💳 Pay & book'} ${date === t ? 'today' : fmtD(date)}</button>` : `<div class="lockmsg">🔒 ${esc(i.reason)}</div><button class="btn btn-g btn-sm btn-block" data-add="${i.id}">Try anyway</button>`}</div></div>`).join('') || '<div class="card empty">No dishes in this category.</div>'}</div>`;
    $$('#dates .chip', el).forEach((c) => (c.onclick = () => { date = c.dataset.d; draw(); }));
    $$('#cats .chip', el).forEach((c) => (c.onclick = () => { cat = c.dataset.c; draw(); }));
    $$('.mi', el).forEach((c) => (c.onclick = (e) => { if (!e.target.dataset.add) detail(items.find((x) => x.id == c.dataset.id)); }));
    $$('[data-add]', el).forEach((b) => (b.onclick = () => add(+b.dataset.add)));
  };
  const add = async (id) => {
    try {
      const o = await api('/orders', { body: { item_id: id, date } });
      $('.modal')?.close();
      if (o.checkout) {
        if (await payFlow(o.checkout)) toast(`Paid & booked for ${fmtD(date)} · box ${o.box_code}`, 'ok');
        else toast('Not paid yet – the meal is held under My Meals. Pay there to confirm.', '');
      } else toast(`Booked for ${fmtD(date)} · box ${o.box_code}`, 'ok');
    } catch (e) { toast(e.message, 'err'); }
  };
  const detail = (i) => {
    const m = modal(`<img src="/img/${esc(i.image)}" style="width:100%;height:260px;object-fit:cover"><div class="pad">
      <span class="chip ${i.allowed ? 'chip-g' : 'chip-r'}">${i.allowed ? '✅ ' : '🔒 '}${esc(i.reason)}</span>
      <div class="row between mt"><h2>${esc(i.name)}</h2><b style="font-size:22px;color:var(--teal-d)">${S.user.subscription ? '' : inr(i.price)}</b></div><p class="muted">${esc(i.description)}</p>
      <div class="nut mt"><div><b>${i.kcal}</b>kcal</div><div><b>${i.protein} g</b>protein</div><div><b>${i.fibre} g</b>fibre</div></div>
      <p class="small"><b>Tags:</b> ${esc(i.tags.split(',').join(' · '))} · ${i.veg ? '🟢 Veg' : '🟤 Non-veg'}</p>
      <p class="small muted mt">Final portion, salt and oil are set by your dietician from your lab report.</p>
      <button class="btn btn-o btn-block mt2" id="md">${i.allowed ? 'Add for ' + fmtD(date) : 'Request anyway'}</button></div>`);
    $('#md', m).onclick = () => add(i.id);
  };
  draw();
}

async function pOrders(el) {
  const orders = await api('/orders');
  const t = S.meta.today;
  const up = orders.filter((o) => o.date >= t).sort((a, b) => a.date.localeCompare(b.date)), past = orders.filter((o) => o.date < t);
  const row = (o) => `<a class="li" href="#/order/${o.id}"><img class="th" src="/img/${esc(o.item.image)}" alt=""><div class="grow"><b>${esc(o.item.name)}</b><span class="muted">${o.date === t ? 'Today' : fmtD(o.date)} · ${esc(o.code)} · <span class="idtag" style="padding:1px 6px;font-size:11px">${esc(o.box_code)}</span></span></div>${stChip(o.status)}</a>`;
  el.innerHTML = pageTop('My meals', 'Track every box from stove to your desk.', '<a class="btn btn-o btn-sm" href="#/menu">＋ Order</a>') + `<div class="grid">
    <div class="card s7"><h3>Upcoming <small>${up.length} booked</small></h3>${up.map(row).join('') || '<div class="empty">No upcoming meals.</div>'}</div>
    <div class="card s5"><h3>History</h3>${past.slice(0, 12).map(row).join('') || '<div class="empty">No past meals yet.</div>'}</div></div>`;
}

async function pOrder(el, id) {
  const o = await api('/orders/' + id);
  const b = o.batch;
  const ev = [[o.created_at, 'Booked', `${o.source === 'dietician-plan' || o.source === 'dietician' ? 'Planned by your dietician' : 'Chosen by you'} · box ${o.box_code}`, 'ok']];
  if (b) ev.push([b.started_at, 'Cooking on camera', `Batch ${b.code} · ${b.chef} · lot ${b.lot || '—'}`, 'ok']);
  if (b && b.qa_at) ev.push([b.qa_at, 'QA passed', `Core temp ${b.core_temp} °C · portion ${b.weight_g} g · ${b.qa_name}`, 'ok']);
  o.scans.forEach((s) => ev.push(s.stage === 'attempt' ? [s.at, 'Delivery partner update', s.scanned, 'bad'] : [s.at, s.result === 'match' ? `ID scan ✓ ${{ pack: 'at packing', dispatch: 'at dispatch', deliver: 'at your door' }[s.stage]}` : 'Wrong box caught',
    s.result === 'match' ? `Box ${s.scanned} matched your order` : `Box ${s.scanned} did not match – set aside, never packed for you`, s.result === 'match' ? 'ok' : 'bad']));
  if (o.status === 'delivered' && o.delivered_location) ev.push([o.status_at, 'Delivered', `OTP verified · ${o.delivered_location}`, 'ok']);
  const nextLbl = { placed: 'Kitchen starts cooking at 06:00', cooking: 'QA check & weighing', qa_passed: 'Packing into your ID box', packed: 'Dispatch scan & route loading', dispatched: 'ID scan + OTP at your door' }[o.status];
  const loc = o.driver && o.driver.location;
  const driverCard = o.status === 'dispatched' && o.driver ? `<div class="card s12"><div class="grid" style="gap:16px">
      <div class="s5"><h3>🛵 Out for delivery</h3><div class="row"><div class="av t">${initials(o.driver.name)}</div><div class="grow"><b>${esc(o.driver.name)}</b><br><span class="small muted">Office BOX delivery partner</span></div><a class="btn btn-t btn-sm" href="tel:${esc(o.driver.phone)}">📞 Call</a></div>
        ${o.otp ? `<div class="center mt2" style="background:var(--orange-l);border-radius:16px;padding:16px"><div class="small muted">Delivery OTP – share only when you receive box <b>${esc(o.box_code)}</b></div><div style="font-size:40px;font-weight:800;letter-spacing:12px;color:#b85e08">${esc(o.otp)}</div></div>` : ''}
        <p class="small muted mt">${loc ? `Location updated ${esc(fmtT(loc.at))}` : 'Waiting for partner location…'}</p></div>
      <div class="s7">${loc ? `<iframe title="Delivery partner location" style="width:100%;height:240px;border:0;border-radius:14px" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${loc.lng - 0.01},${loc.lat - 0.006},${loc.lng + 0.01},${loc.lat + 0.006}&layer=mapnik&marker=${loc.lat},${loc.lng}"></iframe>` : '<div class="empty">📍 Map appears when the partner goes on duty.</div>'}</div></div></div>` : '';
  el.innerHTML = pageTop(`<a href="#/orders" class="muted">←</a> ${esc(o.item.name)}`, `${fmtD(o.date)} · ${esc(o.code)}`, ['placed', 'awaiting_payment'].includes(o.status) ? '<button class="btn btn-r btn-sm" id="cx">Cancel</button>' : '') + `<div class="grid">
    ${driverCard}
    <div class="card s7"><h3>Kitchen video <small>Recorded for transparency</small></h3>${videoBlock(b, o.box_code)}</div>
    <div class="card s5"><h3>Journey of your box <span class="idtag">${esc(o.box_code)}</span></h3><div class="vs">${ev.map(([at, h, s, c]) => `<div class="${c === 'bad' ? 'bad' : ''}"><i>${c === 'bad' ? '✕' : '✓'}</i><div><b>${esc(h)}</b><small>${esc(fmtT(at))} · ${esc(s)}</small></div></div>`).join('')}
      ${nextLbl ? `<div class="now"><i>…</i><div><b>Next: ${esc(nextLbl)}</b><small>${o.status === 'dispatched' ? 'Arriving by 12:45 PM' : 'Updates live'}</small></div></div>` : ''}</div></div>
    <div class="card s12">${mealCard(o, { link: false })}</div></div>`;
  if ($('#cx', el)) $('#cx', el).onclick = async () => { if (!confirm(o.payment && o.payment.status === 'paid' ? `Cancel this meal? ${inr(o.payment.amount)} will be refunded.` : 'Cancel this meal?')) return; try { const r = await api('/orders/' + o.id, { method: 'DELETE' }); toast(r.refund ? 'Meal cancelled – refund initiated' : 'Meal cancelled', 'ok'); location.hash = '#/orders'; } catch (e) { toast(e.message, 'err'); } };
  if (o.status !== 'delivered') every(async () => { const n = await api('/orders/' + id); if (n.status !== o.status || n.scans.length !== o.scans.length) render(); }, 10000);
}

async function pHealth(el, memberId) {
  const q = memberId ? `?member=${memberId}` : '';
  const [metrics, reports, recs] = await Promise.all([api('/metrics' + q), api('/reports' + q), api('/recommendations' + q)]);
  const km = latestMetrics(metrics);
  let sel = km[0] ? km[0].name : null;
  const isMember = S.user.role === 'member';
  const draw = () => {
    const m = km.find((x) => x.name === sel);
    el.innerHTML = (isMember ? pageTop('Health tracking', 'Lab reports, markers and recommendations in one secure place.') : '') + `<div class="grid">
      <div class="card s7"><h3>Progress <small>Reviewed at each consultation</small></h3>
        <div class="chips mb">${km.map((x) => `<span class="chip ${x.name === sel ? 'on' : ''}" data-m="${esc(x.name)}">${esc(x.name)}: ${x.v}</span>`).join('')}</div>
        ${m ? lineChart(m.pts.slice(-8), { target: TARGETS[m.name] }) : '<div class="empty">No readings yet.</div>'}
        <form id="mf" class="row wrap mt"><input class="in" name="name" placeholder="Marker e.g. HbA1c" style="flex:2;min-width:120px" required list="mk"><datalist id="mk">${['HbA1c', 'Fasting Sugar', 'LDL', 'TSH', 'BP Systolic', 'Weight'].map((x) => `<option>${x}</option>`).join('')}</datalist>
          <input class="in" name="value" type="number" step="any" placeholder="Value" style="flex:1;min-width:80px" required><input class="in" name="unit" placeholder="Unit" style="flex:1;min-width:70px">
          <button class="btn btn-t btn-sm">Add reading</button></form></div>
      <div class="card s5"><h3>Lab reports <small>${reports.length} files</small></h3>
        ${isMember ? `<label class="drop" id="drop"><input type="file" id="file" accept="application/pdf,image/jpeg,image/png" hidden><div style="font-size:30px">📄</div><b style="color:var(--teal-d)">Upload blood sugar, lipid or thyroid report</b><br>PDF, JPG or PNG · max 10 MB · checked before storing
          <div class="row mt" style="justify-content:center"><select class="in" id="rtype" style="max-width:190px" onclick="event.preventDefault();event.stopPropagation()"><option>HbA1c + Lipid Profile</option><option>Thyroid Panel (TSH)</option><option>Blood Sugar (FBS/PPBS)</option><option>Kidney Function</option><option>Other lab report</option></select>
          <input class="in" type="date" id="rdate" value="${S.meta.today}" style="max-width:160px" onclick="event.stopPropagation()"></div></label>` : ''}
        <div class="mt">${reports.map((r) => `<div class="li"><span class="fi ${r.mime === 'application/pdf' ? '' : 'img'}">${r.mime === 'application/pdf' ? 'PDF' : 'IMG'}</span><div class="grow"><b>${esc(r.report_type)}${r.version > 1 ? ` <span class="chip chip-x">v${r.version}</span>` : ''}</b><span class="muted">${esc(r.report_date)} · ${(r.size / 1024).toFixed(0)} KB · ${r.reviewed_at ? `<span style="color:var(--green)">Reviewed by ${esc(r.reviewer)}</span>` : '<span style="color:var(--orange)">Awaiting review</span>'}</span></div>
          <a class="btn btn-g btn-sm" target="_blank" rel="noopener" href="/api/reports/${r.id}/file?t=${encodeURIComponent(S.token)}">Open</a>${!isMember && !r.reviewed_at ? `<button class="btn btn-t btn-sm" data-rv="${r.id}">Mark reviewed</button>` : ''}</div>`).join('') || '<div class="empty small">No reports uploaded yet.</div>'}</div></div>
      <div class="card s12"><h3>Diet recommendations</h3>${!isMember ? '<form id="rf" class="row mb"><input class="in grow" name="body" placeholder="Write a recommendation linked to the latest results…" required><button class="btn btn-o btn-sm">Send</button></form>' : ''}
        ${recs.map((r) => `<div class="li"><div class="av t">${initials(r.dietician)}</div><div class="grow"><b>${esc(r.dietician)}</b><span>${esc(r.body)}</span><br><span class="muted small">${esc(r.created_at.slice(0, 16))}</span></div></div>`).join('') || '<div class="empty small">No recommendations yet.</div>'}</div>
    </div>${isMember ? disclaimer : ''}`;
    $$('[data-m]', el).forEach((c) => (c.onclick = () => { sel = c.dataset.m; draw(); }));
    $('#mf', el).onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await api('/metrics', { body: { ...f, member_id: memberId } }); toast('Reading saved', 'ok'); reload(); } catch (er) { toast(er.message, 'err'); } };
    if ($('#rf', el)) $('#rf', el).onsubmit = async (e) => { e.preventDefault(); try { await api('/recommendations', { body: { member_id: memberId, body: e.target.body.value } }); toast('Recommendation sent', 'ok'); reload(); } catch (er) { toast(er.message, 'err'); } };
    $$('[data-rv]', el).forEach((b) => (b.onclick = async () => { await api(`/reports/${b.dataset.rv}/review`, { body: {} }); toast('Marked reviewed', 'ok'); reload(); }));
    const file = $('#file', el), drop = $('#drop', el);
    if (file) {
      file.onchange = () => file.files[0] && upload(file.files[0]);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && upload(e.dataTransfer.files[0]); };
    }
  };
  const reload = () => (memberId ? pHealth(el, memberId) : render());
  const upload = async (f) => {
    if (f.size > 10 * 1024 * 1024) return toast('File is larger than 10 MB.', 'err');
    try {
      await api('/reports', { raw: f, headers: { 'Content-Type': 'application/octet-stream', 'x-filename': encodeURIComponent(f.name), 'x-report-type': $('#rtype').value, 'x-report-date': $('#rdate').value } });
      toast('Report uploaded – your dietician will review it', 'ok'); reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  draw();
}

async function chatView(el, memberId, title) {
  const q = memberId ? `?member=${memberId}` : '';
  el.innerHTML = (title || '') + `<div class="card"><div class="chat" id="cl"></div><form class="composer" id="cf"><input class="in grow" name="body" placeholder="Type a message…" autocomplete="off" required><button class="btn btn-t">Send ➤</button></form></div>`;
  let n = -1;
  const load = async () => {
    const ms = await api('/messages' + q);
    if (ms.length === n) return; n = ms.length;
    const cl = $('#cl', el); if (!cl) return;
    cl.innerHTML = ms.map((m) => `<div class="msg ${m.sender_id === S.user.id ? 'me' : 'them'}">${esc(m.body)}<small>${m.sender_id === S.user.id ? 'You' : esc(m.sender)} · ${esc(m.created_at.slice(5, 16))}</small></div>`).join('') || '<div class="empty">Say hello 👋</div>';
    cl.scrollTop = cl.scrollHeight;
  };
  $('#cf', el).onsubmit = async (e) => { e.preventDefault(); const v = e.target.body.value; e.target.reset(); try { await api('/messages', { body: { body: v, member_id: memberId } }); load(); } catch (er) { toast(er.message, 'err'); } };
  await load(); every(load, 5000);
}
async function pChat(el) {
  const d = S.user.dietician;
  await chatView(el, null, pageTop(`💬 ${esc(d ? d.name : 'Your dietician')}`, 'Secure messaging with your dedicated dietician · replies within working hours'));
}

async function pPlan(el) {
  const [bill, u] = await Promise.all([api('/billing'), api('/me')]);
  S.user = u;
  const pr = bill.pricing, sub = bill.subscription;
  const P = [['dietician', '🩺 Dietician Monthly Plan', `Your dietician plans the entire month – ${pr.meals_per_month} lunches (all 7 days) around your lab results.`, ['Whole month scheduled automatically', 'Free swaps to approved dishes', 'Monthly consultation + chat', 'Progress reviews'], 'Recommended', pr.dietician, 'month'],
    ['hybrid', '🔀 Hybrid', 'Dietician plan for the month, plus extra flexibility to pick from approved dishes any day.', ['Whole month scheduled', 'Unlimited approved swaps', 'Priority dietician chat', 'Monthly consultation'], '', pr.hybrid, 'month'],
    ['choose', '🍽️ Choose Your Meals', 'No commitment – pick and pay for each meal from the dietician-tagged menu.', ['Pay only for days you order', 'Only approved dishes', 'Book up to 30 days ahead'], '', `${pr.meal_min}–${pr.meal_max}`, 'meal']];
  el.innerHTML = pageTop('Plan & payments', `All prices include ${pr.gst_pct}% GST. 2 ID-tagged lunch boxes are free with every plan.`) + `
    ${sub ? `<div class="card mb row wrap between" style="border:2px solid var(--teal)"><div><span class="chip chip-g">● Active</span><h3 style="margin:6px 0 0">${esc(PLAN_NAMES[sub.model])}</h3><p class="small muted">Paid ${inr(sub.amount)} · valid ${fmtD(sub.start_date)} – ${fmtD(sub.end_date)}</p></div>
      <button class="btn btn-o" id="gen">✨ Fill any empty days this month</button></div>` : ''}
    <div class="plans">${P.map(([k, t, d, f, tag, price, per]) => `<div class="plan ${(sub ? sub.model : u.plan_model) === k ? 'on' : ''}">${tag ? `<span class="tag">${tag}</span>` : ''}<h3>${t}</h3><p class="small muted">${d}</p><ul>${f.map((x) => `<li>${x}</li>`).join('')}</ul>
      <p class="mt"><b style="font-size:26px;color:var(--teal-d)">${typeof price === 'number' ? inr(price) : '₹' + price}</b> <span class="muted small">/ ${per}</span></p>
      ${per === 'month' ? `<p class="small muted">≈ ${inr(Math.round(price / pr.meals_per_month))} per lunch</p>` : '<p class="small muted">Price varies by dish</p>'}
      ${sub && sub.model === k ? '<span class="chip chip-g mt">✓ Your current plan</span>' : !sub && k === 'choose' && u.plan_model === 'choose' ? '<span class="chip chip-g mt">✓ Current</span>'
        : `<button class="btn ${k === 'choose' ? 'btn-w' : 'btn-o'} btn-sm btn-block mt" data-p="${k}">${k === 'choose' ? 'Switch to pay-per-meal' : sub ? `Upgrade · pay ${inr(price)}` : `Subscribe · pay ${inr(price)}`}</button>`}</div>`).join('')}</div>
    <div class="card mt2"><h3>Payment history <small>${I_STATUS()}</small></h3>${bill.payments.length ? `<div style="overflow-x:auto"><table class="tbl"><tr><th>Date</th><th>For</th><th>Amount</th><th>Method</th><th>Status</th><th></th></tr>
      ${bill.payments.map((p) => `<tr><td>${esc((p.paid_at || p.created_at).slice(0, 10))}</td><td>${esc(p.description)}</td><td><b>${inr(p.amount)}</b></td><td>${esc(p.method || '—')}</td><td><span class="chip ${p.status === 'paid' ? 'chip-g' : 'chip-x'}">${esc(p.status)}</span></td><td><button class="btn btn-g btn-sm" data-rc="${p.id}">Receipt</button></td></tr>`).join('')}</table></div>` : '<div class="empty small">No payments yet.</div>'}</div>${disclaimer}`;
  $$('[data-p]', el).forEach((b) => (b.onclick = async () => {
    const k = b.dataset.p;
    try {
      if (k === 'choose') { S.user = await api('/plan', { method: 'PUT', body: { model: 'choose' } }); toast('Switched to pay-per-meal', 'ok'); return render(); }
      if (await payFlow(await api('/subscriptions', { body: { model: k } }))) { toast('Plan active – your month is scheduled 🎉', 'ok'); render(); }
    } catch (e) { toast(e.message, 'err'); }
  }));
  $$('[data-rc]', el).forEach((b) => (b.onclick = () => receipt(bill.payments.find((p) => p.id == b.dataset.rc))));
  if ($('#gen', el)) $('#gen', el).onclick = async () => { try { const r = await api('/plan/generate', { body: { days: 30 } }); toast(r.created ? `${r.created} meals planned 🎉` : 'Your month is already fully booked', 'ok'); } catch (e) { toast(e.message, 'err'); } };
}
const I_STATUS = () => (S.meta.integrations.razorpay === 'live' ? '🔒 Secured by Razorpay' : 'Demo payments – connect Razorpay to go live');

async function pAlerts(el) {
  const [list, u] = await Promise.all([api('/notifications'), api('/me')]);
  const st = S.meta.integrations;
  el.innerHTML = pageTop('SMS & WhatsApp updates', `Sent to ${esc(u.phone || 'no phone on file')} · SMS ${st.twilio_sms} · WhatsApp ${st.twilio_whatsapp}`) + `<div class="grid">
    ${u.role === 'member' || u.role === 'driver' || u.role === 'dietician' ? `<form class="card s4" id="nf"><h3>Notification settings</h3>
      <label class="check"><input type="checkbox" name="notify_sms" ${u.notify_sms ? 'checked' : ''}><span><b>SMS</b><br><span class="muted">Payment receipts, dispatch with OTP, delivery confirmation</span></span></label>
      <label class="check"><input type="checkbox" name="notify_whatsapp" ${u.notify_whatsapp ? 'checked' : ''}><span><b>WhatsApp</b><br><span class="muted">Same updates plus kitchen-video links and dietician replies</span></span></label>
      <button class="btn btn-t btn-sm mt">Save</button></form>` : ''}
    <div class="card s8"><h3>Messages sent to you <small>${list.length}</small></h3>${list.map((n) => `<div class="li"><span style="font-size:22px">${n.channel === 'whatsapp' ? '🟢' : '✉️'}</span><div class="grow"><b>${esc(n.channel === 'whatsapp' ? 'WhatsApp' : 'SMS')} · ${esc(n.event.replace(/_/g, ' '))}</b><span>${esc(n.body)}</span><br><span class="small muted">${esc(n.created_at)} · ${esc(n.to_addr || '')} · ${esc(n.status)}</span></div></div>`).join('') || '<div class="empty">No messages yet.</div>'}</div></div>`;
  const nf = $('#nf', el);
  if (nf) nf.onsubmit = async (e) => { e.preventDefault(); try { S.user = await api('/me', { method: 'PUT', body: { notify_sms: nf.notify_sms.checked, notify_whatsapp: nf.notify_whatsapp.checked } }); toast('Saved', 'ok'); } catch (er) { toast(er.message, 'err'); } };
}
async function pProfile(el) {
  const u = S.user = await api('/me');
  el.innerHTML = pageTop('Profile') + `<div class="grid"><div class="card s6"><div class="row"><div class="av" style="width:64px;height:64px;font-size:22px;flex:0 0 64px">${initials(u.name)}</div><div><h3 style="margin:0">${esc(u.name)}</h3><span class="muted small">${esc(u.email)} · ${esc(u.role)}</span></div></div>
      ${u.role === 'member' ? `<div class="row wrap mt2"><span class="chip chip-t">Member ID ${esc(u.member_code)}</span>${u.boxes.map((b) => `<span class="idtag">🏷️ ${esc(b)}</span>`).join('')}</div>
      <p class="small mt"><b>Conditions:</b> ${esc(u.conditions.join(', ') || '—')}<br><b>Menu category:</b> ${esc(u.category)}<br><b>Diet:</b> ${u.diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian'}<br><b>Dietician:</b> ${esc(u.dietician ? u.dietician.name : '—')}<br><b>Consent captured:</b> ${esc((u.consent_at || '').slice(0, 10))}</p>` : ''}
      <div class="row wrap mt2">${S.installEvt ? '<button class="btn btn-g" id="inst">📲 Install app</button>' : ''}<button class="btn btn-r" id="lo2">Log out</button></div></div>
    ${u.role === 'member' ? `<form class="card s6" id="pf"><h3>Delivery & safety details</h3><label class="f">Phone</label><input class="in" name="phone" value="${esc(u.phone)}">
      <label class="f">Delivery address (Whitefield or Varthur only)</label><textarea class="in" name="address">${esc(u.address)}</textarea>
      <label class="f">Allergies / intolerances</label><input class="in" name="allergies" value="${esc(u.allergies)}"><p class="small muted mt">Allergies are checked against every dish and at every batch.</p><button class="btn btn-o mt">Save</button></form>` : ''}</div>`;
  $('#lo2', el).onclick = async () => { try { await api('/auth/logout', { body: {} }); } catch {} logoutLocal(); };
  if ($('#inst', el)) $('#inst', el).onclick = () => S.installEvt.prompt();
  if ($('#pf', el)) $('#pf', el).onsubmit = async (e) => { e.preventDefault(); try { S.user = await api('/me', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Saved', 'ok'); } catch (er) { toast(er.message, 'err'); } };
}

// ---------------- dietician ----------------
async function pMembers(el) {
  const ms = await api('/dietician/members');
  el.innerHTML = pageTop('My members', `${ms.length} members assigned to you. You can only open records of your own members.`,
    '<form id="lk" class="row"><input class="in" name="code" placeholder="Open by ID e.g. OB-2471" style="width:200px"><button class="btn btn-t btn-sm">Open</button></form>') + `
    <div class="menu-grid">${ms.map((m) => `<a class="card" href="#/member/${m.id}"><div class="row"><div class="av">${initials(m.name)}</div><div class="grow"><b>${esc(m.name)}</b><br><span class="small muted">${esc(m.member_code)} · ${esc(m.category)}</span></div>${m.unreviewed ? `<span class="chip chip-o">${m.unreviewed} new report</span>` : ''}</div>
      <div class="row wrap mt">${m.latest.map((x) => `<span class="chip chip-t">${esc(x.name)} ${x.value}${esc(x.unit)}</span>`).join('') || '<span class="small muted">No readings</span>'}</div>
      <p class="small muted mt">${m.next ? `Next meal: ${esc(m.next.name)} · ${fmtD(m.next.date)}` : 'No upcoming meals'}</p></a>`).join('') || '<div class="card empty">No members assigned yet.</div>'}</div>`;
  $('#lk', el).onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/members/lookup?code=' + encodeURIComponent(e.target.code.value.trim())); location.hash = '#/member/' + r.id; } catch (er) { toast(er.message, 'err'); } };
}

async function pMember(el, id, tab = 'overview') {
  const m = await api('/dietician/members/' + id);
  const T = [['overview', 'Health & reports'], ['menu', 'Menu rules'], ['meals', 'Meals'], ['chat', 'Chat']];
  el.innerHTML = pageTop(`<a href="#/members" class="muted">←</a> ${esc(m.name)}`, `${esc(m.member_code)} · ${esc(m.conditions.join(', '))} · allergies: ${esc(m.allergies || 'none')} · ${esc(m.plan_model)} plan`) + `
    <div class="card mb row wrap between"><div class="row wrap"><label class="small"><b>Menu category</b></label><select class="in" id="cat" style="width:auto">${S.meta.categories.map((c) => `<option ${c.key === m.category ? 'selected' : ''}>${esc(c.key)}</option>`).join('')}</select></div>
      <button class="btn btn-o btn-sm" id="gen">✨ Generate next 7 days</button></div>
    <div class="chips mb">${T.map(([k, l]) => `<a class="chip ${k === tab ? 'on' : ''}" href="#/member/${id}/${k}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  $('#cat', el).onchange = async (e) => { await api('/dietician/members/' + id, { method: 'PUT', body: { category: e.target.value } }); toast('Category updated (audited)', 'ok'); };
  $('#gen', el).onclick = async () => { try { const r = await api(`/dietician/members/${id}/generate`, { body: { days: 7 } }); toast(`${r.created} meals planned`, 'ok'); } catch (e) { toast(e.message, 'err'); } };
  const t = $('#tab', el);
  if (tab === 'overview') return pHealth(t, id);
  if (tab === 'chat') return chatView(t, id);
  if (tab === 'meals') { t.innerHTML = `<div class="card"><table class="tbl"><tr><th>Date</th><th>Order</th><th>Dish</th><th>Box</th><th>Status</th></tr>${m.orders.map((o) => `<tr><td>${fmtD(o.date)}</td><td>${esc(o.code)}</td><td>${esc(o.item_name)}</td><td><span class="idtag" style="font-size:11px;padding:2px 6px">${esc(o.box_code)}</span></td><td>${stChip(o.status)}</td></tr>`).join('')}</table></div>`; return; }
  const items = await api('/menu?member=' + id);
  t.innerHTML = `<div class="card"><p class="small muted mb">Default: dishes in the member's category are allowed. Approve dishes from other categories or block specific ones. Allergies always block.</p><table class="tbl">
    <tr><th>Dish</th><th>Category</th><th>Result for member</th><th>Rule</th></tr>${items.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td>${esc(i.category)}</td><td>${i.allowed ? '<span class="chip chip-g">Allowed</span>' : '<span class="chip chip-r">Blocked</span>'} <span class="small muted">${esc(i.reason)}</span></td>
      <td><select class="in" data-r="${i.id}" style="width:auto;padding:6px 10px"><option value="" ${i.rule === null ? 'selected' : ''}>Default</option><option value="1" ${i.rule === 1 ? 'selected' : ''}>Approve</option><option value="0" ${i.rule === 0 ? 'selected' : ''}>Block</option></select></td></tr>`).join('')}</table></div>`;
  $$('[data-r]', t).forEach((s) => (s.onchange = async () => { await api(`/dietician/members/${id}/rules`, { method: 'PUT', body: { item_id: +s.dataset.r, allowed: s.value === '' ? null : s.value === '1' } }); toast('Rule saved (audited)', 'ok'); pMember(el, id, 'menu'); }));
}

// ---------------- kitchen ----------------
async function pKitchen(el) {
  const date = sessionStorage.getItem('kdate') || S.meta.today;
  const d = await api('/kitchen/day?date=' + date);
  const groups = {}; d.orders.forEach((o) => (groups[o.item_id] = groups[o.item_id] || { name: o.item_name, orders: [] }).orders.push(o));
  const cnt = (st) => d.orders.filter((o) => o.status === st).length;
  el.innerHTML = pageTop("Today's batches", 'Cook on camera → QA sign-off → pack with ID scan → dispatch.', `<input type="date" class="in" id="kd" value="${date}" style="width:170px">`) + `
    <div class="kgrid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:20px">${[['placed', 'To cook'], ['cooking', 'Cooking'], ['qa_passed', 'Ready to pack'], ['dispatched', 'Out for delivery']].map(([s, l]) => `<div class="card kpi"><span class="muted small">${l}</span><br><span class="v">${cnt(s)}</span></div>`).join('')}</div>
    ${Object.entries(groups).map(([itemId, g]) => {
      const bs = d.batches.filter((b) => b.item_id == itemId); const pending = g.orders.filter((o) => o.status === 'placed' && !o.batch_id).length;
      return `<div class="card mb"><h3>${esc(g.name)} <small>${g.orders.length} box${g.orders.length === 1 ? '' : 'es'}</small></h3>
        ${bs.map((b) => `<div class="row wrap between" style="background:var(--bg);border-radius:14px;padding:12px 14px;margin-bottom:10px"><div><b>Batch ${esc(b.code)}</b> ${stChip(b.status)}<br><span class="small muted">${esc(b.chef)} · lot ${esc(b.lot || '—')} · started ${fmtT(b.started_at)}${b.qa_at ? ` · QA ${b.core_temp} °C / ${b.weight_g} g by ${esc(b.qa_name)}` : ''}</span></div>
          <div class="row wrap">${b.status === 'cooking' ? `<button class="btn btn-o btn-sm" data-qa="${b.id}">✅ QA sign-off</button>` : ''}
          ${b.video ? `<button class="btn btn-g btn-sm" data-play="${b.id}" data-code="${esc(b.code)}">▶ Video</button>` : ''}
          <button class="btn btn-w btn-sm" data-rec="${b.id}">🎥 Record</button><label class="btn btn-w btn-sm">⬆ Upload<input type="file" accept="video/mp4,video/webm" hidden data-up="${b.id}"></label></div></div>`).join('')}
        ${pending ? `<button class="btn btn-t btn-sm mb" data-start="${itemId}">👩‍🍳 Start batch for ${pending} pending box${pending > 1 ? 'es' : ''}</button>` : ''}
        <table class="tbl"><tr><th>Order</th><th>Box ID</th><th>Member</th><th>Allergies</th><th>Status</th><th>Partner</th></tr>${g.orders.map((o) => `<tr><td>${esc(o.code)}</td><td><span class="idtag" style="font-size:11px;padding:2px 6px">${esc(o.box_code)}</span></td><td>${esc(o.member)}</td><td>${o.allergies && o.allergies !== 'none' ? `<span class="chip chip-r">⚠ ${esc(o.allergies)}</span>` : '—'}</td><td>${stChip(o.status)}</td><td class="small">${esc(o.driver || '—')}</td></tr>`).join('')}</table></div>`;
    }).join('') || '<div class="card empty"><div class="e">🍳</div>No orders for this date.</div>'}`;
  $('#kd', el).onchange = (e) => { sessionStorage.setItem('kdate', e.target.value); render(); };
  $$('[data-start]', el).forEach((b) => (b.onclick = () => {
    const m = modal(`<form class="pad" id="sf"><h2>Start cooking batch</h2><p class="small muted">Camera recording should start now. Orders move to "Cooking".</p>
      <label class="f">Chef</label><input class="in" name="chef" value="Chef Ravi" required><label class="f">Ingredient lot</label><input class="in" name="lot" placeholder="e.g. L-8890" required>
      <button class="btn btn-o btn-block mt2">Start batch</button></form>`);
    $('#sf', m).onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/kitchen/batches', { body: { ...Object.fromEntries(new FormData(e.target)), item_id: +b.dataset.start, date } }); toast(`Batch ${r.code} started`, 'ok'); m.close(); render(); } catch (er) { toast(er.message, 'err'); } };
  }));
  $$('[data-qa]', el).forEach((b) => (b.onclick = () => {
    const m = modal(`<form class="pad" id="qf"><h2>QA sign-off</h2><p class="small muted">Core temperature must be ≥ 75 °C. Weigh one sample portion.</p>
      <label class="f">Core temperature (°C)</label><input class="in" name="core_temp" type="number" step="0.1" required><label class="f">Portion weight (g)</label><input class="in" name="weight_g" type="number" required>
      <button class="btn btn-o btn-block mt2">Sign off</button></form>`);
    $('#qf', m).onsubmit = async (e) => { e.preventDefault(); try { await api(`/kitchen/batches/${b.dataset.qa}/qa`, { body: Object.fromEntries(new FormData(e.target)) }); toast('QA passed – ready to pack', 'ok'); m.close(); render(); } catch (er) { toast(er.message, 'err'); } };
  }));
  $$('[data-play]', el).forEach((b) => (b.onclick = () => modal(`<div class="pad">${videoBlock({ id: b.dataset.play, code: b.dataset.code, video: 1, chef: '', lot: '' })}</div>`, 'wide')));
  $$('[data-up]', el).forEach((inp) => (inp.onchange = () => inp.files[0] && uploadVideo(inp.dataset.up, inp.files[0])));
  $$('[data-rec]', el).forEach((b) => (b.onclick = () => recordVideo(b.dataset.rec)));
}
async function uploadVideo(batchId, blob) {
  toast('Uploading video…');
  try { await api(`/kitchen/batches/${batchId}/video`, { raw: blob, headers: { 'Content-Type': 'application/octet-stream' } }); toast('Video linked to batch', 'ok'); render(); } catch (e) { toast(e.message, 'err'); }
}
async function recordVideo(batchId) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 1280, height: 720 }, audio: false }); }
  catch { return toast('Camera not available – use Upload instead.', 'err'); }
  const m = modal(`<div class="pad"><h2>Record batch video</h2><div class="vid mt"><video id="pv" autoplay muted playsinline></video><div class="badge" id="rb" style="display:none"><i></i>REC <span id="rt">0s</span></div></div>
    <div class="row mt"><button class="btn btn-o grow" id="go">● Start recording</button></div></div>`, 'wide');
  $('#pv', m).srcObject = stream;
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  let rec, chunks = [], t0, tick;
  m.addEventListener('close', () => { clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); });
  $('#go', m).onclick = () => {
    if (!rec) {
      rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => { const blob = new Blob(chunks, { type: rec.mimeType }); m.close(); uploadVideo(batchId, blob); };
      rec.start(1000); t0 = Date.now(); $('#rb', m).style.display = 'flex';
      tick = setInterval(() => ($('#rt', m).textContent = Math.round((Date.now() - t0) / 1000) + 's'), 500);
      $('#go', m).textContent = '■ Stop & save'; $('#go', m).className = 'btn btn-r grow';
    } else rec.stop();
  };
}

async function pScan(el) {
  let stage = sessionStorage.getItem('stage') || 'pack';
  if (!['pack', 'dispatch'].includes(stage)) stage = 'pack';
  const [d, drivers] = await Promise.all([api('/kitchen/day?date=' + S.meta.today), api('/drivers')]);
  const from = { pack: 'qa_passed', dispatch: 'packed' }[stage];
  const list = d.orders.filter((o) => o.status === from);
  el.innerHTML = pageTop('Scan station', 'A box only moves forward if its ID label matches the order. Doorstep delivery is confirmed in the delivery-partner app with box scan + OTP.') + `
    <div class="chips mb">${[['pack', '🏷️ Packing'], ['dispatch', '🚚 Dispatch to delivery partner']].map(([k, l]) => `<span class="chip ${k === stage ? 'on' : ''}" data-s="${k}">${l}</span>`).join('')}</div>
    <div class="card"><h3>${list.length} box${list.length === 1 ? '' : 'es'} waiting for ${stage} scan</h3>${list.map((o) => `<div class="li"><div class="grow"><b>${esc(o.code)} · ${esc(o.item_name)}</b><span class="muted">${esc(o.member)} · expects <span class="idtag" style="font-size:11px;padding:1px 6px">${esc(o.member_code)}-A/B</span>${stage === 'dispatch' ? ' · ' + esc(o.address || '') : ''}</span></div><button class="btn btn-o btn-sm" data-o="${o.id}">📷 Scan box</button></div>`).join('') || `<div class="empty"><div class="e">✅</div>Nothing waiting at this stage.</div>`}</div>
    <div class="card mt2"><h3>Delivery partners today</h3>${drivers.map((x) => `<div class="li"><div class="av t">${initials(x.name)}</div><div class="grow"><b>${esc(x.name)}</b><span class="muted">${esc(x.phone)}</span></div><span class="chip ${x.active ? 'chip-o' : 'chip-x'}">${x.active} on the road</span></div>`).join('')}</div>`;
  $$('[data-s]', el).forEach((c) => (c.onclick = () => { sessionStorage.setItem('stage', c.dataset.s); render(); }));
  $$('[data-o]', el).forEach((b) => (b.onclick = () => scanModal(list.find((o) => o.id == b.dataset.o), stage, d.orders, drivers)));
}
function scanModal(o, stage, all, drivers = []) {
  const other = all.find((x) => x.member_code !== o.member_code);
  const m = modal(`<div class="pad"><h2>${stage === 'deliver' ? 'Confirm delivery' : 'Scan box'} for ${esc(o.code)}</h2><p class="small muted">${esc(o.item_name)} · ${esc(o.member)} · expected <b>${esc(o.member_code)}-A or -B</b></p>
    ${stage === 'dispatch' ? `<label class="f">Delivery partner</label><select class="in" id="drv">${drivers.map((x) => `<option value="${x.id}">${esc(x.name)} · ${x.active} on the road</option>`).join('')}</select>` : ''}
    ${stage === 'deliver' ? `<label class="f">Delivery OTP from the member (SMS/WhatsApp)</label><input class="in" id="otp" inputmode="numeric" maxlength="4" placeholder="4-digit OTP" style="font-size:22px;letter-spacing:10px;text-align:center">` : ''}
    <div class="scanbox mt" id="sb"><video id="cam" playsinline muted></video><div class="frame"></div><div class="laser"></div></div>
    <p class="small muted mt" id="camMsg">Point the camera at the QR on the orange label, or type the ID.</p>
    <form class="row mt" id="mf"><input class="in grow" name="code" placeholder="OB-1234-A" style="text-transform:uppercase" required><button class="btn btn-t">Verify</button></form>
    <div class="row wrap mt small"><span class="muted">Demo:</span><button class="btn btn-g btn-sm" data-f="${esc(o.box_code)}">Correct box ${esc(o.box_code)}</button>${other ? `<button class="btn btn-r btn-sm" data-f="${esc(other.member_code)}-B">Wrong box ${esc(other.member_code)}-B</button>` : `<button class="btn btn-r btn-sm" data-f="OB-0000-A">Wrong box OB-0000-A</button>`}</div>
    <div id="res" class="mt"></div></div>`, 'wide');
  let stream, raf, busy = false, done = false;
  const stop = () => { cancelAnimationFrame(raf); stream && stream.getTracks().forEach((t) => t.stop()); };
  m.addEventListener('close', () => { stop(); if (done) render(); });
  const submit = async (code) => {
    if (busy) return;
    const otp = stage === 'deliver' ? $('#otp', m).value.trim() : undefined;
    if (stage === 'deliver' && !/^\d{4}$/.test(otp)) { $('#otp', m).focus(); return toast('Enter the 4-digit OTP from the member first.', 'err'); }
    busy = true;
    let loc = null;
    if (stage === 'deliver' && navigator.geolocation) loc = await new Promise((r) => navigator.geolocation.getCurrentPosition((p) => r(`${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`), () => r(null), { timeout: 3000 }));
    try {
      const r = await api('/kitchen/scan', { body: { order_id: o.id, scanned: code, stage, location: loc, otp, driver_id: stage === 'dispatch' ? +$('#drv', m).value : undefined } });
      navigator.vibrate && navigator.vibrate(r.result === 'match' ? 80 : [200, 80, 200]);
      $('#res', m).innerHTML = r.result === 'match'
        ? `<div class="result ok"><div class="ic">✓</div><div><h3>ID MATCH · ${esc(r.scanned)}</h3>${esc(r.order)} → ${esc({ packed: 'packed into delivery bag', dispatched: `handed to ${r.driver} – OTP sent to member`, delivered: 'delivered to member ✓' }[r.status])}</div></div>`
        : `<div class="result bad"><div class="ic">✕</div><div><h3>WRONG BOX · ${esc(r.scanned)}</h3>Belongs to ${esc(r.belongs_to)}. Expected ${esc(r.expected)}. ${stage === 'deliver' ? 'Do not hand it over' : 'Set it aside'} – logged.</div></div>`;
      if (r.result === 'match') { done = true; stop(); $('#sb', m).style.display = 'none'; setTimeout(() => m.isConnected && m.close(), 2200); }
    } catch (e) { $('#res', m).innerHTML = `<div class="result bad"><div class="ic">!</div><div><h3>Not accepted</h3>${esc(e.message)}</div></div>`; }
    setTimeout(() => (busy = false), 1500);
  };
  $('#mf', m).onsubmit = (e) => { e.preventDefault(); submit(e.target.code.value.trim().toUpperCase()); };
  $$('[data-f]', m).forEach((b) => (b.onclick = () => submit(b.dataset.f)));
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const v = $('#cam', m); v.srcObject = stream; await v.play();
      const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
      let last = 0;
      const loop = (ts) => {
        raf = requestAnimationFrame(loop);
        if (ts - last < 250 || !v.videoWidth || busy || done) return; last = ts;
        c.width = v.videoWidth; c.height = v.videoHeight; ctx.drawImage(v, 0, 0);
        const q = window.jsQR && jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
        if (q && /^OB-\d{4}-[AB]$/.test(q.data)) submit(q.data);
      };
      raf = requestAnimationFrame(loop);
    } catch { $('#sb', m).style.display = 'none'; $('#camMsg', m).textContent = 'Camera not available on this device – type the ID printed on the label.'; }
  })();
}

// ---------------- delivery partner ----------------
function setDuty(on) {
  if (S.geoWatch) { navigator.geolocation.clearWatch(S.geoWatch); S.geoWatch = null; }
  localStorage.setItem('ob_duty', on ? '1' : '');
  if (!on || !navigator.geolocation) return;
  let last = 0;
  S.geoWatch = navigator.geolocation.watchPosition((p) => {
    if (Date.now() - last < 20000) return; last = Date.now();
    api('/driver/location', { body: { lat: p.coords.latitude, lng: p.coords.longitude } }).catch((e) => toast(e.message, 'err'));
  }, () => toast('Location permission is needed to share your live location.', 'err'), { enableHighAccuracy: true, maximumAge: 15000 });
}
async function pDeliveries(el) {
  const d = await api('/driver/deliveries');
  const active = d.deliveries.filter((x) => x.status === 'dispatched'), done = d.deliveries.filter((x) => x.status === 'delivered');
  const duty = !!localStorage.getItem('ob_duty');
  if (duty && !S.geoWatch) setDuty(true);
  const maps = (a) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent((a || '') + ', Bengaluru')}`;
  el.innerHTML = pageTop('My deliveries', `${fmtD(d.date)} · ${active.length} to deliver · ${done.length} delivered · Pickup: ${S.meta.kitchen.name}`) + `
    <div class="card mb row between" style="background:${duty ? 'linear-gradient(110deg,#1b9e5a,#26b36b)' : 'var(--bg)'};color:${duty ? '#fff' : 'inherit'}">
      <div><b style="font-size:16px">${duty ? '🟢 On duty – sharing live location' : '⚪ Off duty'}</b><br><span class="small" style="opacity:.85">${duty ? 'Members can see you on the map while their box is out for delivery.' : 'Go on duty to share your location with members.'}${d.location ? ` Last update ${esc(fmtT(d.location.at))}.` : ''}</span></div>
      <button class="btn ${duty ? 'btn-w' : 'btn-o'}" id="duty">${duty ? 'Go off duty' : 'Go on duty'}</button></div>
    ${active.map((x) => `<div class="card mb"><div class="row"><img src="/img/${esc(x.image)}" style="width:72px;height:72px;border-radius:14px;object-fit:cover" alt=""><div class="grow"><b style="font-size:16px">${esc(x.member)}</b><br><span class="small muted">${esc(x.item_name)} · ${esc(x.code)}</span><br><span class="idtag" style="font-size:12px;padding:2px 8px;margin-top:4px">🏷️ ${esc(x.box_code)}</span></div></div>
      <p class="small mt">📍 ${esc(x.address || 'No address')}</p>
      ${x.issues.map((i) => `<p class="small" style="color:var(--red)">⚠ ${esc(i.reason)} · ${esc(fmtT(i.at))}</p>`).join('')}
      <div class="row wrap mt"><a class="btn btn-g btn-sm" href="tel:${esc(x.phone)}">📞 Call</a><a class="btn btn-g btn-sm" target="_blank" rel="noopener" href="${maps(x.address)}">🧭 Navigate</a>
        <button class="btn btn-w btn-sm" data-issue="${x.id}">⚠ Issue</button><button class="btn btn-o btn-sm grow" data-dl="${x.id}">✅ Scan box & deliver</button></div></div>`).join('') || '<div class="card empty"><div class="e">🛵</div>No active deliveries. New boxes appear here when the kitchen dispatches them to you.</div>'}
    ${done.length ? `<div class="card"><h3>Delivered today</h3>${done.map((x) => `<div class="li"><span style="font-size:22px">✅</span><div class="grow"><b>${esc(x.member)} · ${esc(x.box_code)}</b><span class="muted">${esc(fmtT(x.status_at))} · ${esc(x.delivered_location || '')}</span></div></div>`).join('')}</div>` : ''}`;
  $('#duty', el).onclick = () => { setDuty(!duty); render(); };
  const all = d.deliveries.map((x) => ({ ...x, member_code: x.member_code }));
  $$('[data-dl]', el).forEach((b) => (b.onclick = () => { const x = active.find((y) => y.id == b.dataset.dl); scanModal(x, 'deliver', all); }));
  $$('[data-issue]', el).forEach((b) => (b.onclick = () => {
    const m = modal(`<form class="pad" id="isf"><h2>Report an issue</h2><div class="chips wrap mt" style="flex-wrap:wrap">${['Member not reachable', 'Reception / gate closed', 'Wrong address', 'Running late – traffic', 'Box damaged'].map((r) => `<span class="chip" data-r="${r}">${r}</span>`).join('')}</div>
      <label class="f">Details</label><input class="in" name="reason" required><button class="btn btn-o btn-block mt2">Notify member</button></form>`);
    $$('[data-r]', m).forEach((c) => (c.onclick = () => { m.querySelector('[name=reason]').value = c.dataset.r; }));
    $('#isf', m).onsubmit = async (e) => { e.preventDefault(); try { await api('/driver/issue', { body: { order_id: +b.dataset.issue, reason: e.target.reason.value } }); toast('Member notified by SMS/WhatsApp', 'ok'); m.close(); render(); } catch (er) { toast(er.message, 'err'); } };
  }));
  const sig = (x) => x.deliveries.map((y) => y.id + y.status).join();
  every(async () => { const n = await api('/driver/deliveries'); if (sig(n) !== sig(d)) render(); }, 8000);
}
async function pLabels(el) {
  const date = sessionStorage.getItem('kdate') || S.meta.today;
  const rows = await api('/kitchen/labels?date=' + date);
  el.innerHTML = pageTop('ID labels', `${rows.length} labels for ${fmtD(date)}. Print on orange label stock and stick on the lid.`, `<input type="date" class="in noprint" id="ld" value="${date}" style="width:170px"><button class="btn btn-o btn-sm noprint" onclick="print()">🖨 Print</button>`) + `
    <div class="labels">${rows.map((r) => `<div class="label"><div class="qr">${r.qr}</div><div class="grow"><span class="code">${esc(r.box_code)}</span><p style="font-weight:700;margin-top:6px">${esc(r.member)}</p><p class="small">${esc(r.item_name)}</p><p class="small muted">${esc(r.code)} · ${esc(r.category)}</p>${r.allergies && r.allergies !== 'none' ? `<p class="small" style="color:var(--red);font-weight:700">⚠ ALLERGY: ${esc(r.allergies)}</p>` : ''}</div></div>`).join('') || '<div class="card empty">No orders for this date.</div>'}</div>`;
  $('#ld', el).onchange = (e) => { sessionStorage.setItem('kdate', e.target.value); render(); };
}

// ---------------- admin ----------------
const integrationCard = (st) => `<div class="card"><h3>Integrations</h3>
  ${[['Razorpay payments', st.razorpay, 'Set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET'], ['Razorpay webhook', st.razorpay_webhook === 'configured' ? 'live' : 'demo', 'Set RAZORPAY_WEBHOOK_SECRET; URL /api/payments/webhook'],
    ['Twilio SMS', st.twilio_sms, 'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM'], ['Twilio WhatsApp', st.twilio_whatsapp, 'Set TWILIO_WHATSAPP_FROM (e.g. whatsapp:+14155238886)']]
    .map(([n, s, h]) => `<div class="li"><div class="grow"><b>${n}</b><span class="muted small">${s === 'live' ? 'Connected' : h}</span></div><span class="chip ${s === 'live' ? 'chip-g' : 'chip-o'}">${s === 'live' ? 'LIVE' : 'DEMO'}</span></div>`).join('')}
  <p class="small muted mt">App links in messages use ${esc(st.app_url)} (set APP_URL).</p></div>`;
async function pAdmin(el) {
  const s = await api('/admin/stats');
  el.innerHTML = pageTop('Operations overview', fmtD(S.meta.today)) + `<div class="kgrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px">
    <div class="card kpi"><span class="muted small">Revenue this month</span><br><span class="v" style="color:var(--green)">${inr(s.revenue_month)}</span></div>
    <div class="card kpi"><span class="muted small">Active subscriptions</span><br><span class="v">${s.active_subs}</span></div>
    <div class="card kpi"><span class="muted small">Members</span><br><span class="v">${s.members}</span></div>
    <div class="card kpi"><span class="muted small">Meals today</span><br><span class="v">${s.today.reduce((a, b) => a + b.n, 0)}</span></div>
    <div class="card kpi"><span class="muted small">Wrong boxes caught</span><br><span class="v" style="color:var(--red)">${s.mismatches}</span></div>
    <div class="card kpi"><span class="muted small">Access denials logged</span><br><span class="v">${s.denied}</span></div></div>
    <div class="grid mt2"><div class="card s6"><h3>Today by status</h3><div class="row wrap">${s.today.map((x) => `${stChip(x.status)} <b>${x.n}</b>`).join(' &nbsp; ') || 'No orders today'}</div></div>
    <div class="s6">${integrationCard(s.integrations)}</div></div>`;
}
async function pPricing(el) {
  const s = await api('/admin/settings');
  const p = s.pricing;
  el.innerHTML = pageTop('Pricing', `All prices in ₹ and include ${p.gst_pct}% GST. Changes apply to new purchases and are audited.`) + `<form id="prf"><div class="grid">
    <div class="card s4"><h3>Monthly plans</h3><label class="f">Dietician Monthly Plan (₹ / month)</label><input class="in" name="dietician" type="number" value="${p.dietician}">
      <label class="f">Hybrid Plan (₹ / month)</label><input class="in" name="hybrid" type="number" value="${p.hybrid}">
      <label class="f">Lunches per month (all 7 days)</label><input class="in" name="meals_per_month" type="number" value="${p.meals_per_month}">
      <p class="small muted mt">Effective: dietician ≈ ${inr(Math.round(p.dietician / p.meals_per_month))}/lunch · hybrid ≈ ${inr(Math.round(p.hybrid / p.meals_per_month))}/lunch</p></div>
    <div class="card s8"><h3>Pay-per-meal prices <small>${inr(p.meal_min)} – ${inr(p.meal_max)}</small></h3><div style="max-height:420px;overflow:auto"><table class="tbl"><tr><th>Dish</th><th>Category</th><th style="width:130px">Price ₹</th></tr>
      ${s.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="small muted">${esc(i.category)}</td><td><input class="in" type="number" data-item="${i.id}" value="${i.price}" style="padding:6px 10px"></td></tr>`).join('')}</table></div></div>
  </div><button class="btn btn-o mt2">💾 Save prices</button></form>`;
  $('#prf', el).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      await api('/admin/settings', { method: 'PUT', body: { dietician: f.dietician.value, hybrid: f.hybrid.value, meals_per_month: f.meals_per_month.value, items: $$('[data-item]', el).map((x) => ({ id: +x.dataset.item, price: x.value })) } });
      toast('Prices saved (audited)', 'ok'); render();
    } catch (er) { toast(er.message, 'err'); }
  };
}
async function pPayments(el) {
  const ps = await api('/admin/payments');
  const sum = (st) => ps.filter((p) => p.status === st).reduce((a, p) => a + p.amount, 0);
  el.innerHTML = pageTop('Payments', `Collected ${inr(sum('paid'))} · refunded ${inr(sum('refunded'))} · ${S.meta.integrations.razorpay === 'live' ? 'Razorpay LIVE' : 'Razorpay in DEMO mode'}`) + `<div class="card" style="overflow-x:auto"><table class="tbl"><tr><th>Date</th><th>Member</th><th>For</th><th>Amount</th><th>Method</th><th>Provider ref</th><th>Status</th><th></th></tr>
    ${ps.map((p) => `<tr><td>${esc((p.paid_at || p.created_at).slice(0, 16))}</td><td>${esc(p.member)}<br><span class="small muted">${esc(p.member_code)}</span></td><td class="small">${esc(p.description)}</td><td><b>${inr(p.amount)}</b></td><td>${esc(p.method || '—')}</td><td class="small">${esc(p.provider)} · ${esc(p.provider_payment_id || '')}${p.refund_id ? '<br>refund ' + esc(p.refund_id) : ''}</td><td><span class="chip ${p.status === 'paid' ? 'chip-g' : 'chip-x'}">${esc(p.status)}</span></td><td><button class="btn btn-g btn-sm" data-rc="${p.id}">Receipt</button></td></tr>`).join('')}</table></div>`;
  $$('[data-rc]', el).forEach((b) => (b.onclick = () => receipt(ps.find((p) => p.id == b.dataset.rc))));
}
async function pMessages(el) {
  const ns = await api('/admin/notifications');
  el.innerHTML = pageTop('SMS & WhatsApp log', 'Every message sent to members, dieticians and delivery partners.') + `<div class="grid"><div class="s4">${integrationCard(S.meta.integrations)}</div>
    <div class="card s8" style="overflow-x:auto"><table class="tbl"><tr><th>Time</th><th>To</th><th>Channel</th><th>Message</th><th>Status</th></tr>
    ${ns.map((n) => `<tr><td class="small">${esc(n.created_at)}</td><td>${esc(n.user_name || '')}<br><span class="small muted">${esc(n.to_addr || '—')}</span></td><td>${n.channel === 'whatsapp' ? '🟢 WhatsApp' : '✉️ SMS'}</td><td class="small">${esc(n.body)}</td><td><span class="chip ${n.status === 'sent' ? 'chip-g' : n.status === 'failed' ? 'chip-r' : 'chip-o'}">${esc(n.status)}</span>${n.error ? `<br><span class="small" style="color:var(--red)">${esc(n.error)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No messages yet.</td></tr>'}</table></div></div>`;
}
async function pAudit(el) {
  const a = await api('/admin/audit');
  el.innerHTML = pageTop('Audit trail', 'Every view or change to health data, plans, scans and access denials.') + `<div class="card" style="overflow-x:auto"><table class="tbl"><tr><th>Time (IST)</th><th>User</th><th>Action</th><th>Entity</th><th>Detail</th></tr>
    ${a.map((x) => `<tr><td>${esc(x.at)}</td><td>${esc(x.user_name || '—')}<br><span class="small muted">${esc(x.role || '')}</span></td><td><span class="chip ${/DENIED|MISMATCH|REJECT|FAIL|MALWARE/.test(x.action) ? 'chip-r' : 'chip-t'}">${esc(x.action)}</span></td><td>${esc(x.entity)} ${esc(x.entity_id)}</td><td class="small">${esc(x.detail)}</td></tr>`).join('')}</table></div>`;
}

const PAGES = {
  member: { home: pHome, menu: pMenu, orders: pOrders, order: pOrder, health: (el) => pHealth(el), chat: pChat, plan: pPlan, alerts: pAlerts, profile: pProfile },
  dietician: { members: pMembers, member: pMember, alerts: pAlerts, profile: pProfile },
  kitchen: { kitchen: pKitchen, scan: pScan, labels: pLabels, profile: pProfile },
  driver: { deliveries: pDeliveries, alerts: pAlerts, profile: pProfile },
  admin: { admin: pAdmin, pricing: pPricing, payments: pPayments, messages: pMessages, audit: pAudit, profile: pProfile },
};

window.addEventListener('hashchange', render);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
render();
