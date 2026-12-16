import { useEffect, useState } from "react";
import { SunIcon, MoonIcon } from "./Icons";

type Theme = "light" | "dark";

// The page's theme is set before first paint by the inline script in index.html
// (stored choice, else the system preference). The pre-rendered HTML can't know
// it, so the button renders as "dark" first, like the server did, and picks up
// the real theme after hydration; reading it during render made the light
// theme fail hydration (React error #418).
function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setTheme(currentTheme());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Per-viewer convenience only; nothing breaks if it can't be saved.
    }
  }, [theme, ready]);

  return (
    <button
      type="button"
      className="icon-button"
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
    >
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
