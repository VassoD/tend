import type { ReactElement } from "react";
import { age } from "@/client/lib/format";
import type { ProjectRow } from "@/shared/types";

interface ProjectsViewProps {
  projects: ProjectRow[];
  onOpen: (slug: string) => void;
}

function Ci({ project }: { project: ProjectRow }): ReactElement {
  const ci = project.facts?.github?.ci;
  if (!ci?.conclusion) return <span className="faint">none</span>;
  const ok = ci.conclusion === "success";
  return (
    <a
      href={ci.url}
      target="_blank"
      rel="noreferrer"
      className={ok ? "ok" : "urgent"}
      onClick={(event) => event.stopPropagation()}
    >
      {ok ? "passing" : ci.conclusion}
    </a>
  );
}

function Advisories({ project }: { project: ProjectRow }): ReactElement {
  const counts = project.facts?.vulnerabilities;
  if (!counts || counts.critical + counts.high === 0) return <span className="faint">0</span>;
  return (
    <span className={counts.critical > 0 ? "urgent" : ""}>
      {counts.critical > 0 && `${counts.critical} crit `}
      {counts.high > 0 && `${counts.high} high`}
    </span>
  );
}

export function ProjectsView({ projects, onOpen }: ProjectsViewProps): ReactElement {
  const shown = projects.filter((project) => project.status !== "archived");
  return (
    <section aria-label="Projects">
      <h1 className="view-title">Health of every project</h1>
      <table className="health">
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Last commit</th>
            <th scope="col">CI</th>
            <th scope="col">PRs</th>
            <th scope="col">Majors behind</th>
            <th scope="col">Advisories</th>
            <th scope="col">Todos</th>
            <th scope="col">Findings</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((project) => {
            const facts = project.facts;
            const majors = facts?.outdated.filter((pkg) => pkg.major).length ?? 0;
            const prs = facts?.github?.openPullRequests ?? 0;
            const mine = facts?.github?.myPullRequests?.length ?? 0;
            return (
              <tr
                key={project.slug}
                onClick={() => onOpen(project.slug)}
                className={project.status === "paused" ? "paused" : ""}
              >
                <th scope="row">
                  <button type="button" className="link" onClick={() => onOpen(project.slug)}>
                    {project.name}
                  </button>
                  {project.status === "paused" && <span className="faint"> paused</span>}
                  {facts?.error && <span className="urgent block">{facts.error}</span>}
                </th>
                <td title={facts?.lastCommit?.subject}>{facts?.lastCommit ? age(facts.lastCommit.date) : "?"}</td>
                <td>
                  <Ci project={project} />
                </td>
                <td>{prs > 0 ? `${prs}${mine > 0 ? ` (${mine} yours)` : ""}` : <span className="faint">0</span>}</td>
                <td>{majors > 0 ? majors : <span className="faint">0</span>}</td>
                <td>
                  <Advisories project={project} />
                </td>
                <td>{project.openTodos || <span className="faint">0</span>}</td>
                <td className={project.highFindings > 0 ? "urgent" : ""}>
                  {project.findings || <span className="faint">0</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="footnote">
        Facts come from the daily check. Projects and their folders live in <code>data/projects.json</code>.
      </p>
    </section>
  );
}
