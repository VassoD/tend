import type { ReactElement } from "react";
import { itemMark } from "@/client/lib/describe";
import { ago, plural } from "@/client/lib/format";
import type { InboxItem, ProjectRow } from "@/shared/types";

/** The review collects three weeks of commits, so the strip shows the same span. */
const STRIP_DAYS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(time: number): string {
  return new Date(time).toLocaleDateString("en-CA");
}

function intensity(commits: number): string {
  if (commits === 0) return "none";
  if (commits <= 2) return "some";
  if (commits <= 5) return "more";
  return "most";
}

/** One cell per day, today on the right, like a status page's uptime bars but for work done. */
function CommitStrip({ project }: { project: ProjectRow }): ReactElement {
  const perDay = new Map<string, number>();
  for (const commit of project.facts?.recentCommits ?? []) {
    const key = dayKey(new Date(commit.date).getTime());
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const now = Date.now();
  const days = Array.from({ length: STRIP_DAYS }, (_, index) => dayKey(now - (STRIP_DAYS - 1 - index) * DAY_MS));
  const total = days.reduce((sum, day) => sum + (perDay.get(day) ?? 0), 0);
  return (
    <div className="strip" role="img" aria-label={`${plural(total, "commit")} in the last ${STRIP_DAYS} days`}>
      {days.map((day) => (
        <span
          key={day}
          className={`cell ${intensity(perDay.get(day) ?? 0)}`}
          title={`${day}: ${perDay.get(day) ?? 0}`}
        />
      ))}
    </div>
  );
}

function ciText(project: ProjectRow): { text: string; tone: string; url?: string } {
  const ci = project.facts?.github?.ci;
  if (!ci?.conclusion) return { text: "no CI", tone: "quiet" };
  return ci.conclusion === "success"
    ? { text: "CI passing", tone: "well", ...(ci.url ? { url: ci.url } : {}) }
    : { text: `CI ${ci.conclusion}`, tone: "broken", ...(ci.url ? { url: ci.url } : {}) };
}

/** The worst thing tend noticed in the project, with the brief's marks; only your own todos left is "yours". */
type Health = "broken" | "serious" | "minor" | "yours" | "done";

function health(project: ProjectRow, items: InboxItem[]): Health {
  if (project.facts?.error) return "broken";
  const mine = items.filter((item) => item.project === project.slug);
  const marks = new Set(mine.map(itemMark));
  for (const mark of ["broken", "serious", "minor"] as const) if (marks.has(mark)) return mark;
  return mine.length > 0 ? "yours" : "done";
}

const HEALTH_ORDER: Health[] = ["broken", "serious", "minor", "yours", "done"];

function advisoryText(critical: number, high: number): string {
  const parts = [critical ? `${critical} critical` : "", high ? `${high} high` : ""].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "none serious";
}

function ProjectLine({ project, items }: { project: ProjectRow; items: InboxItem[] }): ReactElement {
  const facts = project.facts;
  const ci = ciText(project);
  const majors = facts?.outdated.filter((pkg) => pkg.major).length ?? 0;
  const advisories = facts?.vulnerabilities;
  const serious = (advisories?.critical ?? 0) + (advisories?.high ?? 0);
  const prs = facts?.github?.openPullRequests ?? 0;
  const mine = facts?.github?.myPullRequests?.length ?? 0;
  return (
    <li className={`project-line ${project.status}`}>
      <span className={`mark ${health(project, items)}`} aria-hidden="true" />
      <div className="project-name">
        <h2>{project.name}</h2>
        <p className="project-when">
          {facts?.error ?? (facts?.lastCommit ? `last commit ${ago(facts.lastCommit.date)}` : "not checked yet")}
        </p>
      </div>
      <CommitStrip project={project} />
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
            {advisoryText(advisories?.critical ?? 0, advisories?.high ?? 0)}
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

export function ProjectsView({ projects, items }: { projects: ProjectRow[]; items: InboxItem[] }): ReactElement {
  const worstFirst = (first: ProjectRow, second: ProjectRow): number =>
    HEALTH_ORDER.indexOf(health(first, items)) - HEALTH_ORDER.indexOf(health(second, items));
  const active = projects.filter((project) => project.status === "active").sort(worstFirst);
  const paused = projects.filter((project) => project.status === "paused");
  return (
    <section className="projects" aria-label="Projects">
      <h1 className="page-title">How each project is doing</h1>
      <p className="strip-legend">Each square is a day of commits over the last three weeks, today on the right.</p>
      <ol className="project-list">
        {active.map((project) => (
          <ProjectLine key={project.slug} project={project} items={items} />
        ))}
      </ol>
      {paused.length > 0 && (
        <>
          <h2 className="section-title">Paused</h2>
          <ol className="project-list">
            {paused.map((project) => (
              <ProjectLine key={project.slug} project={project} items={items} />
            ))}
          </ol>
        </>
      )}
      <p className="footnote">The list of projects and their folders lives in data/projects.json.</p>
    </section>
  );
}
