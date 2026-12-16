import { Directory, File, Paths } from 'expo-file-system';

const SCHEMA_VERSION = 1;
const ROOT_DIR_NAME = 'signlingo-offline';
const SHARED_DIR_NAME = '_shared';
const SIGN_OF_DAY_DIR_NAME = 'sign-of-day';
const METADATA_FILE_NAME = 'metadata.json';
const TEMP_PREFIX = '.tmp-';

const inFlightDownloads = new Map();

function nowIso() {
  return new Date().toISOString();
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toSafeToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function fnv1a(input) {
  let hash = 0x811c9dc5;
  const str = String(input || '');
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function getCacheDir() {
  return new Directory(Paths.document, ROOT_DIR_NAME, SHARED_DIR_NAME, SIGN_OF_DAY_DIR_NAME);
}

function getMetadataFile() {
  return new File(getCacheDir(), METADATA_FILE_NAME);
}

function ensureCacheDir() {
  const dir = getCacheDir();
  try {
    dir.create({ intermediates: true, idempotent: true });
  } catch {
    // Best-effort; callers handle read/write failures.
  }
  return dir;
}

function getVideoFile(fileName) {
  if (!fileName || typeof fileName !== 'string') return null;
  return new File(getCacheDir(), fileName);
}

function isNonEmptyFile(file) {
  try {
    return !!file && file.exists && typeof file.size === 'number' && file.size > 0;
  } catch {
    return false;
  }
}

function sanitizeMetadata(input) {
  if (!isPlainObject(input)) return null;
  if (Number(input.schemaVersion) !== SCHEMA_VERSION) return null;

  const selectedDateKey = typeof input.selectedDateKey === 'string' ? input.selectedDateKey : null;
  const word = typeof input.word === 'string' ? input.word.trim() : '';
  const remoteUrl = typeof input.remoteUrl === 'string' ? input.remoteUrl.trim() : '';
  const localFileName = typeof input.localFileName === 'string' ? input.localFileName.trim() : '';

  if (!selectedDateKey || !word || !remoteUrl || !localFileName) return null;
  if (localFileName.includes('/') || localFileName.includes('\\')) return null;

  return {
    schemaVersion: SCHEMA_VERSION,
    selectedDateKey,
    word,
    remoteUrl,
    localFileName,
    downloadedAt: typeof input.downloadedAt === 'string' ? input.downloadedAt : null,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : nowIso(),
  };
}

async function readJsonFile(file) {
  try {
    if (!file || !file.exists) return null;
    const text = await file.text();
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function writeJsonFileAtomic(fileName, data) {
  const dir = ensureCacheDir();
  const file = new File(dir, fileName);
  const tmp = new File(dir, `${TEMP_PREFIX}${fileName}.tmp`);
  const payload = JSON.stringify(data);

  try {
    if (!tmp.exists) {
      tmp.create({ intermediates: true, overwrite: true });
    }
    tmp.write(payload);
    if (file.exists) {
      try {
        file.delete();
      } catch {
        // Continue; move may still replace on some platforms.
      }
    }
    tmp.move(file);
    return true;
  } catch {
    try {
      if (tmp.exists) tmp.delete();
    } catch {
      // Ignore temp cleanup errors.
    }
    try {
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      file.write(payload);
      return true;
    } catch {
      return false;
    }
  }
}

function buildVideoFileName({ remoteUrl, word }) {
  const url = String(remoteUrl || '');
  let ext = '.mp4';
  try {
    const match = url.match(/\.([a-zA-Z0-9]{2,5})(?:\?|#|$)/);
    if (match && match[1]) ext = `.${match[1].toLowerCase()}`;
  } catch {
    // Keep default extension.
  }
  const safeWord = toSafeToken(word) || 'sign';
  return `${safeWord}-${fnv1a(url)}${ext}`;
}

function deleteFileIfExists(file) {
  try {
    if (file && file.exists) file.delete();
  } catch {
    // Ignore cleanup errors.
  }
}

function cleanupObsoleteFiles(keepFileName) {
  const dir = ensureCacheDir();
  let entries = [];
  try {
    entries = dir.list();
  } catch {
    return;
  }

  for (const entry of entries) {
    try {
      if (!entry || typeof entry.name !== 'string') continue;
      const name = entry.name;
      if (name === METADATA_FILE_NAME) continue;
      if (keepFileName && name === keepFileName) continue;
      // Only clean files managed by this cache directory.
      if (name.startsWith(TEMP_PREFIX) || name.endsWith('.mp4') || name.endsWith('.mov') || name.endsWith('.m4v') || name.endsWith('.bak')) {
        if (entry.exists) entry.delete();
      }
    } catch {
      // Ignore individual cleanup failures.
    }
  }
}

function cleanupTempFiles() {
  const dir = ensureCacheDir();
  let entries = [];
  try {
    entries = dir.list();
  } catch {
    return;
  }
  for (const entry of entries) {
    try {
      if (entry && typeof entry.name === 'string' && entry.name.startsWith(TEMP_PREFIX) && entry.exists) {
        entry.delete();
      }
    } catch {
      // Ignore.
    }
  }
}

export async function readSignOfDayCache() {
  const metadata = sanitizeMetadata(await readJsonFile(getMetadataFile()));
  if (!metadata) return null;

  const localFile = getVideoFile(metadata.localFileName);
  if (!isNonEmptyFile(localFile)) {
    // Metadata exists but file is missing/corrupt; remove stale metadata so caller can fall back safely.
    deleteFileIfExists(getMetadataFile());
    return null;
  }

  return {
    ...metadata,
    localUri: localFile.uri,
  };
}

async function writeMetadata(metadata) {
  const safe = sanitizeMetadata(metadata);
  if (!safe) return false;
  return writeJsonFileAtomic(METADATA_FILE_NAME, safe);
}

function getInFlightKey(remoteUrl) {
  return String(remoteUrl || '').trim();
}

export async function ensureSignOfDayCached({ dateKey, word, remoteUrl }) {
  const safeDateKey = typeof dateKey === 'string' ? dateKey : '';
  const safeWord = typeof word === 'string' ? word.trim() : '';
  const safeRemoteUrl = typeof remoteUrl === 'string' ? remoteUrl.trim() : '';

  if (!safeDateKey || !safeWord || !safeRemoteUrl) {
    return { ok: false, reason: 'invalid_input', cache: await readSignOfDayCache() };
  }

  const existing = await readSignOfDayCache();
  if (
    existing &&
    existing.remoteUrl === safeRemoteUrl &&
    existing.localFileName &&
    isNonEmptyFile(getVideoFile(existing.localFileName))
  ) {
    // Same remote video already cached. Refresh metadata date/word if needed without re-downloading.
    if (existing.selectedDateKey !== safeDateKey || existing.word !== safeWord) {
      await writeMetadata({
        ...existing,
        selectedDateKey: safeDateKey,
        word: safeWord,
        updatedAt: nowIso(),
      });
      const refreshed = await readSignOfDayCache();
      return { ok: true, reused: true, cache: refreshed || existing };
    }
    return { ok: true, reused: true, cache: existing };
  }

  const inFlightKey = getInFlightKey(safeRemoteUrl);
  if (inFlightDownloads.has(inFlightKey)) {
    return inFlightDownloads.get(inFlightKey);
  }

  const promise = (async () => {
    ensureCacheDir();
    cleanupTempFiles();

    const localFileName = buildVideoFileName({ remoteUrl: safeRemoteUrl, word: safeWord });
    const finalFile = new File(getCacheDir(), localFileName);
    const tempFile = new File(Paths.cache, `${TEMP_PREFIX}sign-of-day-${Date.now()}-${fnv1a(safeRemoteUrl)}.mp4`);
    const backupFile = new File(getCacheDir(), `${localFileName}.bak`);
    let backupCreated = false;
    let downloadedTempFile = null;

    try {
      deleteFileIfExists(tempFile);

      // expo-file-system v58 static download API. Use the returned File as authoritative.
      downloadedTempFile = await File.downloadFileAsync(safeRemoteUrl, tempFile, { idempotent: true });

      if (!isNonEmptyFile(downloadedTempFile)) {
        throw new Error('Downloaded sign-of-day video was empty.');
      }

      // Promote verified temp file to private app storage.
      // Never replace previous valid cache before new file is verified and finalized.
      if (finalFile.exists) {
        deleteFileIfExists(backupFile);
        await finalFile.move(backupFile);
        backupCreated = true;
      }

      try {
        await downloadedTempFile.move(finalFile);
      } catch (moveError) {
        // Restore previous valid file if promotion fails.
        if (backupCreated && backupFile.exists && !finalFile.exists) {
          try {
            await backupFile.move(finalFile);
            backupCreated = false;
          } catch {
            // Best effort restore; original cache may be unavailable.
          }
        }
        throw moveError;
      }

      if (!isNonEmptyFile(finalFile)) {
        // Restore previous valid file if finalized file is invalid.
        deleteFileIfExists(finalFile);
        if (backupCreated && backupFile.exists) {
          try {
            await backupFile.move(finalFile);
            backupCreated = false;
          } catch {
            // Best effort restore.
          }
        }
        throw new Error('Cached sign-of-day video could not be finalized.');
      }

      const metadata = {
        schemaVersion: SCHEMA_VERSION,
        selectedDateKey: safeDateKey,
        word: safeWord,
        remoteUrl: safeRemoteUrl,
        localFileName,
        downloadedAt: nowIso(),
        updatedAt: nowIso(),
      };

      const wrote = await writeMetadata(metadata);
      if (!wrote) {
        // Keep the valid promoted video in place; metadata can be repaired on next successful run.
        // Do not delete the valid final video or restore an older backup over it.
        throw new Error('Failed to write sign-of-day metadata.');
      }

      if (backupCreated) {
        deleteFileIfExists(backupFile);
      }

      cleanupObsoleteFiles(localFileName);

      return {
        ok: true,
        reused: false,
        cache: {
          ...metadata,
          localUri: finalFile.uri,
        },
      };
    } catch (error) {
      // Never replace previous valid cache on failure. Clean up temp/partial download only.
      deleteFileIfExists(downloadedTempFile || tempFile);
      if (downloadedTempFile && downloadedTempFile.uri !== tempFile.uri) {
        deleteFileIfExists(tempFile);
      }
      // If promotion failed after backup creation, attempt to restore the previous valid file.
      if (backupCreated && backupFile.exists && !isNonEmptyFile(finalFile)) {
        try {
          await backupFile.move(finalFile);
          backupCreated = false;
        } catch {
          // Best effort restore; keep existing cache resolution below.
        }
      }
      const current = await readSignOfDayCache();
      return {
        ok: false,
        reason: 'download_failed',
        error,
        cache: current,
      };
    } finally {
      // If backup remains but final is valid, remove stale backup (best effort).
      if (backupCreated && isNonEmptyFile(finalFile)) {
        deleteFileIfExists(backupFile);
      }
      inFlightDownloads.delete(inFlightKey);
    }
  })();

  inFlightDownloads.set(inFlightKey, promise);
  return promise;
}

export async function resolveSignOfDaySource({ dateKey, word, remoteUrl }) {
  const cache = await readSignOfDayCache();
  const safeWord = typeof word === 'string' ? word.trim() : '';
  const safeRemoteUrl = typeof remoteUrl === 'string' ? remoteUrl.trim() : '';
  const safeDateKey = typeof dateKey === 'string' ? dateKey : '';

  // Prefer a valid local cache for the selected sign's remote URL.
  if (cache && safeRemoteUrl && cache.remoteUrl === safeRemoteUrl && cache.localUri) {
    return {
      word: safeWord || cache.word,
      videoUri: cache.localUri,
      remoteUrl: safeRemoteUrl,
      isCached: true,
      source: 'local-cache',
      cache,
    };
  }

  // If date changed / selected URL is not cached yet, keep showing last successful cached sign
  // while background download attempts to refresh (works offline and avoids blank/failure on rollover).
  if (cache?.localUri) {
    return {
      word: cache.word,
      videoUri: cache.localUri,
      remoteUrl: cache.remoteUrl,
      isCached: true,
      source: 'stale-cache-fallback',
      intendedDateKey: safeDateKey || null,
      intendedWord: safeWord || null,
      intendedRemoteUrl: safeRemoteUrl || null,
      cache,
    };
  }

  // First-ever load (no valid cache): use remote URL so it can load online and then be cached.
  if (safeRemoteUrl) {
    return {
      word: safeWord || '',
      videoUri: safeRemoteUrl,
      remoteUrl: safeRemoteUrl,
      isCached: false,
      source: 'remote',
      cache: null,
    };
  }

  return {
    word: safeWord,
    videoUri: null,
    remoteUrl: null,
    isCached: false,
    source: 'unavailable',
    cache: null,
  };
}
