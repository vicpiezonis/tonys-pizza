import { CATERING, RULES, findItem } from './catalog.js';

// Settings that change per site go in wrangler.jsonc "vars". Keys go in Cloudflare secrets:
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ADMIN_PASSWORD,
//   RESEND_API_KEY (email), TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (texts)

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const money = c => '$' + (c / 100).toFixed(2);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUSES = ['request', 'awaiting_payment', 'paid', 'confirmed', 'out_for_delivery', 'delivered', 'cancelled'];
const LABEL = { request: 'New request (not paid)', awaiting_payment: 'Awaiting payment', paid: 'Paid: new', confirmed: 'Confirmed', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === '/api/catering/menu') return json({ menu: CATERING, rules: { ...RULES, paymentsOn: !!env.STRIPE_SECRET_KEY } });
      if (p === '/api/catering/order' && req.method === 'POST') return await createOrder(req, env, ctx, url);
      if (p === '/api/catering/status') return await orderStatus(url, env);
      if (p === '/api/stripe/webhook' && req.method === 'POST') return await stripeWebhook(req, env, ctx);
      if (p === '/admin' || p.startsWith('/admin/')) return await admin(req, env, url);
    } catch (e) {
      return json({ error: 'Something went wrong. Please call 352-589-9001.' }, 500);
    }
    return env.ASSETS.fetch(req);
  },
};

// ---------- pricing ----------
function priceCart(lines) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('Your order is empty.');
  if (lines.length > 40) throw new Error('Too many lines.');
  const out = [];
  let subtotal = 0;
  for (const l of lines) {
    const it = findItem(String(l.id));
    if (!it) throw new Error('Unknown item.');
    const qty = Math.floor(Number(l.qty));
    if (!(qty >= 1 && qty <= 50)) throw new Error('Quantities must be 1 to 50.');
    let size = null, unit;
    if (it.kind === 'tray') {
      size = l.size === 'full' ? 'full' : 'half';
      unit = it[size];
    } else unit = it.price;
    let choice = null;
    if (it.choice) {
      choice = it.choice.includes(l.choice) ? l.choice : it.choice[0];
    }
    const name = it.name + (size ? ` (${size} tray)` : '') + (choice ? ` · ${choice}` : '');
    out.push({ id: it.id, name, qty, unit, line: unit * qty });
    subtotal += unit * qty;
  }
  if (subtotal < RULES.minimumOrder) throw new Error(`Catering orders have a ${money(RULES.minimumOrder)} minimum.`);
  const delivery = RULES.deliveryFee;
  const tax = Math.round((subtotal + delivery) * RULES.taxRate);
  return { items: out, subtotal, delivery, tax, total: subtotal + delivery + tax };
}

function localParts(date, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  return o;
}
// minutes between now and the event, treating the event as Eastern local time
function minutesUntil(dateStr, timeStr) {
  const now = localParts(new Date(), RULES.timeZone);
  const nowMs = Date.UTC(+now.year, +now.month - 1, +now.day, +now.hour, +now.minute);
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return (Date.UTC(y, m - 1, d, hh, mm) - nowMs) / 60000;
}
function checkWhen(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) throw new Error('Choose a delivery date and time.');
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const win = RULES.hours[dow];
  if (!win) throw new Error('We don\'t deliver catering on that day. Please pick another date.');
  if (time < win[0] || time > win[1]) throw new Error(`Delivery times that day are ${win[0]} to ${win[1]}.`);
  if (minutesUntil(date, time) < RULES.minNoticeHours * 60) throw new Error(`Catering needs at least ${RULES.minNoticeHours} hours notice.`);
}

