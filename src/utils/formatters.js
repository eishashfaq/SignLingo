export function computeDaysActive(createdAt) {
  if (!createdAt) return 1;
  const createdMs = new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return 1;
  const diffDays = Math.floor((Date.now() - createdMs) / (24 * 60 * 60 * 1000)) + 1;
  return Math.max(1, diffDays);
}

export function formatEventTypeLabel(eventType) {
  if (eventType === 'isolated_asl_recognition') {
    return 'Sign to Text';
  }
  if (eventType === 'text_to_sign') {
    return 'Text to Sign';
  }
  return 'Activity';
}

export function formatEventTypeIcon(eventType) {
  if (eventType === 'isolated_asl_recognition') {
    return 'videocam-outline';
  }
  if (eventType === 'text_to_sign') {
    return 'hand-left-outline';
  }
  return 'chatbubble-outline';
}

export function formatTimestamp(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
