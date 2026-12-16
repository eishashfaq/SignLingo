import { ApiError, createFavorite, createHistory, deleteFavorite, deleteHistoryItem, clearHistory } from './api';
import {
  readSyncQueue,
  writeSyncQueue,
  updateSyncOperation,
  readHistoryCache,
  writeHistoryCache,
  readFavoritesCache,
  writeFavoritesCache,
  isLocalId,
  sanitizeHistoryItem,
  sanitizeFavoriteItem,
  mergeServerHistory,
  mergeServerFavorites,
} from './localCache';

const inFlightByUser = new Map();

function isNetworkError(err) {
  return err instanceof ApiError && (err.code === 'network_error' || err.status === 0);
}

function isServerError(err) {
  return err instanceof ApiError && err.status >= 500;
}

function isClientError(err) {
  return err instanceof ApiError && err.status >= 400 && err.status < 500;
}


// For POST create_history, a network/timeout failure is ambiguous: server may have committed.
// We do NOT auto-retry ambiguous creates without an idempotency key (not available in API).
function isAmbiguousCreateHistoryError(err) {
  return isNetworkError(err);
}

async function replaceLocalHistoryId(userId, localId, serverItem) {
  const cache = await readHistoryCache(userId);
  const serverClean = sanitizeHistoryItem(serverItem, { fallbackUserId: userId });
  if (!serverClean) return;
  const nextItems = [];
  let replaced = false;
  for (const item of cache.items || []) {
    if (String(item.id) === String(localId)) {
      nextItems.push({ ...serverClean, _pending: false, _localOnly: false });
      replaced = true;
    } else {
      nextItems.push(item);
    }
  }
  if (!replaced) nextItems.unshift({ ...serverClean, _pending: false, _localOnly: false });
  // remove tombstone for local temp id if any
  const tombstones = { ...(cache.tombstones || {}) };
  delete tombstones[String(localId)];
  await writeHistoryCache(userId, { ...cache, items: nextItems, tombstones });
}

async function markHistoryOpAmbiguous(userId, localId) {
  const cache = await readHistoryCache(userId);
  const nextItems = (cache.items || []).map((item) => {
    if (String(item.id) !== String(localId)) return item;
    return { ...item, _pending: false, _syncAmbiguous: true };
  });
  await writeHistoryCache(userId, { ...cache, items: nextItems });
}

async function replaceLocalFavoriteId(userId, localId, serverItem) {
  const cache = await readFavoritesCache(userId);
  const serverClean = sanitizeFavoriteItem(serverItem, { fallbackUserId: userId });
  if (!serverClean) return;
  const nextItems = [];
  let replaced = false;
  for (const item of cache.items || []) {
    if (String(item.id) === String(localId)) {
      replaced = true;
      nextItems.push({ ...serverClean, _pending: false, _localOnly: false });
    } else {
      nextItems.push(item);
    }
  }
  if (!replaced) nextItems.unshift({ ...serverClean, _pending: false, _localOnly: false });
  const tombstones = { ...(cache.tombstones || {}) };
  delete tombstones[String(localId)];
  await writeFavoritesCache(userId, { ...cache, items: nextItems, tombstones });
}

async function removeLocalFavoriteById(userId, localId) {
  const cache = await readFavoritesCache(userId);
  const next = (cache.items || []).filter((it) => String(it.id) !== String(localId));
  const tombstones = { ...(cache.tombstones || {}) };
  delete tombstones[String(localId)];
  await writeFavoritesCache(userId, { ...cache, items: next, tombstones });
}

async function removeHistoryTombstone(userId, historyId) {
  const cache = await readHistoryCache(userId);
  const tombstones = { ...(cache.tombstones || {}) };
  if (tombstones[String(historyId)]) {
    delete tombstones[String(historyId)];
    await writeHistoryCache(userId, { ...cache, tombstones });
  }
}

async function removeFavoriteTombstone(userId, favoriteId) {
  const cache = await readFavoritesCache(userId);
  const tombstones = { ...(cache.tombstones || {}) };
  if (tombstones[String(favoriteId)]) {
    delete tombstones[String(favoriteId)];
    await writeFavoritesCache(userId, { ...cache, tombstones });
  }
}