// ---------- create order ----------
async function createOrder(req, env, ctx, url) {
  const b = await req.json().catch(() => null);
  if (!b) return json({ error: 'Bad request.' }, 400);
  const c = b.customer || {};
  const need = ['name', 'email', 'phone', 'address', 'city', 'zip'];
  for (const k of need) if (!String(c[k] || '').trim()) return json({ error: 'Please fill in all contact and delivery fields.' }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) return json({ error: 'Please enter a valid email.' }, 400);
  let priced;
  try { checkWhen(b.date, b.time); priced = priceCart(b.items); } catch (e) { return json({ error: e.message }, 400); }

  const id = 'TC-' + Date.now().toString(36).toUpperCase() + '-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 4).toUpperCase();
  const now = new Date().toISOString();
  const clip = (s, n) => String(s || '').trim().slice(0, n);
  const order = {
    id, created_at: now, status: env.STRIPE_SECRET_KEY ? 'awaiting_payment' : 'request', paid: 0,
    customer_name: clip(c.name, 100), company: clip(c.company, 100), email: clip(c.email, 150), phone: clip(c.phone, 30),
    address: clip(c.address, 200), city: clip(c.city, 80), zip: clip(c.zip, 10), event_date: b.date, event_time: b.time,
    headcount: Math.max(0, Math.min(2000, Math.floor(Number(b.headcount) || 0))), notes: clip(b.notes, 1000),
    items_json: JSON.stringify(priced.items), subtotal: priced.subtotal, delivery_fee: priced.delivery, tax: priced.tax, total: priced.total,
  };
  await env.DB.prepare(`INSERT INTO orders (id,created_at,status,paid,customer_name,company,email,phone,address,city,zip,event_date,event_time,headcount,notes,items_json,subtotal,delivery_fee,tax,total,updated_at)
    VALUES (?1,?2,?3,0,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?2)`)
    .bind(order.id, now, order.status, order.customer_name, order.company, order.email, order.phone, order.address, order.city, order.zip,
      order.event_date, order.event_time, order.headcount, order.notes, order.items_json, order.subtotal, order.delivery_fee, order.tax, order.total).run();

  if (!env.STRIPE_SECRET_KEY) {
    ctx.waitUntil(notify(env, order, url.origin));
    return json({ ok: true, id, mode: 'request', notify: env.FORMSPREE_URL ? { url: env.FORMSPREE_URL, data: formspreePayload(order, url.origin, 'NOT PAID: call the customer to confirm and take payment') } : null });
  }

  // Stripe Checkout
  const f = new URLSearchParams();
  f.set('mode', 'payment');
  f.set('success_url', `${url.origin}/catering.html?order=${id}&paid=1`);
  f.set('cancel_url', `${url.origin}/catering.html?order=${id}&cancelled=1`);
  f.set('customer_email', order.email);
  f.set('client_reference_id', id);
  f.set('metadata[order_id]', id);
  f.set('payment_intent_data[metadata][order_id]', id);
  f.set('payment_intent_data[description]', `Tony's catering ${id} for ${order.event_date} ${order.event_time}`);
  let i = 0;
  const add = (name, unit, qty) => {
    f.set(`line_items[${i}][price_data][currency]`, 'usd');
    f.set(`line_items[${i}][price_data][product_data][name]`, name);
    f.set(`line_items[${i}][price_data][unit_amount]`, String(unit));
    f.set(`line_items[${i}][quantity]`, String(qty));
    i++;
  };
  for (const it of priced.items) add(it.name, it.unit, it.qty);
  if (priced.delivery) add('Delivery', priced.delivery, 1);
  if (priced.tax) add(`Sales tax (${(RULES.taxRate * 100).toFixed(1)}%)`, priced.tax, 1);
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', body: f,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
  });
  const s = await r.json();
  if (!r.ok) return json({ error: 'Payment could not start. Please call 352-589-9001.' }, 502);
  await env.DB.prepare('UPDATE orders SET stripe_session=?1 WHERE id=?2').bind(s.id, id).run();
  return json({ ok: true, id, mode: 'pay', url: s.url, notify: env.FORMSPREE_URL ? { url: env.FORMSPREE_URL, data: formspreePayload(order, url.origin, 'Customer sent to online payment: check the dashboard to see if it was paid') } : null });
}

async function orderStatus(url, env) {
  const id = url.searchParams.get('order') || '';
  const o = await env.DB.prepare('SELECT id,status,paid,event_date,event_time,total FROM orders WHERE id=?1').bind(id).first();
  return o ? json(o) : json({ error: 'not found' }, 404);
}

