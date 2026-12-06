import type { ReactElement } from "react";
import type { ProjectRow } from "@/shared/types";

interface SidebarProps {
  projects: ProjectRow[];
  filter: string | null;
  onFilter: (slug: string | null) => void;
}

function health(project: ProjectRow): "urgent" | "attention" | "calm" | "resting" {
  if (project.status !== "active") return "resting";
  if (project.highFindings > 0 || project.facts?.error) return "urgent";
  return project.findings > 0 ? "attention" : "calm";
}

function ProjectLink({
  project,
  filter,
  onFilter,
}: { project: ProjectRow } & Omit<SidebarProps, "projects">): ReactElement {
  const count = project.openTodos + project.findings;
  return (
    <li>
      <button
        type="button"
        className={filter === project.slug ? "side-item on" : "side-item"}
        onClick={() => onFilter(filter === project.slug ? null : project.slug)}
      >
        <span className={`dot ${health(project)}`} aria-hidden="true" />
        <span className="side-name">{project.name}</span>
        {count > 0 && <span className="count">{count}</span>}
      </button>
    </li>
  );
}

export function Sidebar({ projects, filter, onFilter }: SidebarProps): ReactElement {
  const active = projects.filter((project) => project.status === "active");
  const resting = projects.filter((project) => project.status === "paused");
  return (
    <aside className="sidebar" aria-label="Projects">
      <button type="button" className={filter === null ? "side-item on" : "side-item"} onClick={() => onFilter(null)}>
        <span className="side-name">All projects</span>
      </button>
      <ul>
        {active.map((project) => (
          <ProjectLink key={project.slug} project={project} filter={filter} onFilter={onFilter} />
        ))}
      </ul>
      {resting.length > 0 && (
        <>
          <p className="side-label">Paused</p>
          <ul>
            {resting.map((project) => (
              <ProjectLink key={project.slug} project={project} filter={filter} onFilter={onFilter} />
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
