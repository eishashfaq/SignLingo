
export const COLORS = {
  ivory: '#F8F6EF',
  white: '#FFFFFF',
  softSage: '#E3EBE1',
  mutedSage: '#A3B9A0',
  deepTeal: '#236B65',
  forest: '#173F3B',
  marigold: '#E9AD43',
  terracotta: '#BD5945',
};

// Dark Mode palette
export const DARK_COLORS = {
  ivory: '#121C1B',
  white: '#1D2A28',
  softSage: '#263936',
  mutedSage: '#A3B9A0',
  deepTeal: '#78B8AD',
  forest: '#EAF2EC',
  marigold: '#E9AD43',
  terracotta: '#E17B68',
};

export const SCREEN_HORIZONTAL_MARGIN = 20;

export const TAB_BAR_HEIGHT = 72;
// Keep a small internal constant for any legacy import; visual gap is handled by safe-area insets.
export const TAB_BAR_BOTTOM_MARGIN = 0;

export const TAB_BAR_RESERVED_HEIGHT =
  TAB_BAR_HEIGHT + TAB_BAR_BOTTOM_MARGIN;

export const TAB_BAR_CONTENT_GAP = 24;

export const getTabBarContentPadding = (bottomInset = 0) => {
  return (
    TAB_BAR_RESERVED_HEIGHT +
    Math.max(bottomInset, 0) +
    TAB_BAR_CONTENT_GAP
  );
};
