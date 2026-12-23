// shadcn/ui-style primitives — copy-in source, cva + tailwind-merge, radix behavior
// where interaction demands it (dialog, tabs, progress).
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import * as ProgressPrimitive from "@radix-ui/react-progress";
import { cn } from "../lib/utils";

/* ---------------------------------- Button --------------------------------- */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-cyan-600 disabled:pointer-events-none disabled:opacity-50 px-4 py-2",
  {
    variants: {
      variant: {
        default: "bg-gradient-to-r from-cyan-600 to-teal-600 text-white shadow hover:opacity-90",
        outline: "border border-slate-300 bg-white/70 hover:bg-slate-100 text-slate-800",
        ghost: "hover:bg-slate-200/60 text-slate-700",
        success: "bg-emerald-600 text-white hover:bg-emerald-700",
        danger: "bg-rose-600 text-white hover:bg-rose-700",
      },
      size: { default: "", sm: "px-3 py-1.5 text-xs", lg: "px-6 py-3 text-base" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);
export interface ButtonProps extends React.ComponentProps<"button">, VariantProps<typeof buttonVariants> {}
export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

/* ----------------------------------- Card ---------------------------------- */
export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-2xl border border-slate-200 bg-white/85 p-5 shadow-sm backdrop-blur", className)} {...props} />;
}

/* ---------------------------------- Badge ---------------------------------- */
export function Badge({ className, tone = "slate", ...props }: React.ComponentProps<"span"> & { tone?: "slate" | "green" | "red" | "indigo" | "amber" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        {
          slate: "bg-slate-200 text-slate-700",
          green: "bg-emerald-100 text-emerald-800",
          red: "bg-rose-100 text-rose-800",
          indigo: "bg-cyan-100 text-cyan-800",
          amber: "bg-amber-100 text-amber-800",
        }[tone],
        className,
      )}
      {...props}
    />
  );
}

/* ---------------------------------- Input ---------------------------------- */
export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "w-full rounded-xl border border-slate-300 bg-white/80 px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-cyan-500/40",
        className,
      )}
      {...props}
    />
  );
}
export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "w-full rounded-xl border border-slate-300 bg-white/80 px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-cyan-500/40",
        className,
      )}
      {...props}
    />
  );
}

/** Styled native select (shadcn-like look without extra dependencies). */
export function SelectLike({ value, onChange, options, className, id }: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  id?: string;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "w-full rounded-xl border border-slate-300 bg-white/80 px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-cyan-500/40",
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

/* --------------------------------- Progress -------------------------------- */
export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <ProgressPrimitive.Root
      value={value}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-slate-200", className)}
    >
      <ProgressPrimitive.Indicator
        className="h-full rounded-full bg-gradient-to-r from-cyan-600 to-teal-600 transition-all duration-300"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

/* ----------------------------------- Tabs ---------------------------------- */
export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn("inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow",
        className,
      )}
      {...props}
    />
  );
}
export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("mt-4 focus-visible:outline-none", className)} {...props} />;
}

/* ---------------------------------- Dialog --------------------------------- */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export function DialogContent({ className, children, title, ...props }: React.ComponentProps<typeof DialogPrimitive.Content> & { title: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[92vw] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl focus-visible:outline-none",
          className,
        )}
        {...props}
      >
        <DialogPrimitive.Title className="mb-2 text-lg font-bold">{title}</DialogPrimitive.Title>
        {children}
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
          ✕
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* --------------------------------- Switch ---------------------------------- */
/** A styled toggle switch (used by the Gate Room policy panel). */
export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition",
        checked ? "border-emerald-300 bg-emerald-50/70" : "border-slate-200 bg-white hover:border-cyan-300",
      )}
    >
      <span>
        <span className="font-semibold text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <span className={cn("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-emerald-500" : "bg-slate-300")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </span>
    </button>
  );
}
