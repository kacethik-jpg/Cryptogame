// Кротомайнер — бот и сервер игры на Cloudflare Workers + D1.
// Что делает:
//  • /bot        — вебхук Telegram: /start (с реферальной ссылкой), кнопка «Играть», ответ на оплату Stars
//  • /api/sync   — сохранение игры с проверкой подписи Telegram и защитой от накрутки, друзья, лиги
//  • /setup      — один раз включает вебхук и кнопку меню (открыть в браузере с ?key=WEBHOOK_SECRET)
//  • cron        — каждые 10 минут пишет игрокам напоминания на их языке
import { MSG } from './messages.js';

// ---- экономика (те же числа, что в игре) ----
const PROFIT_UP = 1.16, COST_UP = 1.45;
const CARDS = { pick:[100,12], helm:[250,13.5], jack:[1000,15], drill:[5000,18], exc:[25000,21], tbm:[2e5,27], nuke:[2e10,72],
  cous:[150,12.75], boss:[800,14.25], geo:[3000,16.5], blast:[2e4,19.5], union:[15e4,25.5], suit:[5e8,51],
  cart:[500,13.5], rail:[2500,15.75], vent:[1e4,18], lift:[6e4,22.5], plant:[5e5,28.5], turb:[3e9,60],
  gpu:[2000,15], pool:[15e3,18.75], cold:[8e4,22.5], list:[1e6,33], dao:[5e6,39], res:[1e8,45] };
