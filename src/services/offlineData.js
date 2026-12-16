import {
  getHistory,
  getFavorites,
} from './api';
import {
  readHistoryCache,
  writeHistoryCache,
  readFavoritesCache,
  writeFavoritesCache,
  getVisibleHistoryItems,
  getVisibleFavoriteItems,
  createLocalHistoryItem,
  createLocalFavoriteItem,
  enqueueSyncOperation,
  isLocalId,
  mergeServerHistory,
  mergeServerFavorites,
} from './localCache';
import { syncPendingOperations, isNetworkError } from './offlineSync';

function normalizeSignLabel(label) {
  return String(label || '').trim().toLowerCase();
}

function isSafeUserId(userId) {
  return userId != null && String(userId).trim() !== '';
}

export async function loadHistoryOfflineFirst({ userId, eventType = null, limit = 50, offset = 0 }) {
  if (!isSafeUserId(userId)) {
    return { items: [], total: 0, source: 'none' };
  }

  const cache = await readHistoryCache(userId);
  const visible = getVisibleHistoryItems(cache, eventType);
  const localTotal = visible.length;

  // Return cached immediately; caller may trigger background refresh.
  return {
    items: visible.slice(offset, offset + limit),
    total: localTotal,
    source: 'cache',
    cache,
  };
}

export async function refreshHistoryFromServer({ userId, eventType = null, limit = 50, offset = 0 }) {
  if (!isSafeUserId(userId)) {
    return { items: [], total: 0, source: 'none' };
  }
  // Sync pending ops first (best effort) so server refresh doesn't resurrect deletions.
  await syncPendingOperations(String(userId));
  const response = await getHistory({ limit, offset, eventType });
  const serverItems = Array.isArray(response?.items) ? response.items : [];
  // Merge into full cache (we only fetched a page; keep existing cached items not in page).
  const cache = await readHistoryCache(userId);
  const mergedPageAware = mergeHistoryPageIntoCache(cache, serverItems, eventType);
  const saved = await writeHistoryCache(userId, {
    ...cache,
    items: mergedPageAware,
    lastServerSyncAt: new Date().toISOString(),
  });
  const visible = getVisibleHistoryItems(saved, eventType);
  // total: prefer server total when unfiltered full fetch; otherwise use visible count / server total fallback.
  const total = typeof response?.total === 'number'
    ? Math.max(response.total, visible.length)
    : visible.length;
  return { items: visible.slice(offset, offset + limit), total, source: 'server', cache: saved };
}

function mergeHistoryPageIntoCache(cache, serverItems, eventType) {
  const existing = Array.isArray(cache?.items) ? cache.items : [];
  const tombstones = cache?.tombstones || {};
  // Start from mergeServerHistory for this page to dedupe pending locals vs server.
  const mergedPage = mergeServerHistory(serverItems, { ...cache, items: existing });
  // Keep items from other event types / not in fetched page that are still pending/local or not replaced.
  const serverIds = new Set((serverItems || []).map((it) => String(it?.id)));
  const mergedIds = new Set(mergedPage.map((it) => String(it.id)));
  const carryOver = existing.filter((item) => {
    const id = String(item?.id);
    if (mergedIds.has(id)) return false;
    if (tombstones[id]) return false;
    // Keep local pending/ambiguous items.
    if (isLocalId(id) || item?._pending || item?._syncAmbiguous) return true;
    // If we refreshed a filtered page, keep items outside that filter.
    if (eventType && item?.event_type !== eventType) return true;
    // For same filter full refresh (offset 0, limit>=50 typical), drop server-backed items not returned.
    // But we only know a page; to avoid accidental loss, keep server-backed items when page may be partial.
    // History screen uses limit 50 offset 0: safe to drop missing server-backed items for that filter.
    if (serverIds.has(id)) return false;
    // If server-backed and not in returned page for the same filter, assume deleted on server.
    if (!eventType || item?.event_type === eventType) return false;
    return true;
  });
  return [...mergedPage, ...carryOver];
}

