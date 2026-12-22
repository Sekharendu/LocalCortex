import { Link } from "react-router-dom";
import Search from "./Search";
import { GitHubIcon, MenuIcon } from "./Icons";
import { GITHUB_URL } from "../nav";

/** The landing page's shooting-star mark (landing/src/components/Logo.tsx). */
function StarMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="2 2.6 12 12" aria-hidden="true">
      <path d="M12.6 4.6 Q8.2 9.4 2.6 13.6 Q7.6 8.8 11.4 3.4 Z" fill="currentColor" opacity="0.55" />
      <circle cx="12" cy="4" r="1.7" fill="currentColor" />
    </svg>
  );
}

export default function Header({ onMenuClick }: { onMenuClick: () => void }) {
  return (
    <header className="site-header">
      <button type="button" className="icon-button sidebar-toggle" aria-label="Open navigation" onClick={onMenuClick}>
        <MenuIcon />
      </button>
      <Link to="/" className="site-logo" aria-label="localcortex docs home">
        <StarMark />
        <span>localcortex</span>
      </Link>
      <div className="site-header-search">
        <Search />
      </div>
      <div className="site-header-actions">
        {/* The landing page lives outside the docs' router base (/docs/), so a plain link. */}
        <a className="header-link" href="/">
          Home
        </a>
        <a className="github-button" href={GITHUB_URL} target="_blank" rel="noreferrer" title="View on GitHub">
          <GitHubIcon />
          <span>GitHub</span>
        </a>
      </div>
    </header>
  );
}
