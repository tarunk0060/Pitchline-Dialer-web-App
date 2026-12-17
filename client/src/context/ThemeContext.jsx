import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);
const read = (k, d) => { try { return window.localStorage.getItem(k) ?? d; } catch { return d; } };
const write = (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
const systemTheme = () => { try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; } };

/** Follows the OS appearance until the user picks a theme explicitly. */
export function ThemeProvider({ children }) {
  const [chosen, setChosen] = useState(() => read('bd-theme', null));
  const [system, setSystem] = useState(systemTheme);
  const [collapsed, setCollapsed] = useState(() => read('bd-sidebar', 'false') === 'true');
  const theme = chosen || system;
  useEffect(() => {
    let mq;
    try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return undefined; }
    const on = (e) => setSystem(e.matches ? 'dark' : 'light');
    if (mq.addEventListener) mq.addEventListener('change', on);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', on); };
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, [theme]);
  useEffect(() => { write('bd-sidebar', String(collapsed)); }, [collapsed]);
  const setTheme = (t) => { setChosen(t); write('bd-theme', t); };
  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'), collapsed, setCollapsed }}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);
