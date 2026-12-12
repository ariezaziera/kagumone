"use client";

import { Plus, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { buttonClass, iconButtonClass } from "@/components/ui";

/**
 * Keeps a create form out of the way until it is asked for: from its own button,
 * from any link ending in #id, or by opening the page with that hash.
 * The form stays mounted, so closing the panel does not lose what was typed.
 */
export function Drawer({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const close = useCallback(() => {
    setOpen(false);
    if (window.location.hash === `#${id}`) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [id]);

  useEffect(() => {
    const fromHash = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    const fromClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a");
      if (link?.getAttribute("href")?.endsWith(`#${id}`)) setOpen(true);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", fromClick);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", fromClick);
    };
  }, [id, pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <>
      <button type="button" className={buttonClass("primary", "kagum-drawer-trigger")} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden /> {label}
      </button>
      <div id={id} className={open ? "kagum-drawer is-open" : "kagum-drawer"} role="dialog" aria-modal="true" aria-label={label}>
        <button type="button" className="kagum-drawer-backdrop" aria-label="Close" tabIndex={-1} onClick={close} />
        <div className="kagum-drawer-panel">
          <div className="mb-2 flex justify-end">
            <button type="button" className={iconButtonClass("h-9 w-9 bg-surface shadow-[var(--shadow-card)]")} aria-label="Close" onClick={close}>
              <X size={18} aria-hidden />
            </button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}
