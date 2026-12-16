import type { CSSProperties } from "react";

const GAP = 8;
/** Room a sidebar menu needs; the widest (service status) is 260px. */
const MENU_ROOM = 260;

/**
 * Where a menu opened from the sidebar goes: just outside the sidebar's right edge
 * (open or collapsed), so it never covers the sidebar's own rows. "top" lines the
 * menu's top up with the button (menus in the list); "bottom" lines up the bottoms
 * (menus in the footer, which grow upward). Used with position: fixed.
 */
export function besideSidebar(button: HTMLElement, align: "top" | "bottom"): CSSProperties {
  const b = button.getBoundingClientRect();
  const sidebar = button.closest(".sidebar")?.getBoundingClientRect();
  let left = (sidebar ? sidebar.right : b.right) + GAP;
  // Phones: the sidebar is a drawer covering most of the screen, so there is no room
  // beside it; keep the menu on screen, ending at the button's right edge.
  if (left + MENU_ROOM > window.innerWidth) left = Math.max(GAP, b.right - MENU_ROOM);
  return align === "top"
    ? { left, top: Math.max(GAP, b.top), maxHeight: window.innerHeight - Math.max(GAP, b.top) - GAP }
    : { left, bottom: Math.max(GAP, window.innerHeight - b.bottom) };
}
