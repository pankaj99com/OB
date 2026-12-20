const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(process.env.OB_DB || path.join(DATA_DIR, 'officebox.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // IST date
const addDays = (d, n) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function verifyPassword(pw, salt, hash) {
  const h = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}

const CATEGORIES = [
  { key: 'Blood Sugar Friendly', icon: '🩸', focus: 'Low glycaemic load, steady energy', conditions: ['Diabetes'] },
  { key: 'Cholesterol Friendly', icon: '❤️', focus: 'Omega-3, soluble fibre', conditions: ['Cholesterol'] },
  { key: 'Thyroid Balanced', icon: '🦋', focus: 'Micronutrient balance, dietician-set iodine', conditions: ['Thyroid'] },
  { key: 'High BP (DASH)', icon: '💓', focus: 'Low sodium, potassium rich', conditions: ['High BP'] },
  { key: 'PCOS & Weight', icon: '🌸', focus: 'Low GI carbs, protein every meal', conditions: ['PCOS', 'Weight'] },
  { key: 'Gut & Fatty Liver', icon: '🌿', focus: 'Fermented foods, high fibre, low sugar', conditions: ['Fatty Liver', 'Gut'] },
  { key: 'Senior Citizens', icon: '👵', focus: 'Soft, low-salt, easy to digest', conditions: ['Senior Care'] },
  { key: 'Bone & Joint', icon: '🦴', focus: 'Anti-inflammatory, calcium, uric acid control', conditions: ['Arthritis'] },
  { key: 'Anaemia & Energy', icon: '⚡', focus: 'Iron + vitamin C together', conditions: ['Anaemia'] },
  { key: 'Vegetarian', icon: '🥗', focus: 'Plant protein, fibre, calcium', conditions: [] },
  { key: 'Non-Vegetarian', icon: '🍗', focus: 'Lean protein, omega-3, low fat', conditions: [] },
  { key: 'Youngsters', icon: '🎓', focus: 'Energy, growth, focus', conditions: [] },
];
const CONDITIONS = ['Diabetes', 'Cholesterol', 'Thyroid', 'High BP', 'PCOS', 'Weight', 'Fatty Liver', 'Gut', 'Senior Care', 'Arthritis', 'Anaemia'];

function categoryFor(conditions, diet) {
  for (const c of CATEGORIES) if (c.conditions.some((x) => conditions.includes(x))) return c.key;
  return diet === 'nonveg' ? 'Non-Vegetarian' : 'Vegetarian';
}

// name, category, veg, kcal, protein, fibre, image, description, tags
const MENU = [
  ['Foxtail Millet Khichdi Box', 'Blood Sugar Friendly', 1, 480, 18, 9, 'diabetes-lowgi.jpg', 'Foxtail millet khichdi, methi sabzi, sprouts salad and cucumber raita.', 'low-gi,high-fibre,dairy'],
  ['Methi Paneer Bhurji + Millet Roti', 'Blood Sugar Friendly', 1, 450, 22, 7, 'millet-thali.jpg', 'Paneer 100 g with methi, onion-tomato in 1 tsp oil, one millet roti.', 'low-gi,dairy'],
  ['Moong Dal Chilla + Mint Chutney', 'Blood Sugar Friendly', 1, 380, 19, 8, 'diabetes-lowgi.jpg', 'Two moong dal chillas with mint chutney and a sprouts side.', 'low-gi,high-protein'],
  ['Grilled Salmon Oat Bowl', 'Cholesterol Friendly', 0, 510, 32, 9, 'heart-salmon.jpg', 'Grilled salmon, oats, avocado, walnuts, leafy greens and lemon.', 'omega-3,fish,nuts'],
  ['Oats Rajma Bowl', 'Cholesterol Friendly', 1, 470, 20, 13, 'heart-salmon.jpg', 'Oats/barley with rajma curry, salad, lemon and 1 tsp flaxseed.', 'soluble-fibre'],
  ['Rohu Fish Curry + Millet Roti', 'Cholesterol Friendly', 0, 490, 30, 6, 'heart-salmon.jpg', 'Light mustard rohu curry with two millet rotis and salad.', 'omega-3,fish'],
  ['Thyroid Balance Seed Bowl', 'Thyroid Balanced', 1, 460, 21, 8, 'pcos-bowl.jpg', 'Balanced protein, pumpkin & sunflower seeds, dietician-set iodine.', 'selenium,seeds'],
  ['Egg White Spinach Plate', 'Thyroid Balanced', 0, 360, 26, 5, 'gut-liver.jpg', 'Egg-white omelette with spinach, multigrain toast and fruit.', 'egg,high-protein'],
  ['DASH Idli Sambar Plate', 'High BP (DASH)', 1, 410, 14, 7, 'gut-liver.jpg', 'Low-sodium idli sambar with banana and leafy greens.', 'low-sodium,potassium'],
  ['Beetroot Millet Upma + Tofu Salad', 'High BP (DASH)', 1, 430, 18, 9, 'millet-thali.jpg', 'Millet upma with beetroot, tofu salad and low-fat curd.', 'low-sodium,soy,dairy'],
  ['Quinoa Chickpea Bowl', 'PCOS & Weight', 1, 450, 24, 11, 'pcos-bowl.jpg', 'Quinoa, roasted chickpeas, grilled paneer, roasted veg, Greek yoghurt.', 'high-protein,low-gi,dairy'],
  ['Sprouts Chaat + Methi Paneer', 'PCOS & Weight', 1, 420, 23, 10, 'pcos-bowl.jpg', 'Protein-packed sprouts chaat with methi paneer.', 'high-protein,dairy'],
  ['Gut Soothing Khichdi', 'Gut & Fatty Liver', 1, 420, 15, 7, 'gut-liver.jpg', 'Millet/rice + moong dal, lauki-carrot, jeera-ajwain, curd on side.', 'probiotic,dairy'],
  ['Millet Idli + Papaya', 'Gut & Fatty Liver', 1, 390, 12, 8, 'gut-liver.jpg', 'Soft millet idli, sambar, turmeric soup and papaya cubes.', 'probiotic,low-fat'],
  ['Moong Dal Khichdi (Soft)', 'Senior Citizens', 1, 400, 16, 6, 'senior-meal.jpg', 'Soft moong dal khichdi, curd, cooked vegetables and banana.', 'low-salt,soft,dairy'],
  ['Vegetable Stew + Soft Roti', 'Senior Citizens', 1, 380, 11, 7, 'senior-meal.jpg', 'Gentle coconut-light vegetable stew with soft roti.', 'low-salt,soft'],
  ['Ragi Amla Power Plate', 'Bone & Joint', 1, 430, 16, 8, 'senior-meal.jpg', 'Ragi porridge, sesame, dates, amla and greens.', 'calcium,anti-inflammatory'],
  ['Bajra Khichdi + Lemon', 'Anaemia & Energy', 1, 450, 17, 9, 'millet-thali.jpg', 'Bajra khichdi with lemon, beetroot salad and dates.', 'iron,vit-c'],
  ['Rajma Egg Curry Bowl', 'Anaemia & Energy', 0, 500, 27, 10, 'millet-thali.jpg', 'Rajma with egg curry, brown rice and a squeeze of lemon.', 'iron,egg'],
  ['Millets Thali', 'Vegetarian', 1, 520, 22, 10, 'millet-thali.jpg', 'Millets, dal, grilled paneer, seasonal veggies and fresh salad.', 'high-protein,dairy'],
  ['Palak Paneer + Multigrain Roti', 'Vegetarian', 1, 490, 21, 8, 'millet-thali.jpg', 'Palak paneer with two multigrain rotis and salad.', 'calcium,dairy'],
  ['Grilled Chicken Tikka + Brown Rice', 'Non-Vegetarian', 0, 540, 36, 6, 'heart-salmon.jpg', 'Tandoori chicken tikka, brown rice and mint raita.', 'lean-protein,dairy'],
  ['Methi Chicken + 1 Roti', 'Non-Vegetarian', 0, 480, 34, 6, 'heart-salmon.jpg', 'Light methi chicken with one roti and salad.', 'lean-protein'],
  ['Power Paneer Wrap', 'Youngsters', 1, 560, 26, 7, 'pcos-bowl.jpg', 'Whole-wheat wrap with paneer, veggies and peanut dip.', 'energy,dairy,peanut'],
];

// Brand-free dish photo (public/img/dishes/<slug>.jpg) and per-meal price in ₹ (incl. 5% GST), ₹400–₹600 range.
const DISH = {
  'Foxtail Millet Khichdi Box': ['foxtail-millet-khichdi', 420], 'Methi Paneer Bhurji + Millet Roti': ['methi-paneer-bhurji', 480],
  'Moong Dal Chilla + Mint Chutney': ['moong-dal-chilla', 400], 'Grilled Salmon Oat Bowl': ['grilled-salmon-oat-bowl', 600],
  'Oats Rajma Bowl': ['oats-rajma-bowl', 430], 'Rohu Fish Curry + Millet Roti': ['rohu-fish-curry', 540],
  'Thyroid Balance Seed Bowl': ['thyroid-seed-bowl', 460], 'Egg White Spinach Plate': ['egg-white-spinach', 450],
  'DASH Idli Sambar Plate': ['dash-idli-sambar', 400], 'Beetroot Millet Upma + Tofu Salad': ['beetroot-millet-upma', 440],
  'Quinoa Chickpea Bowl': ['quinoa-chickpea-bowl', 490], 'Sprouts Chaat + Methi Paneer': ['sprouts-chaat-methi-paneer', 470],
  'Gut Soothing Khichdi': ['gut-soothing-khichdi', 400], 'Millet Idli + Papaya': ['millet-idli-papaya', 410],
  'Moong Dal Khichdi (Soft)': ['moong-dal-khichdi-soft', 400], 'Vegetable Stew + Soft Roti': ['vegetable-stew-roti', 420],
  'Ragi Amla Power Plate': ['ragi-amla-plate', 430], 'Bajra Khichdi + Lemon': ['bajra-khichdi', 420],
  'Rajma Egg Curry Bowl': ['rajma-egg-curry', 480], 'Millets Thali': ['millets-thali', 500],
  'Palak Paneer + Multigrain Roti': ['palak-paneer', 480], 'Grilled Chicken Tikka + Brown Rice': ['chicken-tikka-brown-rice', 560],
  'Methi Chicken + 1 Roti': ['methi-chicken', 540], 'Power Paneer Wrap': ['power-paneer-wrap', 470],
};
for (const m of MENU) { const d = DISH[m[0]]; m[6] = `dishes/${d[0]}.jpg`; m.push(d[1]); }

// Kitchen base: Isha Misty Green, Varthur, Bengaluru (approximate coordinates)
const KITCHEN = { name: 'Office BOX Kitchen, Isha Misty Green, Varthur, Bengaluru', lat: 12.9392, lng: 77.7476 };

// Plan pricing (₹, incl. GST). Monthly plans cover a full month of lunches (all 7 days ≈ 30 deliveries) + dietician consults.
const DEFAULT_SETTINGS = { price_dietician_month: '11999', price_hybrid_month: '12999', meals_per_month: '30', gst_pct: '5' };

function ensureColumn(table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
const getSetting = (k) => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) || { value: DEFAULT_SETTINGS[k] }).value;

function init() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT,
    salt TEXT NOT NULL, hash TEXT NOT NULL, member_code TEXT UNIQUE, diet TEXT, conditions TEXT DEFAULT '[]',
    allergies TEXT DEFAULT '', category TEXT, plan_model TEXT, dietician_id INTEGER REFERENCES users(id),
    address TEXT, consent_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS menu_items(id INTEGER PRIMARY KEY, name TEXT, category TEXT, veg INTEGER, kcal INTEGER,
    protein INTEGER, fibre INTEGER, image TEXT, description TEXT, tags TEXT, active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS member_item_rules(member_id INTEGER, item_id INTEGER, allowed INTEGER, set_by INTEGER,
    PRIMARY KEY(member_id, item_id));
  CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, code TEXT UNIQUE, item_id INTEGER REFERENCES menu_items(id),
    date TEXT, chef TEXT, lot TEXT, status TEXT DEFAULT 'cooking', weight_g INTEGER, core_temp REAL,
    qa_by INTEGER REFERENCES users(id), qa_at TEXT, video TEXT, started_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, code TEXT UNIQUE, member_id INTEGER REFERENCES users(id),
    item_id INTEGER REFERENCES menu_items(id), date TEXT, box_code TEXT, status TEXT DEFAULT 'placed',
    batch_id INTEGER REFERENCES batches(id), source TEXT DEFAULT 'member', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    status_at TEXT DEFAULT CURRENT_TIMESTAMP, delivered_location TEXT);
  CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY, order_id INTEGER, scanned TEXT, stage TEXT, result TEXT,
    by_user INTEGER, at TEXT DEFAULT CURRENT_TIMESTAMP, location TEXT);
  CREATE TABLE IF NOT EXISTS lab_reports(id INTEGER PRIMARY KEY, member_id INTEGER, filename TEXT, stored TEXT, mime TEXT,
    size INTEGER, report_type TEXT, report_date TEXT, version INTEGER DEFAULT 1, reviewed_by INTEGER, reviewed_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS metrics(id INTEGER PRIMARY KEY, member_id INTEGER, name TEXT, value REAL, unit TEXT, date TEXT,
    entered_by INTEGER);
  CREATE TABLE IF NOT EXISTS recommendations(id INTEGER PRIMARY KEY, member_id INTEGER, dietician_id INTEGER, body TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, member_id INTEGER, sender_id INTEGER, body TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, entity TEXT, entity_id TEXT,
    detail TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS subscriptions(id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES users(id), model TEXT,
    amount INTEGER, start_date TEXT, end_date TEXT, status TEXT DEFAULT 'pending', payment_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES users(id), purpose TEXT, ref_id INTEGER,
    description TEXT, amount INTEGER, currency TEXT DEFAULT 'INR', status TEXT DEFAULT 'created', provider TEXT,
    provider_order_id TEXT, provider_payment_id TEXT, method TEXT, refund_id TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
  CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER, channel TEXT, to_addr TEXT, event TEXT,
    body TEXT, status TEXT, provider_sid TEXT, error TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS driver_locations(driver_id INTEGER PRIMARY KEY, lat REAL, lng REAL, at TEXT);
  `);
  ensureColumn('menu_items', 'price', 'INTEGER DEFAULT 450');
  ensureColumn('users', 'notify_sms', 'INTEGER DEFAULT 1');
  ensureColumn('users', 'notify_whatsapp', 'INTEGER DEFAULT 1');
  ensureColumn('orders', 'driver_id', 'INTEGER');
  ensureColumn('orders', 'otp', 'TEXT');
  ensureColumn('orders', 'payment_id', 'INTEGER');
  db.prepare('UPDATE driver_locations SET lat=?, lng=? WHERE lat NOT BETWEEN 12.89 AND 13.03 OR lng NOT BETWEEN 77.69 AND 77.82').run(KITCHEN.lat, KITCHEN.lng);
  const demoAddr = { 'rahul@demo.in': 'Tower B, 7th floor, ITPL Main Road, Whitefield, Bengaluru', 'sneha@demo.in': 'Prestige Shantiniketan, Whitefield, Bengaluru', 'meera@demo.in': 'Varthur Main Road, Varthur, Bengaluru', 'arjun@demo.in': 'Gunjur Road, Varthur, Bengaluru', 'nisha@demo.in': 'Hope Farm Junction, Whitefield, Bengaluru' };
  for (const [em, ad] of Object.entries(demoAddr)) db.prepare("UPDATE users SET address=? WHERE email=? AND address NOT LIKE '%Whitefield%' AND address NOT LIKE '%Varthur%'").run(ad, em);
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run(k, v);
  const sync = db.prepare("UPDATE menu_items SET image=? WHERE name=? AND image NOT LIKE 'dishes/%'");
  const syncPrice = db.prepare('UPDATE menu_items SET price=? WHERE name=? AND price=450');
  MENU.forEach((m) => { sync.run(m[6], m[0]); syncPrice.run(m[9], m[0]); });
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) seed();
}

function addUser(u) {
  const { salt, hash } = hashPassword(u.password || 'demo123');
  const r = db.prepare(`INSERT INTO users(role,name,email,phone,salt,hash,member_code,diet,conditions,allergies,category,plan_model,dietician_id,address,consent_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(u.role, u.name, u.email.toLowerCase(), u.phone || null, salt, hash,
    u.member_code || null, u.diet || null, JSON.stringify(u.conditions || []), u.allergies || '', u.category || null,
    u.plan_model || null, u.dietician_id || null, u.address || null, u.role === 'member' ? new Date().toISOString() : null);
  return Number(r.lastInsertRowid);
}

function minimalPdf(title) {
  const body = `BT /F1 18 Tf 60 760 Td (${title}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`);
}

function seed() {
  const ins = db.prepare('INSERT INTO menu_items(name,category,veg,kcal,protein,fibre,image,description,tags,price) VALUES(?,?,?,?,?,?,?,?,?,?)');
  MENU.forEach((m) => ins.run(...m));
  const item = (name) => db.prepare('SELECT id FROM menu_items WHERE name=?').get(name).id;

  const priya = addUser({ role: 'dietician', name: 'Dt. Priya Sharma', email: 'priya@officebox.in', phone: '+91 90000 11111' });
  const kavya = addUser({ role: 'dietician', name: 'Dt. Kavya Rao', email: 'kavya@officebox.in', phone: '+91 90000 22222' });
  const anil = addUser({ role: 'kitchen', name: 'Anil (Kitchen Lead)', email: 'kitchen@officebox.in' });
  addUser({ role: 'admin', name: 'Ops Admin', email: 'admin@officebox.in' });
  const rahul = addUser({ role: 'member', name: 'Rahul Kumar', email: 'rahul@demo.in', phone: '+91 98765 43210', member_code: 'OB-2471',
    diet: 'veg', conditions: ['Diabetes', 'Cholesterol'], allergies: 'none', category: 'Blood Sugar Friendly', plan_model: 'dietician',
    dietician_id: priya, address: 'Tower B, 7th floor, ITPL Main Road, Whitefield, Bengaluru' });
  const sneha = addUser({ role: 'member', name: 'Sneha Mehta', email: 'sneha@demo.in', phone: '+91 98111 22334', member_code: 'OB-3318',
    diet: 'veg', conditions: ['PCOS'], allergies: 'peanut', category: 'PCOS & Weight', plan_model: 'choose',
    dietician_id: kavya, address: 'Prestige Shantiniketan, Whitefield, Bengaluru' });

  const meera = addUser({ role: 'member', name: 'Meera Iyer', email: 'meera@demo.in', phone: '+91 98100 66040', member_code: 'OB-6604', diet: 'veg',
    conditions: ['Diabetes'], allergies: 'none', category: 'Blood Sugar Friendly', plan_model: 'dietician', dietician_id: priya, address: 'Varthur Main Road, Varthur, Bengaluru' });
  const arjun = addUser({ role: 'member', name: 'Arjun Nair', email: 'arjun@demo.in', phone: '+91 98200 55200', member_code: 'OB-5520', diet: 'nonveg',
    conditions: ['Cholesterol'], allergies: 'none', category: 'Cholesterol Friendly', plan_model: 'choose', dietician_id: priya, address: 'Gunjur Road, Varthur, Bengaluru' });
  const nisha = addUser({ role: 'member', name: 'Nisha Verma', email: 'nisha@demo.in', phone: '+91 98450 77310', member_code: 'OB-7731', diet: 'veg',
    conditions: ['PCOS'], allergies: 'none', category: 'PCOS & Weight', plan_model: 'hybrid', dietician_id: kavya, address: 'Hope Farm Junction, Whitefield, Bengaluru' });

  const t = today();
  // Rahul's dietician approved a cholesterol dish + a blocked one
  db.prepare('INSERT INTO member_item_rules VALUES(?,?,?,?)').run(rahul, item('Oats Rajma Bowl'), 1, priya);
  db.prepare('INSERT INTO member_item_rules VALUES(?,?,?,?)').run(rahul, item('Methi Paneer Bhurji + Millet Roti'), 1, priya);

  const b1 = Number(db.prepare(`INSERT INTO batches(code,item_id,date,chef,lot,status,weight_g,core_temp,qa_by,qa_at,video,started_at)
    VALUES('B-1219-03',?,?,'Chef Ravi','L-8841','packed',482,88,?,?, 'B-1219-03.mp4', ?)`).run(item('Foxtail Millet Khichdi Box'), t, anil, `${t} 08:50:00`, `${t} 06:52:00`).lastInsertRowid);
  const b2 = Number(db.prepare(`INSERT INTO batches(code,item_id,date,chef,lot,status,weight_g,core_temp,qa_by,qa_at,video,started_at)
    VALUES('B-1219-04',?,?,'Chef Meera','L-8856','packed',455,82,?,?, 'B-1219-04.mp4', ?)`).run(item('Quinoa Chickpea Bowl'), t, anil, `${t} 09:05:00`, `${t} 07:20:00`).lastInsertRowid);

  const o = db.prepare(`INSERT INTO orders(code,member_id,item_id,date,box_code,status,batch_id,source,status_at) VALUES(?,?,?,?,?,?,?,?,?)`);
  const o1 = Number(o.run('ORD-1042', rahul, item('Foxtail Millet Khichdi Box'), t, 'OB-2471-A', 'dispatched', b1, 'dietician', `${t} 10:05:00`).lastInsertRowid);
  const o2 = Number(o.run('ORD-1043', sneha, item('Quinoa Chickpea Bowl'), t, 'OB-3318-A', 'packed', b2, 'member', `${t} 09:42:00`).lastInsertRowid);
  db.prepare(`INSERT INTO scans(order_id,scanned,stage,result,by_user,at) VALUES(?,?,?,?,?,?)`).run(o1, 'OB-2471-A', 'dispatch', 'match', anil, `${t} 10:05:00`);
  db.prepare(`INSERT INTO scans(order_id,scanned,stage,result,by_user,at) VALUES(?,?,?,?,?,?)`).run(o2, 'OB-2471-B', 'pack', 'mismatch', anil, `${t} 09:40:00`);
  db.prepare(`INSERT INTO scans(order_id,scanned,stage,result,by_user,at) VALUES(?,?,?,?,?,?)`).run(o2, 'OB-3318-A', 'pack', 'match', anil, `${t} 09:41:00`);
  // more of today's work for the kitchen: one box waiting to be packed, two still to cook
  o.run('ORD-1060', meera, item('Foxtail Millet Khichdi Box'), t, 'OB-6604-A', 'qa_passed', b1, 'dietician', `${t} 08:50:00`);
  db.prepare("UPDATE batches SET status='qa_passed' WHERE id=?").run(b1);
  o.run('ORD-1061', arjun, item('Grilled Salmon Oat Bowl'), t, 'OB-5520-A', 'placed', null, 'member', `${t} 05:30:00`);
  o.run('ORD-1062', nisha, item('Quinoa Chickpea Bowl'), t, 'OB-7731-A', 'qa_passed', b2, 'dietician', `${t} 09:05:00`);
  db.prepare("UPDATE batches SET status='qa_passed' WHERE id=?").run(b2);
  const rot = ['Moong Dal Chilla + Mint Chutney', 'Oats Rajma Bowl', 'Methi Paneer Bhurji + Millet Roti', 'Foxtail Millet Khichdi Box'];
  const svc = [1, 2, 3, 4].map((i) => addDays(t, i));
  for (let i = 1; i <= 4; i++) o.run(`ORD-${1043 + i * 2}`, rahul, item(rot[i - 1]), svc[i - 1], `OB-2471-${i % 2 ? 'B' : 'A'}`, 'placed', null, 'dietician', null);
  // past delivered orders for history
  for (let i = 1; i <= 3; i++) o.run(`ORD-10${30 + i}`, rahul, item(rot[i]), addDays(t, -i), `OB-2471-${i % 2 ? 'B' : 'A'}`, 'delivered', null, 'dietician', `${addDays(t, -i)} 12:41:00`);

  const m = db.prepare('INSERT INTO metrics(member_id,name,value,unit,date,entered_by) VALUES(?,?,?,?,?,?)');
  const hb = [7.4, 7.3, 7.2, 7.0, 6.9, 6.8], fbs = [146, 140, 133, 125, 118, 112], ldl = [140, 136, 131, 126, 121, 118];
  hb.forEach((v, i) => { const d = addDays(t, -30 * (5 - i) - 7); m.run(rahul, 'HbA1c', v, '%', d, priya); m.run(rahul, 'Fasting Sugar', fbs[i], 'mg/dL', d, priya); m.run(rahul, 'LDL', ldl[i], 'mg/dL', d, priya); });
  [3.8, 3.4, 3.1].forEach((v, i) => m.run(sneha, 'Weight-to-target (kg)', v, 'kg', addDays(t, -30 * (2 - i) - 3), kavya));

  const up = path.join(process.env.OB_MEDIA || path.join(__dirname, 'media'), 'uploads');
  fs.mkdirSync(up, { recursive: true });
  const rep = db.prepare(`INSERT INTO lab_reports(member_id,filename,stored,mime,size,report_type,report_date,reviewed_by,reviewed_at) VALUES(?,?,?,?,?,?,?,?,?)`);
  [['HbA1c + Lipid Profile', -7], ['Thyroid Panel (TSH)', -45]].forEach(([n, d]) => {
    const buf = minimalPdf(`Sample lab report - ${n} - Rahul Kumar`); const stored = crypto.randomUUID() + '.pdf';
    fs.writeFileSync(path.join(up, stored), buf);
    rep.run(rahul, n.replace(/\W+/g, '_') + '.pdf', stored, 'application/pdf', buf.length, n, addDays(t, d), priya, addDays(t, d + 1));
  });

  db.prepare('INSERT INTO recommendations(member_id,dietician_id,body,created_at) VALUES(?,?,?,?)').run(rahul, priya,
    'Great progress — HbA1c down to 6.8%. Adding ragi breakfast Mon/Wed/Fri and reducing rice at dinner. Keep a 20-min walk after lunch.', `${addDays(t, -6)} 18:00:00`);
  const msg = db.prepare('INSERT INTO messages(member_id,sender_id,body,created_at) VALUES(?,?,?,?)');
  msg.run(rahul, priya, 'Hi Rahul! I reviewed your latest report. HbA1c is down to 6.8% 🎉', `${addDays(t, -6)} 17:55:00`);
  msg.run(rahul, rahul, "That's great! Can I swap Friday lunch to paneer?", `${addDays(t, -6)} 18:10:00`);
  msg.run(rahul, priya, 'Yes – Methi Paneer Bhurji is approved for you ✅', `${addDays(t, -6)} 18:12:00`);

  // delivery partners; Rahul's box is on the road with Suresh (OTP shared with Rahul only)
  const suresh = addUser({ role: 'driver', name: 'Suresh Yadav', email: 'driver@officebox.in', phone: '+91 99999 12345' });
  addUser({ role: 'driver', name: 'Imran Khan', email: 'driver2@officebox.in', phone: '+91 99999 67890' });
  db.prepare("UPDATE orders SET driver_id=?, otp='4821' WHERE code='ORD-1042'").run(suresh);
  db.prepare('INSERT INTO driver_locations VALUES(?,?,?,?)').run(suresh, KITCHEN.lat, KITCHEN.lng, `${t} 10:20:00`);

  // paid subscriptions (demo payments) and pay-per-meal orders
  const pay = db.prepare(`INSERT INTO payments(member_id,purpose,ref_id,description,amount,status,provider,provider_order_id,provider_payment_id,method,created_at,paid_at)
    VALUES(?,?,?,?,?,'paid','demo',?,?,?,?,?)`);
  const sub = db.prepare("INSERT INTO subscriptions(member_id,model,amount,start_date,end_date,status,payment_id) VALUES(?,?,?,?,?,'active',?)");
  [[rahul, 'dietician', -12], [meera, 'dietician', -5], [nisha, 'hybrid', -3]].forEach(([mid, model, off], i) => {
    const amt = Number(getSetting(model === 'hybrid' ? 'price_hybrid_month' : 'price_dietician_month'));
    const start = addDays(t, off);
    const p = Number(pay.run(mid, 'subscription', null, `${model === 'hybrid' ? 'Hybrid' : 'Dietician Monthly'} plan · 1 month`, amt, `order_demo${i}`, `pay_demo${i}`, 'upi', `${start} 09:00:00`, `${start} 09:01:00`).lastInsertRowid);
    const s = Number(sub.run(mid, model, amt, start, addDays(start, 30), p).lastInsertRowid);
    db.prepare('UPDATE payments SET ref_id=? WHERE id=?').run(s, p);
  });
  for (const code of ['ORD-1043', 'ORD-1061']) {
    const ord = db.prepare('SELECT o.id, o.member_id, i.name, i.price FROM orders o JOIN menu_items i ON i.id=o.item_id WHERE code=?').get(code);
    const p = Number(pay.run(ord.member_id, 'order', ord.id, `${ord.name} · ${code}`, ord.price, `order_${code}`, `pay_${code}`, 'card', `${t} 05:00:00`, `${t} 05:01:00`).lastInsertRowid);
    db.prepare('UPDATE orders SET payment_id=? WHERE id=?').run(p, ord.id);
  }
}

module.exports = { db, init, today, addDays, hashPassword, verifyPassword, addUser, getSetting, CATEGORIES, CONDITIONS, categoryFor, KITCHEN };