// ---------- Stripe webhook ----------
async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function stripeWebhook(req, env, ctx) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'not configured' }, 400);
  const body = await req.text();
  const header = req.headers.get('stripe-signature') || '';
  const parts = Object.fromEntries(header.split(',').map(x => x.split('=')).filter(x => x.length === 2).map(([k, v]) => [k, v]));
  const sigs = header.split(',').filter(x => x.startsWith('v1=')).map(x => x.slice(3));
  const expected = await hmacHex(env.STRIPE_WEBHOOK_SECRET, `${parts.t}.${body}`);
  if (!parts.t || !sigs.includes(expected) || Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return json({ error: 'bad signature' }, 400);
  const ev = JSON.parse(body);
  if (ev.type === 'checkout.session.completed' && ev.data.object.payment_status === 'paid') {
    const id = ev.data.object.metadata?.order_id;
    const o = await env.DB.prepare('SELECT * FROM orders WHERE id=?1').bind(id).first();
    if (o && !o.paid) {
      await env.DB.prepare("UPDATE orders SET paid=1, status='paid', updated_at=?2 WHERE id=?1").bind(id, new Date().toISOString()).run();
      ctx.waitUntil(notify(env, { ...o, paid: 1, status: 'paid' }, new URL(req.url).origin));
    }
  }
  return json({ received: true });
}


function formspreePayload(o, origin, payNote) {
  const items = JSON.parse(o.items_json);
  return {
    _subject: `NEW Tony's catering order ${o.id}: ${o.event_date} at ${o.event_time}`,
    email: o.email,
    'Order number': o.id,
    'Payment': payNote,
    'Delivery date': o.event_date,
    'Delivery time': o.event_time,
    'Customer': o.customer_name + (o.company ? ` (${o.company})` : ''),
    'Phone': o.phone,
    'Delivery address': `${o.address}, ${o.city} ${o.zip}`,
    'Headcount': o.headcount || '',
    'Items': items.map(i => `${i.qty} x ${i.name} = ${money(i.line)}`).join('\n'),
    'Food': money(o.subtotal), 'Delivery fee': money(o.delivery_fee), 'Sales tax': money(o.tax), 'TOTAL': money(o.total),
    'Notes': o.notes || '',
    'Dashboard': `${origin}/admin`,
  };
}

// ---------- notifications ----------
function orderText(o) {
  const items = JSON.parse(o.items_json);
  return [
    `${o.paid ? 'PAID' : 'NEW REQUEST (not paid yet)'} catering order ${o.id}`,
    `Delivery: ${o.event_date} at ${o.event_time}${o.headcount ? ` · ${o.headcount} people` : ''}`,
    `${o.customer_name}${o.company ? ', ' + o.company : ''} · ${o.phone} · ${o.email}`,
    `${o.address}, ${o.city} ${o.zip}`,
    '',
    ...items.map(i => `${i.qty} × ${i.name}  ${money(i.line)}`),
    '',
    `Subtotal ${money(o.subtotal)} · Delivery ${money(o.delivery_fee)} · Tax ${money(o.tax)} · TOTAL ${money(o.total)}`,
    o.notes ? `Notes: ${o.notes}` : '',
  ].filter(x => x !== null).join('\n');
}
async function notify(env, o, origin) {
  const text = orderText(o);
  const jobs = [];
  if (env.RESEND_API_KEY && env.NOTIFY_EMAIL) {
    const send = (to, subject, body) => fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.FROM_EMAIL || 'Tony\'s Catering <onboarding@resend.dev>', to, subject, text: body }),
    });
    jobs.push(send(env.NOTIFY_EMAIL, `${o.paid ? 'Paid' : 'New'} catering order ${o.id}: ${o.event_date} ${o.event_time}`, `${text}\n\nOpen the dashboard: ${origin}/admin`));
    jobs.push(send(o.email, `Your Tony's catering order ${o.id}`,
      `Thank you, ${o.customer_name}!\n\n${o.paid ? 'Your payment was received and your order is in.' : 'We received your catering request. We\'ll call you to confirm.'}\n\n${text.split('\n').slice(1).join('\n')}\n\nQuestions? Call Tony's at 352-589-9001.`));
  }
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM && env.NOTIFY_PHONE) {
    const sms = `Tony's catering ${o.paid ? 'PAID' : 'request'} ${o.id}: ${o.event_date} ${o.event_time}, ${o.customer_name} ${o.phone}, total ${money(o.total)}. ${origin}/admin`;
    const f = new URLSearchParams({ To: env.NOTIFY_PHONE, From: env.TWILIO_FROM, Body: sms });
    jobs.push(fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST', body: f, headers: { Authorization: 'Basic ' + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`) },
    }));
  }
  await Promise.allSettled(jobs);
}