export async function createHistoryOfflineFirst({ userId, eventType, resultLabel, confidence = null, metadata = null }) {
  if (!isSafeUserId(userId)) return null;
  const localItem = createLocalHistoryItem({ userId: String(userId), eventType, resultLabel, confidence, metadata });
  if (!localItem) return null;
  const cache = await readHistoryCache(userId);
  const next = await writeHistoryCache(userId, {
    ...cache,
    items: [localItem, ...(cache.items || [])],
  });
  await enqueueSyncOperation(String(userId), {
    type: 'create_history',
    payload: {
      localId: localItem.id,
      eventType,
      resultLabel,
      confidence,
      metadata: localItem.metadata ?? metadata ?? null,
      createdAt: localItem.created_at,
    },
  });
  // Best-effort immediate sync; failure keeps queue.
  syncPendingOperations(String(userId)).catch(() => {});
  return { item: localItem, cache: next };
}

export async function deleteHistoryItemOfflineFirst({ userId, historyId }) {
  if (!isSafeUserId(userId) || !historyId) return;
  const idStr = String(historyId);
  const cache = await readHistoryCache(userId);
  const tombstones = { ...(cache.tombstones || {}), [idStr]: new Date().toISOString() };
  const items = (cache.items || []).filter((it) => String(it.id) !== idStr);
  await writeHistoryCache(userId, { ...cache, items, tombstones });
  if (isLocalId(idStr)) {
    // Also remove any pending create op for this local item.
    const { readSyncQueue, writeSyncQueue } = await import('./localCache');
    const q = await readSyncQueue(String(userId));
    q.operations = (q.operations || []).filter((op) => !(op.type === 'create_history' && String(op.payload?.localId) === idStr));
    await writeSyncQueue(String(userId), q);
  } else {
    await enqueueSyncOperation(String(userId), { type: 'delete_history_item', payload: { historyId: idStr } });
  }
  syncPendingOperations(String(userId)).catch(() => {});
}

export async function deleteHistoryItemsOfflineFirst({ userId, historyIds }) {
  const ids = Array.isArray(historyIds) ? historyIds.map(String).filter(Boolean) : [];
  if (!isSafeUserId(userId) || ids.length === 0) return { deletedIds: [], failedIds: [] };
  try {
    for (const id of ids) {
      // sequential to keep local cache consistent
      await deleteHistoryItemOfflineFirst({ userId, historyId: id });
    }
    return { deletedIds: ids, failedIds: [] };
  } catch {
    // Local deletion should not normally fail; if it does, report none deleted.
    return { deletedIds: [], failedIds: ids };
  }
}

