
import React, {
  createContext,
  useContext,
  useState,
} from 'react';

import {
  COLORS,
  DARK_COLORS,
} from '../constants/layout';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [themeMode, setThemeMode] = useState('bright');

  const isDark = themeMode === 'dark';

  const colors = isDark ? DARK_COLORS : COLORS;

  return (
    <ThemeContext.Provider
      value={{
        themeMode,
        setThemeMode,
        isDark,
        colors,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error(
      'useAppTheme must be used inside ThemeProvider'
    );
  }

  return context;
}
