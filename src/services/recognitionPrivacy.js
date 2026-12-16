import * as FileSystem from 'expo-file-system/legacy';

const TEMP_PREFIX = 'signlingo-asl-';

function isTempRecognitionFile(uri) {
  if (typeof uri !== 'string') return false;
  return uri.includes(TEMP_PREFIX);
}

export async function cleanupRecognitionTempFiles() {
  try {
    const cacheDir = FileSystem.cacheDirectory;
    if (!cacheDir) return { deleted: 0 };

    const entries = await FileSystem.readDirectoryAsync(cacheDir);
    const targets = entries.filter((name) => name.startsWith(TEMP_PREFIX));
    await Promise.all(
      targets.map(async (name) => {
        try {
          await FileSystem.deleteAsync(cacheDir + name, { idempotent: true });
        } catch {
          // best-effort cleanup
        }
      })
    );
    return { deleted: targets.length };
  } catch {
    return { deleted: 0 };
  }
}

export async function deleteTempVideoAsync(uri) {
  if (!isTempRecognitionFile(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // best-effort; never block UI
  }
}

/**
 * Copies a camera recording into app-private cache with a known prefix so it can
 * be cleaned up on restart/failure. The original camera URI is also removed when possible.
 */
export async function moveToPrivateTempAsync(sourceUri) {
  if (typeof sourceUri !== 'string' || !sourceUri) {
    throw new Error('Recording URI is missing.');
  }
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) return sourceUri;

  const extMatch = sourceUri.match(/\.([a-zA-Z0-9]+)(?:\?.*)?$/);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.mp4';
  const dest = `${cacheDir}${TEMP_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;

  await FileSystem.copyAsync({ from: sourceUri, to: dest });

  // Remove the original camera temp file when it's not already our managed file.
  if (sourceUri !== dest && !isTempRecognitionFile(sourceUri)) {
    try {
      await FileSystem.deleteAsync(sourceUri, { idempotent: true });
    } catch {
      // ignore; we still have our managed copy
    }
  }

  return dest;
}

export function isRecognitionTempUri(uri) {
  return isTempRecognitionFile(uri);
}

export function getPrivacyNote() {
  return 'Video is processed on this device only. It is not uploaded to any server.';
}
