import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Resolve a path under the deployed base (works on "/" and on "/repo-name/").
 *  Never hardcode absolute asset paths — GitHub Pages serves under /<repo>/. */
export function withBase(p: string) {
  const b = import.meta.env.BASE_URL; // e.g. "/" or "/guardrails-academy/"
  return (b.endsWith("/") ? b : b + "/") + p.replace(/^\//, "");
}
