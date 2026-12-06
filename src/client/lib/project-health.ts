import { itemMark, type Mark } from "@/client/lib/describe";
import type { InboxItem, ProjectRow } from "@/shared/types";

/** The worst thing tend noticed in the project, with the brief's marks; only your own todos left is "yours". */
export type Health = "broken" | "serious" | "minor" | "yours" | "done";

export const HEALTH_ORDER: Health[] = ["broken", "serious", "minor", "yours", "done"];

/** A project's mark is the mark of its worst item; "yours" is the todo box, since only your todos are left. */
export const HEALTH_MARK: Record<Health, { kind: Mark; label: string }> = {
  broken: { kind: "broken", label: "Something here is broken" },
  serious: { kind: "serious", label: "tend noticed something serious here" },
  minor: { kind: "minor", label: "tend noticed something worth a look here" },
  yours: { kind: "todo", label: "Only your todos are left here" },
  done: { kind: "done", label: "Nothing on the plate" },
};

export function projectHealth(project: ProjectRow, items: InboxItem[]): Health {
  if (project.facts?.error) return "broken";
  const mine = items.filter((item) => item.project === project.slug);
  const marks = new Set(mine.map(itemMark));
  for (const mark of ["broken", "serious", "minor"] as const) if (marks.has(mark)) return mark;
  return mine.length > 0 ? "yours" : "done";
}

/** Active projects, the one in the worst state first. */
export function activeWorstFirst(projects: ProjectRow[], items: InboxItem[]): ProjectRow[] {
  const rank = (project: ProjectRow): number => HEALTH_ORDER.indexOf(projectHealth(project, items));
  return projects.filter((project) => project.status === "active").sort((first, second) => rank(first) - rank(second));
}