// ---------- admin dashboard ----------
function authed(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const h = req.headers.get('authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  const [, pass] = atob(h.slice(6)).split(':');
  return pass === env.ADMIN_PASSWORD;
}
async function admin(req, env, url) {
  if (!env.ADMIN_PASSWORD) return new Response('The dashboard is not set up yet: add an ADMIN_PASSWORD secret in Cloudflare.', { status: 503 });
  if (!authed(req, env)) return new Response('Sign in required', { status: 401, headers: { 'www-authenticate': 'Basic realm="Tony\'s catering"' } });
  if (req.method === 'POST' && url.pathname === '/admin/status') {
    const f = await req.formData();
    const id = String(f.get('id')), st = String(f.get('status'));
    if (STATUSES.includes(st)) await env.DB.prepare('UPDATE orders SET status=?2, updated_at=?3 WHERE id=?1').bind(id, st, new Date().toISOString()).run();
    return Response.redirect(url.origin + '/admin' + (f.get('back') ? '?' + f.get('back') : ''), 303);
  }
  const show = url.searchParams.get('show') || 'upcoming';
  const today = localParts(new Date(), RULES.timeZone);
  const todayStr = `${today.year}-${today.month}-${today.day}`;
  const q = show === 'all'
    ? env.DB.prepare('SELECT * FROM orders ORDER BY event_date DESC, event_time DESC LIMIT 300')
    : env.DB.prepare("SELECT * FROM orders WHERE event_date >= ?1 AND status NOT IN ('cancelled','delivered') ORDER BY event_date, event_time").bind(todayStr);
  const { results } = await q.all();
  const rows = results.map(o => {
    const items = JSON.parse(o.items_json);
    const opts = STATUSES.map(s => `<option value="${s}"${s === o.status ? ' selected' : ''}>${LABEL[s]}</option>`).join('');
    return `<article class="o s-${o.status}">
      <header><div><b>${esc(o.event_date)} · ${esc(o.event_time)}</b><span class="id">${esc(o.id)}</span></div>
        <div class="tot">${money(o.total)} <span class="pill">${o.paid ? 'Paid' : 'Not paid'}</span></div></header>
      <p><b>${esc(o.customer_name)}</b>${o.company ? ' · ' + esc(o.company) : ''} · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a> · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
      <p>${esc(o.address)}, ${esc(o.city)} ${esc(o.zip)}${o.headcount ? ` · ${o.headcount} people` : ''}</p>
      <ul>${items.map(i => `<li>${i.qty} × ${esc(i.name)} <span>${money(i.line)}</span></li>`).join('')}</ul>
      ${o.notes ? `<p class="notes">Notes: ${esc(o.notes)}</p>` : ''}
      <form method="post" action="/admin/status"><input type="hidden" name="id" value="${esc(o.id)}"><input type="hidden" name="back" value="show=${esc(show)}">
        <select name="status">${opts}</select><button>Update</button></form>
    </article>`;
  }).join('') || '<p class="empty">No orders here yet.</p>';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Catering orders · Tony's</title><style>
body{margin:0;font-family:system-ui,sans-serif;background:#fbf6ec;color:#231b17}
.top{background:#c8302e;color:#fff;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.top h1{margin:0;font-size:22px}.top a{color:#fff;font-weight:600;margin-left:14px}
main{max-width:900px;margin:0 auto;padding:20px}
.o{background:#fff;border:1px solid #e8dfd0;border-left:6px solid #c8302e;border-radius:12px;padding:16px 18px;margin-bottom:14px}
.o header{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.o header b{font-size:18px}
.id{display:block;font-size:12px;color:#6b5f57}.tot{font-size:20px;font-weight:700}
.pill{font-size:12px;background:#f3ebdc;border-radius:99px;padding:3px 9px;vertical-align:middle}
.s-paid,.s-request{border-left-color:#e0a100}.s-confirmed{border-left-color:#2e7d32}.s-out_for_delivery{border-left-color:#1565c0}.s-delivered,.s-cancelled{opacity:.6;border-left-color:#999}
ul{padding-left:18px}li span{color:#6b5f57}.notes{background:#fff7e0;padding:8px;border-radius:8px}
form{display:flex;gap:8px}select,button{font-size:15px;padding:8px;border-radius:8px;border:1px solid #ccc}button{background:#231b17;color:#fff;border:0;padding:8px 16px}
.empty{color:#6b5f57}</style></head><body>
<div class="top"><h1>Tony's catering orders</h1><nav><a href="/admin">Upcoming</a><a href="/admin?show=all">All orders</a></nav></div>
<main>${rows}</main></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
