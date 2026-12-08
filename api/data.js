// API du planning : lit et enregistre les contenus dans Upstash Redis.
// Un planning séparé par entreprise (« ws »).
// GET ?ws=…               -> { ws, workspaces, items, settings }
// PUT {ws, item}          -> enregistre ou remplace un contenu
// PUT {ws, settings}      -> enregistre les objectifs du mois
// PUT {ws, done:{key,on}} -> coche / décoche une alerte « À surveiller »
// PUT {ws, task}          -> enregistre une action de l'onglet Site web
// DELETE ?ws=…&task=…     -> supprime une action du Site web
// PUT {workspace:{name}}  -> crée une entreprise ; avec id : la renomme
// DELETE ?ws=…&id=…       -> supprime un contenu
import { timingSafeEqual } from 'node:crypto';
import { SEED_ITEMS, SEED_SETTINGS } from './_seed.js';
import { SEED_TASKS, SEED_TASKS_WS } from './_tasks.js';

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PASSWORD = process.env.APP_PASSWORD || '';

const K_WS = 'planning:workspaces';
const K_SEEDED = 'planning:seeded';
const kItems = (ws) => `planning:ws:${ws}:items`;
const kSettings = (ws) => `planning:ws:${ws}:settings`;
const kDone = (ws) => `planning:ws:${ws}:done`;
const kTasks = (ws) => `planning:ws:${ws}:tasks`;
const K_TASKS_SEEDED = 'planning:tasks-seeded';
const DEFAULT_SETTINGS = { tBrevo: 2, tFb: 12, tIg: 12 };
const FIRST_WS = { id: 'water-leak-group', name: 'Water Leak Group' };

async function redis(...commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  const out = await res.json();
  for (const r of out) if (r.error) throw new Error(r.error);
  return out.map((r) => r.result);
}

function passwordOk(given) {
  if (!PASSWORD) return true;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(PASSWORD);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Au tout premier lancement : crée l'entreprise Water Leak Group avec les contenus du CSV.
async function seedOnce() {
  const [first] = await redis(['SET', K_SEEDED, '1', 'NX']);
  if (first !== 'OK') return;
  const args = [];
  for (const it of SEED_ITEMS) args.push(it.id, JSON.stringify(it));
  await redis(
    ['SET', K_WS, JSON.stringify([FIRST_WS]), 'NX'],
    ['HSET', kItems(FIRST_WS.id), ...args],
    ['SET', kSettings(FIRST_WS.id), JSON.stringify(SEED_SETTINGS), 'NX'],
  );
}

// Plan du site web : chargé une fois dans Water Leak Group.
async function seedTasksOnce(workspaces) {
  if (!workspaces.some((w) => w.id === SEED_TASKS_WS)) return;
  const [first] = await redis(['SET', K_TASKS_SEEDED, '1', 'NX']);
  if (first !== 'OK') return;
  const args = [];
  for (const t of SEED_TASKS) args.push(t.id, JSON.stringify(t));
  await redis(['HSET', kTasks(SEED_TASKS_WS), ...args]);
}

const TASK_STATUS = new Set(['afaire', 'encours', 'fait', 'bloque']);
function cleanTask(raw) {
  if (!raw || typeof raw !== 'object' || !ID_RE.test(raw.id || '')) return null;
  const t = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') t[k] = v.slice(0, 3000);
    else if (typeof v === 'number' && Number.isFinite(v)) t[k] = v;
  }
  if (!TASK_STATUS.has(t.statut)) t.statut = 'afaire';
  if (t.kind !== 'continu') t.kind = 'plan';
  if (!String(t.action || '').trim()) return null;
  return t;
}