// бонусы наборов минералов (как SETS в игре): 0–4 первая волна, 5–9 вторая
const SET_BONUS = [2, 3, 4, 5, 6, 2, 3, 4, 5, 6];
const LAYERS = [0, 2500, 15e3, 15e4, 15e5, 2e7, 15e7, 7e8, 25e8, 6e9, 4e10, 3e11, 3e12, 25e12, 8e13];
const BOOST_COST = { mt: l => 5000 * 2.5 ** (l - 1), el: l => 3000 * 2.2 ** l, rs: l => 2e4 * 4 ** l, night: l => 1e6 * 10 ** l };
const BOOST_START = { mt: 1, el: 0, rs: 0, night: 0 };
const TASK_REWARD = { wallet: 2500, deep: 1e6, deep2: 3e8 };
const REF_BONUS = 5000, REF_PREMIUM = 25000;
// магазин за Telegram Stars — цены как в игре (SHOP, PACKS, SKINP в index.html)
// ms — на сколько действует, perm — навсегда, h/min — монеты: столько часов прибыли, но не меньше min
// облики крота (как SKINS в игре): вид бонуса, величина, s — за Stars / a — за рекламу, цена в Stars или число роликов
// виды: pph — % к прибыли, tap — к силе тапа, en — % к запасу энергии, rs — к восстановлению, off — часы офлайна, gem — % к шансу минерала
const SKIN = {
  zombie: ['pph', 2, 'a', 10], cowboy: ['tap', 1, 'a', 25], snow: ['off', 1, 'a', 50], panda: ['pph', 4, 'a', 100],
  gold: ['pph', 5, 's', 199], neon: ['tap', 2, 's', 199], lava: ['rs', 1, 's', 199], ice: ['off', 2, 's', 199],
  santa: ['pph', 7, 's', 249], pirate: ['gem', 50, 's', 299], ninja: ['tap', 3, 's', 299], viking: ['en', 50, 's', 299],
  astro: ['off', 4, 's', 349], cyber: ['rs', 2, 's', 349], robot: ['pph', 10, 's', 449], king: ['pph', 15, 's', 599]
};
// всё, кроме монет, — навсегда (perm)
const SHOP = {
  turbo: { stars: 499, perm: 1 }, inf: { stars: 349, perm: 1 }, night: { stars: 249, perm: 1 }, gold: { stars: 299, perm: 1 },
  pack1: { stars: 25, h: 4, min: 2.5e4 }, pack2: { stars: 100, h: 20, min: 1.5e5 }, pack3: { stars: 400, h: 100, min: 1e6 }
};
for (const k in SKIN) if (SKIN[k][2] === 's') SHOP['sk_' + k] = { stars: SKIN[k][3], perm: 1 };
// облики игрока: за Stars — по покупкам на сервере, за рекламу — если досмотрено достаточно роликов
function skinsOf(perks, s, ads) {
  const out = [];
  for (const k in SKIN) { const [, , way, n] = SKIN[k]; if (way === 's' ? perks['sk_' + k] : s && s.askin && s.askin[k] && ads >= n) out.push(k); }
  return out;
}
const skinSum = (list, kind) => list.reduce((a, k) => a + (SKIN[k][0] === kind ? SKIN[k][1] : 0), 0);
const parsePerks = v => { try { const o = JSON.parse(v || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
const clip = (v, n) => [...String(v || '').trim()].slice(0, n).join('');

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    try {
      if (url.pathname === '/bot' && req.method === 'POST') return await onUpdate(req, env);
      if (url.pathname === '/api/sync' && req.method === 'POST') return await onSync(req, env);
      if (url.pathname === '/api/invoice' && req.method === 'POST') return await onInvoice(req, env);
      if (url.pathname === '/ads') return await onAd(url, env);
      if (url.pathname === '/refund') return await onRefund(url, env);
      if (url.pathname === '/setup') return await onSetup(url, env);
      return new Response('Krot bot is running', { headers: CORS });
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(remind(env));
  }
};

// ---------- Telegram ----------
async function tg(env, method, body) {
  // TG_API нужен только для проверки на своём компьютере; в работе не задаётся
  const r = await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return r.json();
}
const pickLang = c => { c = String(c || 'en').toLowerCase().split(/[-_]/)[0]; return MSG[c] ? c : 'en'; };
// тексты бота: если задан BOT_LANG (например en) — всем на этом языке, иначе на языке игрока
const msgFor = (env, lang) => MSG[env.BOT_LANG] || MSG[lang] || MSG.en;
const playButton = (env, L) => ({ inline_keyboard: [[{ text: L.btn, web_app: { url: env.GAME_URL } }]] });

async function onSetup(url, env) {
  if (url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('wrong key', { status: 403 });
  const webhook = await tg(env, 'setWebhook', { url: `${url.origin}/bot`, secret_token: env.WEBHOOK_SECRET, allowed_updates: ['message', 'pre_checkout_query'] });
  const menu = await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: MSG.en.btn, web_app: { url: env.GAME_URL } } });
  const commands = await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Play' }, { command: 'paysupport', description: 'Payment support' }] });
  return json({ webhook, menu, commands });
}

