import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);
const read = (k, d) => { try { return window.localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

/** Starts with the light workspace and remembers an explicit appearance choice. */
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => read('bd-theme', 'light'));
  const [collapsed, setCollapsed] = useState(() => read('bd-sidebar', 'false') === 'true');
  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, [theme]);
  useEffect(() => { write('bd-sidebar', String(collapsed)); }, [collapsed]);
  const setTheme = (next) => { setThemeState(next); write('bd-theme', next); };
  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'), collapsed, setCollapsed }}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);
