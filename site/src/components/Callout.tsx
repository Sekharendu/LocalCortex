import type { ReactNode } from "react";
import { InfoIcon, WarningIcon } from "./Icons";

// A rounded, softly tinted box (lavender for notes, gold for warnings) with an
// icon on the left. No label, as on agentskills.io: the tint and icon say which it is.
export function Callout({ type = "note", children }: { type?: "note" | "warning"; children: ReactNode }) {
  return (
    <div className={`callout callout-${type}`}>
      {type === "warning" ? <WarningIcon className="callout-icon" aria-hidden /> : <InfoIcon className="callout-icon" aria-hidden />}
      <div className="callout-content">
        <div className="callout-body">{children}</div>
      </div>
    </div>
  );
}