async function onUpdate(req, env) {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
  const u = await req.json();
  // оплата Stars, шаг 1: Telegram спрашивает, можно ли продать. Ответить нужно за 10 секунд
  if (u.pre_checkout_query) {
    const q = u.pre_checkout_query, [item, , uid] = String(q.invoice_payload || '').split('|'), it = SHOP[item];
    let ok = !!it && q.currency === 'XTR' && q.total_amount === it.stars && Number(uid) === q.from.id;
    if (ok && it.perm) {
      const row = await env.DB.prepare('SELECT perks FROM users WHERE id=?').bind(q.from.id).first();
      if (row && parsePerks(row.perks)[item]) ok = false;
    }
    await tg(env, 'answerPreCheckoutQuery', ok ? { pre_checkout_query_id: q.id, ok: true }
      : { pre_checkout_query_id: q.id, ok: false, error_message: 'This item is not available. Please reopen the game.' });
    return new Response('ok');
  }
  const m = u.message;
  // оплата Stars, шаг 2: деньги пришли — выдаём покупку
  if (m && m.successful_payment) { await onPaid(env, m); return new Response('ok'); }
  if (m && m.chat && m.chat.type === 'private' && typeof m.text === 'string' && m.text.startsWith('/paysupport')) {
    const row = await env.DB.prepare('SELECT lang FROM users WHERE id=?').bind(m.from.id).first();
    const L = msgFor(env, (row && row.lang) || pickLang(m.from.language_code));
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: L.support.replace('{contact}', env.SUPPORT || '—') });
    return new Response('ok');
  }
  if (m && m.chat && m.chat.type === 'private' && typeof m.text === 'string' && env.ADMIN_ID && m.from.id === Number(env.ADMIN_ID) && /^\/(pays|refund)\b/.test(m.text)) {
    await adminCommand(env, m); return new Response('ok');
  }
  // поддержка: обычный текст игрока пересылаем разработчику (ADMIN_ID).
  // Разработчик отвечает «ответом» на это сообщение — бот отправит ответ игроку
  if (m && m.chat && m.chat.type === 'private' && typeof m.text === 'string' && !m.text.startsWith('/') && env.ADMIN_ID) {
    const admin = Number(env.ADMIN_ID);
    if (m.from.id === admin) {
      const r = m.reply_to_message, to = r && /#u(\d+)/.exec(r.text || '');
      if (to) {
        const res = await tg(env, 'sendMessage', { chat_id: Number(to[1]), text: m.text });
        await tg(env, 'setMessageReaction', { chat_id: admin, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: res.ok ? '👍' : '👎' }] });
      }
      return new Response('ok');
    }
    const f = m.from, who = [f.first_name, f.last_name].filter(Boolean).join(' ') + (f.username ? ' @' + f.username : '');
    const sent = await tg(env, 'sendMessage', { chat_id: admin, text: `💬 ${who} #u${f.id}\n\n${m.text.slice(0, 3500)}\n\n↩️ Reply to this message to answer.` });
    // игроку — отметка, что сообщение ушло
    if (sent.ok) await tg(env, 'setMessageReaction', { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '👌' }] });
    return new Response('ok');
  }
  if (m && m.chat && m.chat.type === 'private' && typeof m.text === 'string' && m.text.startsWith('/start')) {
    const from = m.from, payload = m.text.split(' ')[1] || '';
    await ensureUser(env, from, payload);
    await env.DB.prepare('UPDATE users SET chat_ok=1, blocked=0 WHERE id=?').bind(from.id).run();
    const row = await env.DB.prepare('SELECT lang FROM users WHERE id=?').bind(from.id).first();
    const L = msgFor(env, (row && row.lang) || pickLang(from.language_code));
    await tg(env, 'sendMessage', { chat_id: m.chat.id, text: L.welcome.replace('{name}', from.first_name || ''), reply_markup: playButton(env, L) });
    await tg(env, 'setChatMenuButton', { chat_id: m.chat.id, menu_button: { type: 'web_app', text: L.btn, web_app: { url: env.GAME_URL } } });
  }
  return new Response('ok');
}

// новый игрок; payload вида ref_12345 — кто пригласил
async function ensureUser(env, u, payload) {
  const m = /^ref_(\d+)$/.exec(payload || '');
  let refId = m ? Number(m[1]) : null;
  if (refId === u.id) refId = null;
  if (refId && !(await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(refId).first())) refId = null;
  const r = await env.DB.prepare('INSERT OR IGNORE INTO users (id,name,lang,premium,ref_by,created_at,pending) VALUES (?,?,?,?,?,?,?)')
    .bind(u.id, String(u.first_name || '').slice(0, 40), pickLang(u.language_code), u.is_premium ? 1 : 0, refId, Date.now(), refId ? REF_BONUS : 0).run();
  if (r.meta.changes && refId) {
    await env.DB.prepare('UPDATE users SET pending=pending+? WHERE id=?').bind(u.is_premium ? REF_PREMIUM : REF_BONUS, refId).run();
  }
}

// проверка подписи initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
async function checkInit(initData, token) {
  if (!initData) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const k1 = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secret = await crypto.subtle.sign('HMAC', k1, enc.encode(token));
  const k2 = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k2, enc.encode(dcs)));
  const hex = [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== hash) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date') || 0) > 2 * 86400) return null;
  const user = JSON.parse(p.get('user') || 'null');
  return user ? { user, start: p.get('start_param') || '' } : null;
}

