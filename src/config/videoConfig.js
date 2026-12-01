
const VIDEO_BASE_URL = (
  process.env.EXPO_PUBLIC_SIGN_VIDEO_BASE_URL || ''
).trim().replace(/\/+$/, '');

export function getSignVideoUrl(videoPath) {
  if (!VIDEO_BASE_URL || !videoPath) {
    return null;
  }

  return `${VIDEO_BASE_URL}/${videoPath.replace(/^\/+/, '')}`;
}
