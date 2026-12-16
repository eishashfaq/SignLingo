import { Directory, File, Paths } from 'expo-file-system';

const SCHEMA_VERSION = 1;
const MAX_HISTORY_ITEMS = 200;
const ROOT_DIR_NAME = 'signlingo-offline';

function nowIso() {
  return new Date().toISOString();
}

function safeUserId(userId) {
  const raw = String(userId || '').trim();
  if (!raw) return null;
  // Keep path-safe and deterministic.
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getRootDir() {
  return new Directory(Paths.document, ROOT_DIR_NAME);
}

function getUserDir(userId) {
  const safe = safeUserId(userId);
  if (!safe) return null;
  return new Directory(getRootDir(), safe);
}

function getFile(userId, name) {
  const dir = getUserDir(userId);
  if (!dir) return null;
  return new File(dir, name);
}

function ensureUserDir(userId) {
  const dir = getUserDir(userId);
  if (!dir) return null;
  try {
    dir.create({ intermediates: true, idempotent: true });
  } catch {
    // Best-effort; callers handle read/write failures.
  }
  return dir;
}

function randomId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSignLabel(label) {
  return String(label || '').trim().toLowerCase();
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toFiniteNumber(value) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

// Whitelist history fields to guarantee no video/frame/path/thumbnail leakage.
export function sanitizeHistoryItem(input, { fallbackUserId = null } = {}) {
  if (!isPlainObject(input)) return null;

  const id = input.id != null ? String(input.id) : null;
  const eventType =
    typeof input.event_type === 'string' ? input.event_type : null;
  const resultLabel =
    typeof input.result_label === 'string' ? input.result_label : null;
  const createdAt =
    typeof input.created_at === 'string' && input.created_at
      ? input.created_at
      : nowIso();

  if (!id || !eventType || !resultLabel) return null;

  const confidence = toFiniteNumber(input.confidence);

  let metadata = null;
  if (isPlainObject(input.metadata)) {
    const src = input.metadata;
    const clean = {};
    if (toFiniteNumber(src.raw_score) != null) {
      clean.raw_score = toFiniteNumber(src.raw_score);
    }
    if (Array.isArray(src.top_predictions)) {
      clean.top_predictions = src.top_predictions
        .filter(isPlainObject)
        .slice(0, 3)
        .map((p) => {
          const out = {};
          if (typeof p.label === 'string') out.label = p.label;
          const rawScore = toFiniteNumber(p.raw_score);
          if (rawScore != null) out.raw_score = rawScore;
          return out;
        })
        .filter((p) => Object.keys(p).length > 0);
    }
    if (typeof src.source === 'string') clean.source = src.source;
    if (typeof src.on_device === 'boolean') clean.on_device = src.on_device;
    if (typeof src.video_uploaded === 'boolean') clean.video_uploaded = src.video_uploaded;
    if (typeof src.has_local_video === 'boolean') clean.has_local_video = src.has_local_video;
    // Explicitly never copy: videoUri/video_path/frame/frames/thumbnail/preview/diagnostic frames/temp paths.
    if (Object.keys(clean).length > 0) metadata = clean;
  }

  const out = {
    id,
    event_type: eventType,
    result_label: resultLabel,
    created_at: createdAt,
  };
  if (confidence != null) out.confidence = confidence;
  if (metadata) out.metadata = metadata;
  if (typeof input.user_id === 'string') out.user_id = input.user_id;
  else if (fallbackUserId != null) out.user_id = String(fallbackUserId);
  // Local-only sync markers (safe; ignored by UI/API)
  if (input._pending === true) out._pending = true;
  if (typeof input._localOnly === 'boolean') out._localOnly = input._localOnly;
  if (typeof input._deleted === 'boolean') out._deleted = input._deleted;
  if (typeof input._opId === 'string') out._opId = input._opId;
  if (input._syncAmbiguous === true) out._syncAmbiguous = true;
  return out;
}

export function sanitizeFavoriteItem(input, { fallbackUserId = null } = {}) {
  if (!isPlainObject(input)) return null;
  const id = input.id != null ? String(input.id) : null;
  const signLabel =
    typeof input.sign_label === 'string' ? input.sign_label : null;
  const createdAt =
    typeof input.created_at === 'string' && input.created_at
      ? input.created_at
      : nowIso();
  if (!id || !signLabel) return null;
  const out = { id, sign_label: signLabel, created_at: createdAt };
  if (typeof input.user_id === 'string') out.user_id = input.user_id;
  else if (fallbackUserId != null) out.user_id = String(fallbackUserId);
  if (input._pending === true) out._pending = true;
  if (typeof input._localOnly === 'boolean') out._localOnly = input._localOnly;
  if (typeof input._deleted === 'boolean') out._deleted = input._deleted;
  if (typeof input._opId === 'string') out._opId = input._opId;
  return out;
}

async function readJsonFile(file, fallback) {
  try {
    if (!file || !file.exists) return fallback;
    const text = await file.text();
    if (!text) return fallback;
    const parsed = JSON.parse(text);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeJsonFileAtomic(userId, name, data) {
  const dir = ensureUserDir(userId);
  const file = getFile(userId, name);
  if (!dir || !file) return false;
  const tmp = new File(dir, `${name}.tmp`);
  const payload = JSON.stringify(data);
  try {
    if (!tmp.exists) {
      tmp.create({ intermediates: true, overwrite: true });
    }
    await tmp.write(payload);
    // Atomic-ish replace: remove target then move temp into place.
    if (file.exists) {
      try {
        file.delete();
      } catch {
        // continue; move may still succeed on some platforms
      }
    }
    await tmp.move(file);
    return true;
  } catch {
    try {
      if (tmp.exists) tmp.delete();
    } catch {}
    // Fallback: direct write
    try {
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      await file.write(payload);
      return true;
    } catch {
      return false;
    }
  }
}

function defaultEnvelope(userId, kind) {
  return {
    schemaVersion: SCHEMA_VERSION,
    kind,
    userId: String(userId),
    updatedAt: nowIso(),
    items: [],
    tombstones: {},
  };
}

function normalizeEnvelope(parsed, userId, kind) {
  const base = defaultEnvelope(userId, kind);
  if (!isPlainObject(parsed)) return base;
  if (Number(parsed.schemaVersion) !== SCHEMA_VERSION) {
    // Simple migration/reset for unknown schema.
    return base;
  }
  if (String(parsed.userId || '') !== String(userId)) return base;
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const tombstones = isPlainObject(parsed.tombstones) ? parsed.tombstones : {};
  return {
    ...base,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
    items,
    tombstones,
    lastServerSyncAt:
      typeof parsed.lastServerSyncAt === 'string' ? parsed.lastServerSyncAt : null,
  };
}

function sortByCreatedDesc(items) {
  return [...items].sort((a, b) => {
    const ta = new Date(a?.created_at || 0).getTime() || 0;
    const tb = new Date(b?.created_at || 0).getTime() || 0;
    if (tb !== ta) return tb - ta;
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
}

export async function readHistoryCache(userId) {
  const file = getFile(userId, 'history.json');
  const env = normalizeEnvelope(await readJsonFile(file, null), userId, 'history');
  env.items = env.items
    .map((it) => sanitizeHistoryItem(it, { fallbackUserId: userId }))
    .filter(Boolean);
  return env;
}

export async function writeHistoryCache(userId, envelope) {
  const safeItems = (Array.isArray(envelope?.items) ? envelope.items : [])
    .map((it) => sanitizeHistoryItem(it, { fallbackUserId: userId }))
    .filter(Boolean)
    .slice(0, MAX_HISTORY_ITEMS);
  const out = {
    ...defaultEnvelope(userId, 'history'),
    ...envelope,
    schemaVersion: SCHEMA_VERSION,
    kind: 'history',
    userId: String(userId),
    updatedAt: nowIso(),
    items: sortByCreatedDesc(safeItems).slice(0, MAX_HISTORY_ITEMS),
    tombstones: isPlainObject(envelope?.tombstones) ? envelope.tombstones : {},
  };
  await writeJsonFileAtomic(userId, 'history.json', out);
  return out;
}

export async function readFavoritesCache(userId) {
  const file = getFile(userId, 'favorites.json');
  const env = normalizeEnvelope(await readJsonFile(file, null), userId, 'favorites');
  env.items = env.items
    .map((it) => sanitizeFavoriteItem(it, { fallbackUserId: userId }))
    .filter(Boolean);
  return env;
}

export async function writeFavoritesCache(userId, envelope) {
  const safeItems = (Array.isArray(envelope?.items) ? envelope.items : [])
    .map((it) => sanitizeFavoriteItem(it, { fallbackUserId: userId }))
    .filter(Boolean);
  // Dedupe by normalized sign label, prefer non-deleted / server id / newest.
  const byLabel = new Map();
  for (const item of sortByCreatedDesc(safeItems)) {
    const key = normalizeSignLabel(item.sign_label);
    if (!key) continue;
    const existing = byLabel.get(key);
    if (!existing) {
      byLabel.set(key, item);
      continue;
    }
    // Keep server-backed (numeric/non-local) over local temp when same label.
    const existingLocal = String(existing.id).startsWith('local_');
    const itemLocal = String(item.id).startsWith('local_');
    if (existingLocal && !itemLocal) {
      byLabel.set(key, { ...item, _pending: existing._pending === true ? true : item._pending });
    }
  }
  const out = {
    ...defaultEnvelope(userId, 'favorites'),
    ...envelope,
    schemaVersion: SCHEMA_VERSION,
    kind: 'favorites',
    userId: String(userId),
    updatedAt: nowIso(),
    items: sortByCreatedDesc(Array.from(byLabel.values())),
    tombstones: isPlainObject(envelope?.tombstones) ? envelope.tombstones : {},
  };
  await writeJsonFileAtomic(userId, 'favorites.json', out);
  return out;
}

export function createLocalHistoryItem({ userId, eventType, resultLabel, confidence = null, metadata = null }) {
  return sanitizeHistoryItem({
    id: randomId('local_history'),
    user_id: String(userId),
    event_type: eventType,
    result_label: resultLabel,
    confidence,
    metadata,
    created_at: nowIso(),
    _pending: true,
    _localOnly: true,
  });
}

export function createLocalFavoriteItem({ userId, signLabel }) {
  return sanitizeFavoriteItem({
    id: randomId('local_fav'),
    user_id: String(userId),
    sign_label: signLabel,
    created_at: nowIso(),
    _pending: true,
    _localOnly: true,
  });
}

export function isLocalId(id) {
  return String(id || '').startsWith('local_');
}

export async function readSyncQueue(userId) {
  const file = getFile(userId, 'sync-queue.json');
  const parsed = await readJsonFile(file, null);
  const base = {
    schemaVersion: SCHEMA_VERSION,
    kind: 'sync-queue',
    userId: String(userId),
    updatedAt: nowIso(),
    operations: [],
  };
  if (!isPlainObject(parsed) || Number(parsed.schemaVersion) !== SCHEMA_VERSION) return base;
  if (String(parsed.userId || '') !== String(userId)) return base;
  const operations = Array.isArray(parsed.operations) ? parsed.operations.filter(isPlainObject) : [];
  return { ...base, ...parsed, operations };
}

export async function writeSyncQueue(userId, queue) {
  const out = {
    schemaVersion: SCHEMA_VERSION,
    kind: 'sync-queue',
    userId: String(userId),
    updatedAt: nowIso(),
    operations: Array.isArray(queue?.operations) ? queue.operations.filter(isPlainObject) : [],
  };
  await writeJsonFileAtomic(userId, 'sync-queue.json', out);
  return out;
}

export async function enqueueSyncOperation(userId, operation) {
  const queue = await readSyncQueue(userId);
  const op = {
    opId: operation.opId || randomId('op'),
    type: operation.type,
    payload: isPlainObject(operation.payload) ? operation.payload : {},
    createdAt: operation.createdAt || nowIso(),
    attemptCount: Number(operation.attemptCount || 0),
    lastError: operation.lastError || null,
    lastErrorCode: operation.lastErrorCode || null,
    ambiguous: operation.ambiguous === true,
    nextRetryAt: operation.nextRetryAt || null,
  };
  // Dedupe obvious duplicates (same type + same target/local id)
  const exists = queue.operations.some((existing) => {
    if (existing.type !== op.type) return false;
    if (op.type === 'delete_history_item') return String(existing.payload?.historyId) === String(op.payload?.historyId);
    if (op.type === 'delete_favorite') return String(existing.payload?.favoriteId) === String(op.payload?.favoriteId);
    if (op.type === 'clear_history') return true;
    if (op.type === 'create_history') return String(existing.payload?.localId) === String(op.payload?.localId);
    if (op.type === 'create_favorite') return String(existing.payload?.localId) === String(op.payload?.localId);
    return false;
  });
  if (!exists) {
    queue.operations.push(op);
  } else {
    // If an equivalent create op was marked ambiguous, keep it but do not duplicate.
    queue.operations = queue.operations.map((existing) => {
      if (existing.type !== op.type) return existing;
      if (op.type === 'create_favorite' && String(existing.payload?.localId) === String(op.payload?.localId)) {
        return { ...existing, ...op, opId: existing.opId, ambiguous: existing.ambiguous === true ? true : op.ambiguous };
      }
      return existing;
    });
  }
  await writeSyncQueue(userId, queue);
  return op;
}

export async function removeSyncOperation(userId, opId) {
  const queue = await readSyncQueue(userId);
  const next = queue.operations.filter((op) => op.opId !== opId);
  if (next.length !== queue.operations.length) {
    queue.operations = next;
    await writeSyncQueue(userId, queue);
  }
  return queue;
}

export async function updateSyncOperation(userId, opId, patch) {
  const queue = await readSyncQueue(userId);
  queue.operations = queue.operations.map((op) => (op.opId === opId ? { ...op, ...patch } : op));
  await writeSyncQueue(userId, queue);
  return queue.operations.find((op) => op.opId === opId) || null;
}

export function mergeServerHistory(serverItems, localEnvelope) {
  const localItems = Array.isArray(localEnvelope?.items) ? localEnvelope.items : [];
  const tombstones = isPlainObject(localEnvelope?.tombstones) ? localEnvelope.tombstones : {};
  const serverClean = (Array.isArray(serverItems) ? serverItems : [])
    .map((it) => sanitizeHistoryItem(it))
    .filter(Boolean)
    .filter((it) => !tombstones[String(it.id)]);

  const pendingLocal = localItems.filter((it) => it && (it._pending || isLocalId(it.id) || it._syncAmbiguous) && !it._deleted);
  // Keep pending local items that have not been matched to a server item.
  const unmatchedPending = pendingLocal.filter((local) => {
    return !serverClean.some((srv) => isSameHistoryRecord(local, srv));
  });

  const merged = [...unmatchedPending, ...serverClean];
  // Apply tombstones for local temp IDs too.
  const filtered = merged.filter((it) => !tombstones[String(it.id)]);
  return sortByCreatedDesc(filtered).slice(0, MAX_HISTORY_ITEMS);
}

function isSameHistoryRecord(a, b) {
  if (!a || !b) return false;
  if (String(a.id) === String(b.id)) return true;
  const aType = String(a.event_type || '');
  const bType = String(b.event_type || '');
  const aLabel = normalizeSignLabel(a.result_label);
  const bLabel = normalizeSignLabel(b.result_label);
  if (!aType || !bType || aType !== bType) return false;
  if (!aLabel || !bLabel || aLabel !== bLabel) return false;
  // If local pending item, allow loose time match within 2 minutes to avoid obvious dup after sync refresh.
  const ta = new Date(a.created_at || 0).getTime();
  const tb = new Date(b.created_at || 0).getTime();
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return false;
  return Math.abs(ta - tb) <= 2 * 60 * 1000;
}

export function mergeServerFavorites(serverItems, localEnvelope) {
  const localItems = Array.isArray(localEnvelope?.items) ? localEnvelope.items : [];
  const tombstones = isPlainObject(localEnvelope?.tombstones) ? localEnvelope.tombstones : {};
  const serverClean = (Array.isArray(serverItems) ? serverItems : [])
    .map((it) => sanitizeFavoriteItem(it))
    .filter(Boolean)
    .filter((it) => !tombstones[String(it.id)]);

  const pendingLocal = localItems.filter((it) => it && (it._pending || isLocalId(it.id)) && !it._deleted);
  const merged = [...serverClean];
  for (const local of pendingLocal) {
    const localLabel = normalizeSignLabel(local.sign_label);
    if (!localLabel) continue;
    const serverMatch = merged.find((srv) => normalizeSignLabel(srv.sign_label) === localLabel);
    if (serverMatch) continue; // server already has it
    if (tombstones[String(local.id)]) continue;
    merged.push(local);
  }
  // Dedupe by label (server wins)
  const byLabel = new Map();
  for (const item of sortByCreatedDesc(merged)) {
    const key = normalizeSignLabel(item.sign_label);
    if (!key || tombstones[String(item.id)]) continue;
    if (!byLabel.has(key)) byLabel.set(key, item);
  }
  return sortByCreatedDesc(Array.from(byLabel.values()));
}

export function applyHistoryTombstones(items, tombstones) {
  const t = isPlainObject(tombstones) ? tombstones : {};
  return (Array.isArray(items) ? items : []).filter((item) => !t[String(item?.id)]);
}

export function applyFavoriteTombstones(items, tombstones) {
  const t = isPlainObject(tombstones) ? tombstones : {};
  return (Array.isArray(items) ? items : []).filter((item) => !t[String(item?.id)]);
}

export function makeTombstoneMap(ids = []) {
  const out = {};
  for (const id of ids) out[String(id)] = nowIso();
  return out;
}

export function getVisibleHistoryItems(envelope, eventType = null) {
  const items = applyHistoryTombstones(envelope?.items || [], envelope?.tombstones);
  const filtered = eventType ? items.filter((it) => it.event_type === eventType) : items;
  return sortByCreatedDesc(filtered);
}

export function getVisibleFavoriteItems(envelope) {
  return sortByCreatedDesc(applyFavoriteTombstones(envelope?.items || [], envelope?.tombstones));
}