// ---------- магазин за Stars ----------
// игра просит счёт: сумму монет считаем на сервере, от прибыли, которую знает сервер
async function onInvoice(req, env) {
  const auth = await checkInit(req.headers.get('X-Init-Data'), env.BOT_TOKEN);
  if (!auth) return json({ error: 'auth' }, 401);
  const body = await req.json(), item = String(body.item || ''), it = SHOP[item];
  if (!it) return json({ error: 'item' }, 400);
  let row = await env.DB.prepare('SELECT pph, perks FROM users WHERE id=?').bind(auth.user.id).first();
  if (!row) { await ensureUser(env, auth.user, auth.start); row = { pph: 0, perks: '{}' }; }
  if (it.perm && parsePerks(row.perks)[item]) return json({ error: 'owned' }, 409);
  const amount = it.h ? Math.round(Math.max(it.min, (row.pph || 0) * it.h)) : 0;
  let nf = String(amount);
  try { nf = new Intl.NumberFormat(clip(body.lang, 20) || 'en').format(amount); } catch (e) {}
  const title = clip(body.title, 32) || item;
  const description = clip(String(body.desc || '').split('{n}').join(nf), 255) || title;
  const r = await tg(env, 'createInvoiceLink', {
    title, description, payload: `${item}|${amount}|${auth.user.id}`,
    provider_token: '', currency: 'XTR', prices: [{ label: title, amount: it.stars }]
  });
  if (!r.ok) return json({ error: r.description || 'telegram' }, 502);
  return json({ link: r.result });
}

async function onPaid(env, m) {
  const p = m.successful_payment, from = m.from;
  const [item, amt] = String(p.invoice_payload || '').split('|'), it = SHOP[item];
  // один и тот же платёж не выдаём дважды
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO payments (charge_id, user_id, item, stars, amount, created_at) VALUES (?,?,?,?,?,?)')
    .bind(p.telegram_payment_charge_id, from.id, item || '?', p.total_amount | 0, Number(amt) || 0, Date.now()).run();
  if (!ins.meta.changes || !it) return;
  await ensureUser(env, from, '');
  const row = await env.DB.prepare('SELECT perks, lang FROM users WHERE id=?').bind(from.id).first();
  const perks = parsePerks(row && row.perks), now = Date.now();
  let coins = 0;
  if (it.ms) perks[item] = Math.max(now, perks[item] || 0) + it.ms;
  else if (it.perm) perks[item] = 1;
  else coins = Number(amt) || 0;
  await env.DB.prepare('UPDATE users SET perks=?, pending=pending+?, stars=stars+? WHERE id=?')
    .bind(JSON.stringify(perks), coins, p.total_amount | 0, from.id).run();
  const L = msgFor(env, (row && row.lang) || pickLang(from.language_code));
  await tg(env, 'sendMessage', { chat_id: from.id, text: L.paid, reply_markup: playButton(env, L) });
}