async function getWorkspaces() {
  const [raw] = await redis(['GET', K_WS]);
  try { const list = JSON.parse(raw || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

function slugify(name) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'entreprise';
  return `${base}-${Math.random().toString(36).slice(2, 6)}`;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CHANNELS = new Set(['brevo', 'fb', 'li', 'fbli']);
const OLD_CHANNELS = { ig: 'li', fbig: 'fbli' }; // Instagram remplacé par LinkedIn
const STATUSES = new Set(['idee', 'redac', 'pret', 'prog', 'fait']);

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!ID_RE.test(raw.id || '')) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date || '')) return null;
  const it = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') it[k] = v.slice(0, 5000);
    else if (typeof v === 'number' && Number.isFinite(v)) it[k] = v;
  }
  if (OLD_CHANNELS[it.ch]) it.ch = OLD_CHANNELS[it.ch];
  if (!CHANNELS.has(it.ch)) it.ch = 'fbli';
  if (!STATUSES.has(it.status)) it.status = 'idee';
  return it;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: 'Base Redis non connectée au projet Vercel.' });
  }
  if (!passwordOk(req.headers['x-app-password'])) {
    return res.status(401).json({ error: 'Mot de passe requis.' });
  }

  try {
    await seedOnce();
    const workspaces = await getWorkspaces();
    await seedTasksOnce(workspaces);
    const known = new Set(workspaces.map((w) => w.id));
    const q = req.query || {};

    if (req.method === 'GET') {
      const ws = known.has(q.ws) ? q.ws : (workspaces[0] && workspaces[0].id);
      if (!ws) return res.status(200).json({ ws: null, workspaces, items: [], settings: DEFAULT_SETTINGS });
      const [hash, settingsRaw, doneRaw, tasksRaw] = await redis(['HGETALL', kItems(ws)], ['GET', kSettings(ws)], ['HGETALL', kDone(ws)], ['HGETALL', kTasks(ws)]);
      const items = [];
      for (let i = 0; i < (hash || []).length; i += 2) {
        try {
          const it = JSON.parse(hash[i + 1]);
          if (OLD_CHANNELS[it.ch]) it.ch = OLD_CHANNELS[it.ch];
          items.push(it);
        } catch { /* entrée illisible ignorée */ }
      }
      let settings = DEFAULT_SETTINGS;
      try { if (settingsRaw) settings = JSON.parse(settingsRaw); } catch { /* valeurs par défaut */ }
      const done = {};
      for (let i = 0; i < (doneRaw || []).length; i += 2) done[doneRaw[i]] = Number(doneRaw[i + 1]) || 1;
      const tasks = [];
      for (let i = 0; i < (tasksRaw || []).length; i += 2) {
        try { tasks.push(JSON.parse(tasksRaw[i + 1])); } catch { /* ignorée */ }
      }
      return res.status(200).json({ ws, workspaces, items, settings, done, tasks });
    }

    const body = await readBody(req);

    if (req.method === 'PUT') {
      if (body.workspace) {
        const name = String(body.workspace.name || '').trim().slice(0, 60);
        if (!name) return res.status(400).json({ error: 'Nom manquant.' });
        if (body.workspace.id) {
          if (!known.has(body.workspace.id)) return res.status(404).json({ error: 'Entreprise introuvable.' });
          const list = workspaces.map((w) => (w.id === body.workspace.id ? { ...w, name } : w));
          await redis(['SET', K_WS, JSON.stringify(list)]);
          return res.status(200).json({ ok: true, id: body.workspace.id, workspaces: list });
        }
        if (workspaces.length >= 20) return res.status(400).json({ error: 'Maximum 20 entreprises.' });
        const id = slugify(name);
        const list = [...workspaces, { id, name }];
        await redis(['SET', K_WS, JSON.stringify(list)], ['SET', kSettings(id), JSON.stringify(DEFAULT_SETTINGS)]);
        return res.status(200).json({ ok: true, id, workspaces: list });
      }
      const ws = body.ws;
      if (!known.has(ws)) return res.status(400).json({ error: 'Entreprise inconnue.' });
      if (body.task) {
        const t = cleanTask(body.task);
        if (!t) return res.status(400).json({ error: 'Action invalide.' });
        await redis(['HSET', kTasks(ws), t.id, JSON.stringify(t)]);
        return res.status(200).json({ ok: true });
      }
      if (body.done) {
        const key = String(body.done.key || '');
        if (!key || key.length > 200) return res.status(400).json({ error: 'Alerte invalide.' });
        await redis(body.done.on ? ['HSET', kDone(ws), key, String(Date.now())] : ['HDEL', kDone(ws), key]);
        return res.status(200).json({ ok: true });
      }
      if (body.settings) {
        const s = {};
        for (const k of ['tBrevo', 'tFb', 'tIg']) s[k] = Math.max(0, Math.min(999, Number(body.settings[k]) || 0));
        await redis(['SET', kSettings(ws), JSON.stringify(s)]);
        return res.status(200).json({ ok: true });
      }
      const it = cleanItem(body.item);
      if (!it) return res.status(400).json({ error: 'Contenu invalide.' });
      await redis(['HSET', kItems(ws), it.id, JSON.stringify(it)]);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const ws = q.ws || body.ws;
      if (!known.has(ws)) return res.status(400).json({ error: 'Entreprise inconnue.' });
      if (q.task) {
        if (!ID_RE.test(q.task)) return res.status(400).json({ error: 'Identifiant invalide.' });
        await redis(['HDEL', kTasks(ws), q.task]);
        return res.status(200).json({ ok: true });
      }
      const id = q.id || body.id || '';
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Identifiant invalide.' });
      await redis(['HDEL', kItems(ws), id]);
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, PUT, DELETE');
    return res.status(405).json({ error: 'Méthode non autorisée.' });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'Erreur de la base de données.' });
  }
}