export async function clearHistoryOfflineFirst({ userId }) {
  if (!isSafeUserId(userId)) return;
  const cache = await readHistoryCache(userId);
  // Tombstone all known server-backed IDs so refresh cannot resurrect them.
  const tombstones = { ...(cache.tombstones || {}) };
  for (const item of cache.items || []) {
    const id = String(item.id);
    if (!isLocalId(id)) tombstones[id] = new Date().toISOString();
  }
  // Remove pending create_history ops (local-only items being cleared).
  const { readSyncQueue, writeSyncQueue } = await import('./localCache');
  const q = await readSyncQueue(String(userId));
  q.operations = (q.operations || []).filter((op) => op.type !== 'create_history' && op.type !== 'delete_history_item' && op.type !== 'clear_history');
  q.operations.push({
    opId: `op_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    type: 'clear_history',
    payload: { requestedAt: new Date().toISOString() },
    createdAt: new Date().toISOString(),
    attemptCount: 0,
  });
  await writeSyncQueue(String(userId), q);
  await writeHistoryCache(userId, { ...cache, items: [], tombstones });
  syncPendingOperations(String(userId)).catch(() => {});
}

export async function loadFavoritesOfflineFirst({ userId, limit = 100, offset = 0 }) {
  if (!isSafeUserId(userId)) return { items: [], total: 0, source: 'none' };
  const cache = await readFavoritesCache(userId);
  const visible = getVisibleFavoriteItems(cache);
  return { items: visible.slice(offset, offset + limit), total: visible.length, source: 'cache', cache };
}

export async function refreshFavoritesFromServer({ userId, limit = 100, offset = 0 }) {
  if (!isSafeUserId(userId)) return { items: [], total: 0, source: 'none' };
  await syncPendingOperations(String(userId));
  const response = await getFavorites({ limit, offset });
  const serverItems = Array.isArray(response?.items) ? response.items : [];
  const cache = await readFavoritesCache(userId);
  const merged = mergeServerFavorites(serverItems, cache);
  const saved = await writeFavoritesCache(userId, {
    ...cache,
    items: merged,
    lastServerSyncAt: new Date().toISOString(),
  });
  const visible = getVisibleFavoriteItems(saved);
  return { items: visible.slice(offset, offset + limit), total: visible.length, source: 'server', cache: saved };
}

export async function createFavoriteOfflineFirst({ userId, signLabel }) {
  if (!isSafeUserId(userId)) return { created: null, duplicate: false };
  const normalized = normalizeSignLabel(signLabel);
  const cache = await readFavoritesCache(userId);
  const visible = getVisibleFavoriteItems(cache);
  const existing = visible.find((it) => normalizeSignLabel(it.sign_label) === normalized);
  if (existing) {
    return { created: existing, duplicate: true, cache };
  }
  const localItem = createLocalFavoriteItem({ userId: String(userId), signLabel: String(signLabel).trim() });
  if (!localItem) return { created: null, duplicate: false };
  const next = await writeFavoritesCache(userId, { ...cache, items: [localItem, ...(cache.items || [])] });
  await enqueueSyncOperation(String(userId), {
    type: 'create_favorite',
    payload: { localId: localItem.id, signLabel: localItem.sign_label },
  });
  syncPendingOperations(String(userId)).catch(() => {});
  return { created: localItem, duplicate: false, cache: next };
}

export async function deleteFavoriteOfflineFirst({ userId, favoriteId, signLabel = null }) {
  if (!isSafeUserId(userId) || !favoriteId) return;
  const idStr = String(favoriteId);
  const cache = await readFavoritesCache(userId);
  const tombstones = { ...(cache.tombstones || {}), [idStr]: new Date().toISOString() };
  // If deleting by label for local pending duplicate cleanup.
  const items = (cache.items || []).filter((it) => String(it.id) !== idStr);
  await writeFavoritesCache(userId, { ...cache, items, tombstones });

  if (isLocalId(idStr)) {
    const { readSyncQueue, writeSyncQueue } = await import('./localCache');
    const q = await readSyncQueue(String(userId));
    q.operations = (q.operations || []).filter((op) => !(op.type === 'create_favorite' && String(op.payload?.localId) === idStr));
    // also drop pending delete for same local id
    q.operations = q.operations.filter((op) => !(op.type === 'delete_favorite' && String(op.payload?.favoriteId) === idStr));
    await writeSyncQueue(String(userId), q);
  } else {
    await enqueueSyncOperation(String(userId), { type: 'delete_favorite', payload: { favoriteId: idStr, signLabel } });
  }
  syncPendingOperations(String(userId)).catch(() => {});
}

export async function getFavoriteBySignLabelOfflineFirst({ userId, signLabel }) {
  if (!isSafeUserId(userId)) return null;
  const cache = await readFavoritesCache(userId);
  const visible = getVisibleFavoriteItems(cache);
  const normalized = normalizeSignLabel(signLabel);
  return visible.find((it) => normalizeSignLabel(it.sign_label) === normalized) || null;
}

export async function getCachedHistoryTotal({ userId }) {
  const cache = await readHistoryCache(userId);
  return getVisibleHistoryItems(cache).length;
}

export async function getCachedFavoritesTotal({ userId }) {
  const cache = await readFavoritesCache(userId);
  return getVisibleFavoriteItems(cache).length;
}

export { syncPendingOperations, isNetworkError };
