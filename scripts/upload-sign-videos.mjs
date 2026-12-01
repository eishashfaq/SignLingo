
import fs from 'node:fs';
import path from 'node:path';

const PROJECT_URL = 'https://fwcrpqpiqlsaapxrlsfq.supabase.co';
const BUCKET = 'signlingo-sign-videos';
const VIDEO_ROOT = path.resolve('assets/videos/library/data');
const MAPPING_FILE = path.resolve('src/data/signVideos.js');
const ENV_FILE = path.resolve('.env');

function getSecretKey() {
  if (!fs.existsSync(ENV_FILE)) {
    throw new Error('Root .env file not found.');
  }

  const env = fs.readFileSync(ENV_FILE, 'utf8');
  const match = env.match(
    /^\s*SUPABASE_SERVICE_ROLE_KEY\s*=\s*(.*?)\s*$/m
  );

  if (!match) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing from .env.');
  }

  const key = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');

  if (!key || key.includes('PASTE_YOUR_SECRET')) {
    throw new Error('The Supabase secret key has not been configured.');
  }

  return key;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function uploadFile(filePath, objectPath, key) {
  const url = `${PROJECT_URL}/storage/v1/object/${BUCKET}/` +
    objectPath.split('/').map(encodeURIComponent).join('/');

  const file = fs.readFileSync(filePath);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          apikey: key,
          'Content-Type': 'video/mp4',
          'Cache-Control': 'max-age=3600',
          'x-upsert': 'true'
        },
        body: file
      });

      if (response.ok) return;

      const error = await response.text();

      if (response.status < 500 && response.status !== 429) {
        throw new Error(`HTTP ${response.status}: ${error}`);
      }

      if (attempt === 3) {
        throw new Error(`HTTP ${response.status}: ${error}`);
      }
    } catch (error) {
      if (attempt === 3) throw error;
    }

    await delay(attempt * 1500);
  }
}

async function main() {
  const key = getSecretKey();

  if (!fs.existsSync(MAPPING_FILE) || !fs.existsSync(VIDEO_ROOT)) {
    throw new Error('Video mapping or video folder was not found.');
  }

  const content = fs.readFileSync(MAPPING_FILE, 'utf8');
  const matches = [
    ...content.matchAll(/getSignVideoUrl\("([^"]+)"\)/g)
  ];

  if (matches.length !== 201) {
    throw new Error(`Expected 201 mappings, found ${matches.length}.`);
  }

  const files = matches.map(match => {
    const relativePath = match[1].replaceAll('/', path.sep);
    const fullPath = path.join(VIDEO_ROOT, relativePath);

    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing local video: ${match[1]}`);
    }

    return { fullPath, objectPath: match[1] };
  });

  console.log(`Found ${files.length} videos.`);
  console.log('Starting Supabase upload...\n');

  let successful = 0;
  const failed = [];

  for (const file of files) {
    try {
      await uploadFile(file.fullPath, file.objectPath, key);
      successful++;
      console.log(`[${successful}/${files.length}] Uploaded: ${file.objectPath}`);
    } catch (error) {
      failed.push({ path: file.objectPath, error: error.message });
      console.error(`FAILED: ${file.objectPath} — ${error.message}`);
    }
  }

  console.log('\n========== UPLOAD REPORT ==========');
  console.log(`Total videos: ${files.length}`);
  console.log(`Successful: ${successful}`);
  console.log(`Failed: ${failed.length}`);

  if (failed.length) {
    console.log('\nFailed files:');
    for (const item of failed) {
      console.log(`${item.path}: ${item.error}`);
    }
    process.exitCode = 1;
  } else {
    console.log('\nAll 201 videos uploaded successfully!');
  }
}

main().catch(error => {
  console.error('\nUpload stopped:', error.message);
  process.exitCode = 1;
});
