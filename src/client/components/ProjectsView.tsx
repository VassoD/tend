import type { ReactElement } from "react";
import { ago, plural } from "@/client/lib/format";
import type { ProjectRow } from "@/shared/types";

function ciText(project: ProjectRow): { text: string; tone: string; url?: string } {
  const ci = project.facts?.github?.ci;
  if (!ci?.conclusion) return { text: "no CI", tone: "quiet" };
  return ci.conclusion === "success"
    ? { text: "CI passing", tone: "well", ...(ci.url ? { url: ci.url } : {}) }
    : { text: `CI ${ci.conclusion}`, tone: "broken", ...(ci.url ? { url: ci.url } : {}) };
}

function health(project: ProjectRow): string {
  if (project.facts?.error || project.highFindings > 0) return "broken";
  if (project.findings > 0) return "soon";
  return "well";
}

function ProjectLine({ project }: { project: ProjectRow }): ReactElement {
  const facts = project.facts;
  const ci = ciText(project);
  const majors = facts?.outdated.filter((pkg) => pkg.major).length ?? 0;
  const advisories = facts?.vulnerabilities;
  const serious = (advisories?.critical ?? 0) + (advisories?.high ?? 0);
  const prs = facts?.github?.openPullRequests ?? 0;
  const mine = facts?.github?.myPullRequests?.length ?? 0;
  return (
    <li className={`project-line ${project.status}`}>
      <span className={`health ${health(project)}`} aria-hidden="true" />
      <div className="project-name">
        <h2>{project.name}</h2>
        <p className="project-when">
          {facts?.error ?? (facts?.lastCommit ? `last commit ${ago(facts.lastCommit.date)}` : "not checked yet")}
        </p>
      </div>
      <dl className="project-facts">
        <div>
          <dt>Build</dt>
          <dd className={ci.tone}>
            {ci.url ? (
              <a href={ci.url} target="_blank" rel="noreferrer">
                {ci.text}
              </a>
            ) : (
              ci.text
            )}
          </dd>
        </div>
        <div>
          <dt>Pull requests</dt>
          <dd className={prs ? "" : "quiet"}>{prs ? `${prs} open${mine ? `, ${mine} yours` : ""}` : "none"}</dd>
        </div>
        <div>
          <dt>Packages</dt>
          <dd className={majors ? "soon" : "quiet"}>{majors ? `${plural(majors, "major")} behind` : "up to date"}</dd>
        </div>
        <div>
          <dt>Advisories</dt>
          <dd className={advisories?.critical ? "broken" : serious ? "soon" : "quiet"}>
            {serious ? `${advisories?.critical ?? 0} critical, ${advisories?.high ?? 0} high` : "none serious"}
          </dd>
        </div>
        <div>
          <dt>On your plate</dt>
          <dd className={project.openTodos + project.findings ? "" : "quiet"}>
            {project.openTodos + project.findings || "nothing"}
          </dd>
        </div>
      </dl>
    </li>
  );
}

export function ProjectsView({ projects }: { projects: ProjectRow[] }): ReactElement {
  const active = projects.filter((project) => project.status === "active");
  const paused = projects.filter((project) => project.status === "paused");
  return (
    <section className="projects" aria-label="Projects">
      <h1 className="page-title">How each project is doing</h1>
      <ol className="project-list">
        {active.map((project) => (
          <ProjectLine key={project.slug} project={project} />
        ))}
      </ol>
      {paused.length > 0 && (
        <>
          <h2 className="column-title">Paused</h2>
          <ol className="project-list">
            {paused.map((project) => (
              <ProjectLine key={project.slug} project={project} />
            ))}
          </ol>
        </>
      )}
      <p className="footnote">The list of projects and their folders lives in data/projects.json.</p>
    </section>
  );
}
