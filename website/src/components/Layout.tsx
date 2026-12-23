import { NavLink, Outlet, Link } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { cn } from "../lib/utils";

const NAV = [
  { to: "/", label: "Home" },
  { to: "/library", label: "Library" },
  { to: "/checklists", label: "Checklists" },
  { to: "/arena", label: "3D Gate Room" },
  { to: "/upload", label: "Uploader" },
  { to: "/about", label: "About" },
];

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2">
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-cyan-600 to-teal-600 text-sm font-black text-white">
        G
      </span>
      <span className="bg-gradient-to-r from-cyan-600 to-teal-600 bg-clip-text text-lg font-extrabold text-transparent">
        Gatehouse Academy
      </span>
      <span className="hidden rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold tracking-wide text-slate-600 sm:inline">
        DRAFT EDITION
      </span>
    </Link>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                    isActive ? "bg-cyan-50 text-cyan-800" : "text-slate-600 hover:bg-slate-100",
                  )
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <button
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {open && (
          <nav className="border-t border-slate-100 bg-white px-4 pb-3 pt-1 md:hidden" aria-label="Mobile">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "block rounded-lg px-3 py-2 text-sm font-medium",
                    isActive ? "bg-cyan-50 text-cyan-800" : "text-slate-600",
                  )
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white/70">
        <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-slate-500">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold text-slate-700">Guardrails for AI Agents — Enforcing Policy Where the Action Happens</p>
              <p>Draft Edition · Sean Wong · Grounded in open-source tooling.</p>
            </div>
            <div className="flex gap-4">
              <Link to="/library" className="hover:underline">Library</Link>
              <Link to="/arena" className="hover:underline">3D Gate Room</Link>
              <Link to="/about" className="hover:underline">About</Link>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            All scenarios, café numbers and incident composites are sample data built for teaching. Version numbers,
            ports and API shapes cited from open-source projects come from those projects' own documentation. A pass in
            evaluation is evidence, not a safety certificate.
          </p>
        </div>
      </footer>
    </div>
  );
}