// возврат Stars: /refund?key=WEBHOOK_SECRET&charge=НОМЕР_ПЛАТЕЖА — возвращает звёзды и забирает покупку
// разработчику в боте: /pays — последние платежи, /refund НОМЕР — вернуть Stars
async function onRefund(url, env) {
  if (url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('wrong key', { status: 403 });
  const r = await refundCharge(env, url.searchParams.get('charge') || '');
  return json(r, r.ok ? 200 : 400);
}
async function refundCharge(env, charge) {
  const p = await env.DB.prepare('SELECT * FROM payments WHERE charge_id=?').bind(charge).first();
  if (!p) return { ok: false, error: 'payment not found' };
  if (p.refunded) return { ok: false, error: 'already refunded' };
  const r = await tg(env, 'refundStarPayment', { user_id: p.user_id, telegram_payment_charge_id: charge });
  if (!r.ok) return { ok: false, error: r.description || 'telegram error' };
  const it = SHOP[p.item] || {}, row = await env.DB.prepare('SELECT perks FROM users WHERE id=?').bind(p.user_id).first();
  const perks = parsePerks(row && row.perks);
  let coins = 0;
  if (it.ms) perks[p.item] = Math.max(0, (perks[p.item] || 0) - it.ms);
  else if (it.perm) delete perks[p.item];
  else coins = -(p.amount || 0);
  await env.DB.batch([
    env.DB.prepare('UPDATE payments SET refunded=1 WHERE charge_id=?').bind(charge),
    env.DB.prepare('UPDATE users SET perks=?, pending=pending+?, stars=stars-? WHERE id=?').bind(JSON.stringify(perks), coins, p.stars | 0, p.user_id)
  ]);
  return { ok: true, user: p.user_id, item: p.item };
}
async function adminCommand(env, m) {
  const [cmd, arg] = m.text.trim().split(/\s+/);
  let text = '';
  if (cmd.startsWith('/pays')) {
    const { results } = await env.DB.prepare('SELECT p.*, u.name FROM payments p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 15').all();
    text = results.length ? results.map(p => `${new Date(p.created_at).toISOString().slice(0, 16).replace('T', ' ')} · ${p.name || ''} #u${p.user_id} · ${p.item} · ${p.stars}⭐${p.refunded ? ' · refunded' : ''}\n/refund ${p.charge_id}`).join('\n\n') : 'No payments yet.';
  } else {
    const r = arg ? await refundCharge(env, arg) : { ok: false, error: 'usage: /refund CHARGE_ID' };
    text = r.ok ? `✅ Refunded: ${r.item}, user ${r.user}` : '❌ ' + r.error;
  }
  await tg(env, 'sendMessage', { chat_id: m.chat.id, text });
}

// Adsgram сообщает о досмотренной рекламе: /ads?key=ADS_KEY&uid=[userId] (адрес вписывается в кабинете Adsgram)
async function onAd(url, env) {
  if (!env.ADS_KEY || url.searchParams.get('key') !== env.ADS_KEY) return new Response('forbidden', { status: 403 });
  const uid = Number(url.searchParams.get('uid'));
  if (uid > 0) await env.DB.prepare('UPDATE users SET ads_total=ads_total+1 WHERE id=?').bind(uid).run();
  return new Response('ok');
}

// ---------- расчёты ----------
function calcPph(cards, sets, skins) {
  let p = 0;
  for (const id in CARDS) {
    const L = Math.max(0, Math.min(300, cards && cards[id] | 0));
    const [cost, pb] = CARDS[id];
    p += cost / pb * (PROFIT_UP ** L - 1) / (PROFIT_UP - 1);
  }
  let sb = 0;
  SET_BONUS.forEach((b, i) => { if (sets && sets[i]) sb += b; });
  // наборы минералов (до 40%) и облики крота
  sb = Math.min(40, sb) + skinSum(skins || [], 'pph');
  return p * (1 + Math.min(100, sb) / 100);
}
const layerOf = t => { let i = 0; LAYERS.forEach((v, k) => { if (t >= v) i = k; }); return i; };
// сколько стоили покупки карточек и бустов между прошлым и новым сохранением
function spentBetween(prev, s) {
  let spent = 0;
  for (const id in CARDS) {
    const a = (prev.cards && prev.cards[id]) | 0, b = (s.cards && s.cards[id]) | 0;
    for (let L = a; L < b && L < 300; L++) spent += CARDS[id][0] * COST_UP ** L;
  }
  for (const k in BOOST_COST) {
    const a = prev[k] != null ? prev[k] : BOOST_START[k], b = s[k] != null ? s[k] : BOOST_START[k];
    for (let L = a; L < b && L < 100; L++) spent += BOOST_COST[k](L);
  }
  return spent;
}
function weekId(ms) {
  const d = new Date(ms);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

// ---------- синхронизация ----------
async function onSync(req, env) {
  const auth = await checkInit(req.headers.get('X-Init-Data'), env.BOT_TOKEN);
  if (!auth) return json({ error: 'auth' }, 401);
  const { user } = auth;
  const body = await req.json();
  const s = body.s || {};
  const now = Date.now();
  const DB = env.DB;

  let row = await DB.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
  if (!row) {
    await ensureUser(env, user, auth.start);
    row = await DB.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
  }
  const prev = row.state ? JSON.parse(row.state) : { cards: {}, sets: {}, tasks: {}, ...BOOST_START };
  const prevT = row.total || 0, prevB = row.bal || 0;
  // покупки за Stars знает только сервер — то, что прислала игра, не считается
  const perks = parsePerks(row.perks);
  s.pk = perks;
  // сколько роликов досмотрено: по Adsgram, если он уже присылал просмотры этого игрока, иначе — по игре
  const adsKnown = env.ADS_KEY && (row.ads_total | 0) > 0;
  const skins = skinsOf(perks, s, adsKnown ? row.ads_total | 0 : Math.max(row.ads_total | 0, s.adTot | 0));

  // друзья — нужны и для ответа, и для допуска «доли друзей»
  const fr = (await DB.prepare('SELECT name, layer, total, pph, premium FROM users WHERE ref_by=? ORDER BY total DESC LIMIT 100').bind(user.id).all()).results || [];
  const friends = fr.map(f => ({ n: f.name || '—', l: f.layer | 0, tot: f.total || 0, p: f.pph || 0, prem: f.premium | 0 }));
  const frPph = friends.reduce((a, f) => a + f.p, 0);

  // игрок потерял сохранение (новый телефон) — отдаём серверное, ничего не перезаписываем
  // сброс прогресса из настроек принимаем, только если после него почти ничего нет
  const reset = (s.resetAt || 0) > (prev.resetAt || 0) && (s.total || 0) <= 5e4;
  if (row.saved_at && !reset && (s.total || 0) < prevT - 1) {
    await DB.prepare('UPDATE users SET last_seen=? WHERE id=?').bind(now, user.id).run();
    return json({ restore: { ...prev, total: prevT, bal: prevB, last: now, pk: perks }, perks, friends });
  }

  let fix = null, sus = 0;
  let total = s.total || 0, bal = s.bal || 0;
  if (!reset) {
    // защита от накрутки: прирост не больше, чем можно было честно добыть за прошедшее время
    const t0 = row.saved_at || row.created_at || now;
    const dt = Math.max(1, (now - t0) / 1000);
    const days = 1 + dt / 86400;
    // сколько секунд с прошлого сохранения действовала покупка
    // покупка навсегда (1) действует всё время; старые покупки на время — до своего срока
    const over = until => until === 1 ? dt : Math.max(0, Math.min(now, until || 0) - t0) / 1000;
    const pphA = Math.max(calcPph(prev.cards, prev.sets, skins), calcPph(s.cards, s.sets, skins));
    const tapPow = ((s.mt || 1) + layerOf(prevT) + 1 + skinSum(skins, 'tap')) * (perks.gold ? 2 : 1);
    const maxEn = (1000 + (s.el || 0) * 500) * (1 + skinSum(skins, 'en') / 100), regen = 1 + (s.rs || 0) + skinSum(skins, 'rs');
    // вечный аккумулятор: до 8 тапов в секунду без расхода энергии (навсегда — не больше получаса тапов за одно сохранение)
    const infSec = perks.inf === 1 ? Math.min(dt, 1800) : over(perks.inf);
    const taps = tapPow * (maxEn * (1 + 6 * days) + regen * dt + 8 * infSec);
    // реклама: просмотры от Adsgram, если он их присылает; иначе — то, что прислала игра (не больше 40 за раз)
    const adsNew = adsKnown ? Math.max(0, (row.ads_total | 0) - (row.ads_seen | 0)) : Math.max(0, Math.min(40, (s.adTot | 0) - (prev.adTot | 0)));
    const capH = (perks.night === 1 || (perks.night || 0) > t0 ? 24 : 3 + 3 * (s.night || 0)) + skinSum(skins, 'off');
    const perAd = pphA * 2 * Math.max(3, capH) + tapPow * maxEn + 2e4;
    let tasks = 0;
    for (const k in TASK_REWARD) if (s.tasks && s.tasks[k] === 2 && !(prev.tasks && prev.tasks[k] === 2)) tasks += TASK_REWARD[k];
    // запас: разовые награды можно забрать сразу (награда дня, комбо, шифр, тоннель) + их доля за прошедшие сутки
    const slack = 3e4 + pphA * 6 + Math.max(5e4, pphA * 12) * dt / 86400 + 0.1 * frPph * Math.min(dt, 86400) / 3600;
    // турбо-бур за Stars удваивает прибыль, пока действует
    const allowedGain = pphA * (dt + over(perks.turbo)) / 3600 * 1.05 + taps + slack + tasks + adsNew * perAd;
    let gain = Math.max(0, total - prevT);
    if (gain > allowedGain) { gain = allowedGain; sus++; }
    // покупки должны быть по карману
    let spent = spentBetween(prev, s), cards = s.cards || {}, boosts = {};
    for (const k in BOOST_START) boosts[k] = s[k] != null ? s[k] : BOOST_START[k];
    if (prevB + gain - spent < -1) {
      cards = prev.cards || {}; spent = 0; sus++;
      for (const k in BOOST_START) boosts[k] = prev[k] != null ? prev[k] : BOOST_START[k];
    }
    const maxBal = prevB + gain - spent;
    total = prevT + gain;
    bal = Math.min(bal, maxBal);
    if (sus) {
      fix = { total, bal };
      if (cards !== s.cards) Object.assign(fix, { cards }, boosts);
      Object.assign(s, { total, bal, cards }, boosts);
    }
  }

  const pph = calcPph(s.cards, s.sets, skins);
  // TON-кошелёк для аирдропа (из TON Connect, вид 0:abc…); 0 — отключён
  const wallet = typeof s.wallet === 'string' && /^-?\d+:[0-9a-fA-F]{64}$/.test(s.wallet) ? s.wallet.toLowerCase() : null;
  const nx = body.next || {};
  const clampT = v => Math.min(now + 7 * 864e5, Math.max(now, Number(v) || now));
  const streak = (s.daily && s.daily.s) | 0;

  // лига: неделя по UTC, группы по 30 человек
  const week = weekId(now);
  let league = row.league | 0, grp = row.grp | 0, wstart = row.wstart || 0, lgres = row.lgres ? JSON.parse(row.lgres) : null;
  const pendDb = row.pending || 0;
  let pending = pendDb;
  if (row.week !== week || reset) {
    if (row.week && !reset) {
      const rows = (await DB.prepare('SELECT user_id, mined FROM league_scores WHERE week=? AND league=? AND grp=? ORDER BY mined DESC').bind(row.week, league, grp).all()).results || [];
      const place = rows.findIndex(r => r.user_id === user.id) + 1;
      if (place > 0) {
        const n = rows.length, from = league;
        if (n >= 10 && place <= 5 && league < 6) league++;
        else if (n >= 10 && place > n - 5 && league > 0) league--;
        const share = [1, .7, .5, .3, .3, .15, .15, .15, .15, .15][place - 1] || 0;
        const prize = Math.round(Math.max(1e4, pph * 8) * share);
        lgres = { place, n, from, to: league, prize };
        pending += prize;
      }
    }
    if (reset) league = 0;
    const g = await DB.prepare('SELECT grp, COUNT(*) c FROM league_scores WHERE week=? AND league=? GROUP BY grp HAVING c<30 ORDER BY grp LIMIT 1').bind(week, league).first();
    if (g) grp = g.grp;
    else { const mx = await DB.prepare('SELECT MAX(grp) m FROM league_scores WHERE week=? AND league=?').bind(week, league).first(); grp = mx && mx.m != null ? mx.m + 1 : 0; }
    wstart = total;
  }
  const mined = Math.max(0, total - wstart);

  // бонусы (рефералы, призы лиги, монеты за Stars) отдаём один раз и сразу учитываем на сервере
  // после возврата Stars бонус может быть отрицательным
  const bonus = Math.round(pending);
  if (bonus !== 0) { total += bonus; bal = Math.max(0, bal + bonus); s.total = total; s.bal = bal; }

  // pending уменьшаем на то, что прочитали: платёж, пришедший в эту же секунду, не потеряется
  await DB.prepare(`UPDATE users SET name=?, lang=?, premium=?, ntf=?, total=?, bal=?, pph=?, layer=?, state=?, saved_at=?, last_seen=?,
      next_energy=?, next_offline=?, streak=?, sus=sus+?, pending=pending-?, ads_seen=?, wallet=?, week=?, league=?, grp=?, wstart=?, lgres=NULL WHERE id=?`)
    .bind(String(user.first_name || '').slice(0, 40), pickLang(body.lang || user.language_code), user.is_premium ? 1 : 0, s.ntf === 0 ? 0 : 1,
      total, bal, pph, layerOf(total), JSON.stringify(s), now, now, clampT(nx.energy), clampT(nx.offline), streak, sus,
      pendDb, row.ads_total | 0, wallet, week, league, grp, wstart, user.id).run();
  await DB.prepare('INSERT INTO league_scores (week, league, grp, user_id, mined) VALUES (?,?,?,?,?) ON CONFLICT(week, user_id) DO UPDATE SET mined=excluded.mined, league=excluded.league, grp=excluded.grp')
    .bind(week, league, grp, user.id, mined).run();
  const lrows = (await DB.prepare('SELECT u.name n, s.mined m, s.user_id id FROM league_scores s JOIN users u ON u.id=s.user_id WHERE s.week=? AND s.league=? AND s.grp=? ORDER BY s.mined DESC LIMIT 30')
    .bind(week, league, grp).all()).results || [];

  return json({
    fix, bonus, lgres, friends, perks,
    league: { w: week, l: league, rows: lrows.map(r => ({ n: r.n || '—', m: r.m, me: r.id === user.id ? 1 : 0, c: r.id % 6 })) }
  });
}

// ---------- напоминания ----------
async function remind(env) {
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
  // бесплатный тариф Workers: до 50 запросов наружу за запуск, поэтому берём по 40 человек
  const q = await env.DB.prepare(`SELECT id, lang, next_energy, next_offline, last_seen, streak, notified_day, notified_cnt FROM users
      WHERE chat_ok=1 AND blocked=0 AND ntf=1 AND last_seen < ? AND last_seen > ? AND notified_at < ?
        AND (next_offline <= ? OR next_energy <= ? OR (streak > 0 AND last_seen < ?))
      ORDER BY notified_at LIMIT 40`)
    .bind(now - 30 * 60e3, now - 7 * 864e5, now - 6 * 36e5, now, now, now - 20 * 36e5).all();
  for (const u of q.results || []) {
    if (u.notified_day === day && u.notified_cnt >= 3) continue;
    const L = msgFor(env, u.lang);
    const text = u.streak > 0 && u.last_seen < now - 20 * 36e5 ? L.streak : u.next_offline <= now ? L.offline : L.energy;
    const r = await tg(env, 'sendMessage', { chat_id: u.id, text, reply_markup: playButton(env, L) });
    if (!r.ok && r.error_code === 403) {
      await env.DB.prepare('UPDATE users SET blocked=1 WHERE id=?').bind(u.id).run();
    } else {
      await env.DB.prepare('UPDATE users SET notified_at=?, notified_cnt=CASE WHEN notified_day=? THEN notified_cnt+1 ELSE 1 END, notified_day=? WHERE id=?')
        .bind(now, day, day, u.id).run();
    }
  }
}
