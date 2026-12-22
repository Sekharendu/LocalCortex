import { NavLink } from "react-router-dom";
import { nav, type NavGroup } from "../nav";

// Guides ("User guide") contain groups ("How it works"), groups contain page
// links. Group names aren't shown (a gap separates groups) but stay as list labels
// for screen readers.
const sections = nav.reduce<{ label: NavGroup["section"]; groups: NavGroup[] }[]>((acc, g) => {
  const last = acc[acc.length - 1];
  if (last && last.label === g.section) last.groups.push(g);
  else acc.push({ label: g.section, groups: [g] });
  return acc;
}, []);

export default function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  return (
    <nav className={`site-sidebar${open ? " open" : ""}`} aria-label="Documentation">
      {sections.map((section) => (
        <div className="sidebar-section" key={section.label}>
          <div className="sidebar-section-label">{section.label}</div>
          {section.groups.map((group) => (
            <div className="sidebar-group" key={group.label}>
              <ul aria-label={group.label}>
                {group.pages.map((page) => (
                  <li key={page.path}>
                    <NavLink
                      to={page.path}
                      end={page.path === "/"}
                      className={({ isActive }) => (isActive ? "active" : undefined)}
                      onClick={onNavigate}
                    >
                      {page.title}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </nav>
  );
}
