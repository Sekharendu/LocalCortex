import type { SVGProps } from "react";

// Inline stroke icons (24px grid), so there's no icon library to ship.
function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement>;

export const NewChatIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Icon>
);
export const MenuIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 7h16M4 12h16M4 17h10" />
  </Icon>
);
export const ArrowUpIcon = (p: P) => (
  <Icon strokeWidth="2.2" {...p}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </Icon>
);
export const ArrowDownIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 5v14M19 12l-7 7-7-7" />
  </Icon>
);
export const StopIcon = (p: P) => (
  <Icon {...p}>
    <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" />
  </Icon>
);
export const CopyIcon = (p: P) => (
  <Icon {...p}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </Icon>
);
export const CheckIcon = (p: P) => (
  <Icon {...p}>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);
export const PencilIcon = (p: P) => (
  <Icon {...p}>
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Icon>
);
export const TrashIcon = (p: P) => (
  <Icon {...p}>
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
  </Icon>
);
export const FileIcon = (p: P) => (
  <Icon {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2v6h6" />
  </Icon>
);
export const AlertIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v4M12 16h.01" />
  </Icon>
);
export const RetryIcon = (p: P) => (
  <Icon {...p}>
    <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" />
    <path d="M3 21v-5h5" />
  </Icon>
);
export const CloseIcon = (p: P) => (
  <Icon {...p}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);
export const UploadIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 16V4M7 9l5-5 5 5" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </Icon>
);
export const LibraryIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z" />
    <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H19v-3" />
  </Icon>
);
export const PlusIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const FilterIcon = (p: P) => (
  <Icon {...p}>
    <path d="M4 6h16M7 12h10M10 18h4" />
  </Icon>
);
export const ChevronIcon = (p: P) => (
  <Icon {...p}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);
export const ChevronDownIcon = (p: P) => (
  <Icon {...p}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);
export const MoreIcon = (p: P) => (
  <Icon {...p}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Icon>
);
/* Old Space icon (a folder); a Space is not a folder, so it is now a planet.
export const SpaceIcon = (p: P) => (
  <Icon {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </Icon>
);
*/

// Planet, from Fluent UI System Icons (planet-20-regular and planet-20-filled, https://www.shadcn.io/icons/fluent;
// MIT licence, (c) Microsoft Corporation). Fluent draws its lines as filled outlines about
// 1 unit thick on a 20 grid; a 0.65 stroke around the outline brings them to ~1.65 units,
// the same weight as the stroke-2 lucide icons beside it (2 on a 24 grid).
const PLANET_REGULAR =
  "M10 3.5a6.5 6.5 0 0 0-6.468 7.153c-.5.053-.818.011-1.009-.059a7.6 7.6 0 0 1 .018-1.38c-.827.123-1.327.571-1.484.98a.78.78 0 0 0 .04.68c.122.22.385.47.889.657c.61.226 1.568.198 2.922-.147c1.334-.34 2.973-.966 4.892-1.839c1.941-.882 3.64-1.537 5.055-1.898c1.397-.357 2.605-.452 3.512-.116c.661.245 1.144.626 1.409 1.109c.267.488.284 1.03.1 1.518c-.342.903-1.324 1.57-2.596 1.654a7.503 7.503 0 0 1-13.823 1.856a9 9 0 0 0 1.088-.132a6.5 6.5 0 0 0 11.923-4.19c.5-.052.819-.01 1.009.06a7.6 7.6 0 0 1-.018 1.383c.828-.123 1.326-.573 1.48-.984a.8.8 0 0 0-.04-.684c-.121-.22-.382-.468-.879-.652c-.61-.226-1.565-.198-2.917.147c-1.333.34-2.97.967-4.89 1.84c-1.94.882-3.64 1.536-5.058 1.897c-1.4.357-2.609.452-3.516.116c-.666-.247-1.152-.63-1.418-1.113a1.78 1.78 0 0 1-.098-1.52c.345-.899 1.33-1.56 2.597-1.646a7.503 7.503 0 0 1 13.824-1.858a9 9 0 0 0-1.089.132A6.5 6.5 0 0 0 10 3.5";
const PLANET_FILLED =
  "M2.72 8.19a7.503 7.503 0 0 1 13.824-1.858c-.668.035-1.358.167-2.047.349c-1.222.323-2.628.858-4.207 1.548l-.004-.008l-.91.414c-1.909.867-3.437 1.466-4.64 1.784c-1.244.329-1.9.29-2.213.175a7.6 7.6 0 0 1 .018-1.38c-.826.124-1.326.572-1.482.98a.78.78 0 0 0 .04.68c.121.22.385.47.889.657c.61.226 1.567.198 2.921-.147c1.335-.34 2.974-.966 4.893-1.839c1.941-.882 3.639-1.536 5.055-1.898c1.397-.357 2.604-.452 3.512-.116c.66.245 1.143.626 1.408 1.109c.268.488.284 1.03.1 1.519c-.341.902-1.325 1.57-2.597 1.653a7.503 7.503 0 0 1-13.823 1.856c.667-.035 1.357-.167 2.046-.349c1.222-.323 2.628-.858 4.207-1.548l.004.008l.91-.414c1.909-.867 3.437-1.466 4.64-1.784c1.244-.329 1.9-.29 2.213-.175a7.6 7.6 0 0 1-.018 1.383c.83-.122 1.327-.573 1.482-.984a.8.8 0 0 0-.04-.684c-.121-.22-.382-.468-.879-.652c-.61-.226-1.566-.198-2.918.147c-1.332.34-2.97.967-4.888 1.84c-1.942.882-3.642 1.536-5.06 1.898c-1.399.356-2.608.45-3.516.115c-.665-.247-1.15-.63-1.417-1.113a1.78 1.78 0 0 1-.098-1.52c.344-.898 1.328-1.56 2.595-1.646";

// `filled` (planet-20-filled) marks a closed Space; the outline marks an open one.
export const SpaceIcon = ({ size = 16, filled = false, ...p }: P & { size?: number; filled?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" stroke="currentColor"
    strokeWidth="0.65" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d={filled ? PLANET_FILLED : PLANET_REGULAR} />
  </svg>
);