async function processOperation(userId, op) {
  switch (op.type) {
    case 'create_history': {
      const { localId, eventType, resultLabel, confidence, metadata } = op.payload || {};
      if (!localId || !eventType || !resultLabel) return { ok: true }; // invalid stale op
      // If item no longer exists locally (e.g. cleared), skip.
      const cache = await readHistoryCache(userId);
      const exists = (cache.items || []).some((it) => String(it.id) === String(localId));
      if (!exists) return { ok: true };
      try {
        const created = await createHistory({ eventType, resultLabel, confidence, metadata });
        await replaceLocalHistoryId(userId, localId, created);
        return { ok: true };
      } catch (err) {
        if (isAmbiguousCreateHistoryError(err)) {
          // AMBIGUOUS: network/transport failure means we cannot know if server committed.
          // Backend has no idempotency key for history POST, so NEVER auto-retry blindly.
          // Keep the local record visible and keep op marked ambiguous (not auto-run).
          // Refresh reconciliation may replace the local temp record if the server already has it.
          await markHistoryOpAmbiguous(userId, localId);
          await updateSyncOperation(userId, op.opId, {
            ambiguous: true,
            lastError: err?.message || 'Ambiguous network failure; not auto-retried',
            lastErrorCode: err?.code || null,
          });
          return { ok: false, keep: true, ambiguous: true, error: err };
        }
        if (isClientError(err)) {
          // Bad payload/auth/validation etc - keep local item but drop broken op.
          await markHistoryOpAmbiguous(userId, localId);
          return { ok: false, drop: true, error: err };
        }
        return { ok: false, error: err };
      }
    }

    case 'delete_history_item': {
      const { historyId } = op.payload || {};
      if (!historyId) return { ok: true };
      if (isLocalId(historyId)) {
        await removeHistoryTombstone(userId, historyId);
        return { ok: true };
      }
      try {
        await deleteHistoryItem(String(historyId));
        await removeHistoryTombstone(userId, historyId);
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await removeHistoryTombstone(userId, historyId);
          return { ok: true };
        }
        if (isClientError(err)) return { ok: false, drop: true, error: err };
        return { ok: false, error: err };
      }
    }

    case 'clear_history': {
      try {
        await clearHistory();
        // After server clear succeeds, local tombstones for server IDs can be dropped.
        const cache = await readHistoryCache(userId);
        await writeHistoryCache(userId, { ...cache, tombstones: {}, items: (cache.items || []).filter((it) => isLocalId(it.id) && it._pending) });
        return { ok: true };
      } catch (err) {
        if (isClientError(err)) return { ok: false, drop: true, error: err };
        return { ok: false, error: err };
      }
    }

    case 'create_favorite': {
      const { localId, signLabel } = op.payload || {};
      if (!localId || !signLabel) return { ok: true };
      const cache = await readFavoritesCache(userId);
      const localItem = (cache.items || []).find((it) => String(it.id) === String(localId));
      if (!localItem) return { ok: true };
      try {
        const created = await createFavorite(signLabel);
        await replaceLocalFavoriteId(userId, localId, created);
        return { ok: true };
      } catch (err) {
        // If server says already exists/conflict, refresh favorites and reconcile.
        if (err instanceof ApiError && (err.status === 409 || err.status === 400 || err.status === 422)) {
          // Drop op; refresh path will reconcile. Keep local item until refresh dedupes.
          return { ok: false, drop: true, error: err };
        }
        if (isNetworkError(err) || isServerError(err)) return { ok: false, error: err };
        if (isClientError(err)) return { ok: false, drop: true, error: err };
        return { ok: false, error: err };
      }
    }

    case 'delete_favorite': {
      const { favoriteId } = op.payload || {};
      if (!favoriteId) return { ok: true };
      if (isLocalId(favoriteId)) {
        await removeLocalFavoriteById(userId, favoriteId);
        await removeFavoriteTombstone(userId, favoriteId);
        return { ok: true };
      }
      try {
        await deleteFavorite(String(favoriteId));
        await removeFavoriteTombstone(userId, favoriteId);
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await removeFavoriteTombstone(userId, favoriteId);
          return { ok: true };
        }
        if (isClientError(err)) return { ok: false, drop: true, error: err };
        return { ok: false, error: err };
      }
    }

    default:
      return { ok: true }; // unknown op
  }
}

export async function syncPendingOperations(userId) {
  const safeUserId = userId == null ? null : String(userId);
  if (!safeUserId) return { ran: false, reason: 'no_user' };
  if (inFlightByUser.get(safeUserId)) return { ran: false, reason: 'in_flight' };

  inFlightByUser.set(safeUserId, true);
  try {
    const queue = await readSyncQueue(safeUserId);
    const remaining = [];

    for (const op of queue.operations || []) {
      if (op?.ambiguous) {
        // Keep ambiguous op for manual/refresh reconciliation; do not auto-run.
        remaining.push(op);
        continue;
      }
      const result = await processOperation(safeUserId, op);
      if (result.ok) {
        // dropped from queue
        continue;
      }
      if (result.drop) {
        // Intentionally drop (invalid/client-side unrecoverable).
        continue;
      }
      if (result.keep) {
        // Kept in queue (e.g. ambiguous history create) but not auto-retried.
        const kept = { ...op, ambiguous: true, lastError: result.error?.message || op.lastError || null, lastErrorCode: result.error?.code || op.lastErrorCode || null };
        remaining.push(kept);
        continue;
      }
      // retry later; keep in queue and stop on network/server failure to preserve order.
      const nextOp = {
        ...op,
        attemptCount: Number(op.attemptCount || 0) + 1,
        lastError: result.error?.message || 'Sync failed',
        lastErrorCode: result.error?.code || null,
      };
      remaining.push(nextOp);
      // preserve order: do not continue past a failed op that may have dependencies.
      const idx = (queue.operations || []).indexOf(op);
      const tail = (queue.operations || []).slice(idx + 1);
      for (const t of tail) {
        if (!remaining.includes(t)) remaining.push(t);
      }
      break;
    }

    await writeSyncQueue(safeUserId, { ...queue, operations: remaining });
    return { ran: true, remaining: remaining.length };
  } finally {
    inFlightByUser.delete(safeUserId);
  }
}

// Merge a server list into local cache (used by screens after refresh).
export async function cacheHistoryFromServer(userId, serverItems, { eventType = null } = {}) {
  // We cache the merged full list (not per-filter) by reading existing and merging.
  const cache = await readHistoryCache(userId);
  const merged = mergeServerHistory(serverItems, cache);
  const next = await writeHistoryCache(userId, { ...cache, items: merged, lastServerSyncAt: new Date().toISOString() });
  // If eventType is provided, caller can filter; we return full merged envelope.
  return next;
}

export async function cacheFavoritesFromServer(userId, serverItems) {
  const cache = await readFavoritesCache(userId);
  const merged = mergeServerFavorites(serverItems, cache);
  const next = await writeFavoritesCache(userId, { ...cache, items: merged, lastServerSyncAt: new Date().toISOString() });
  return next;
}

export async function getCachedHistory(userId) {
  return readHistoryCache(userId);
}

export async function getCachedFavorites(userId) {
  return readFavoritesCache(userId);
}

export { isNetworkError };
