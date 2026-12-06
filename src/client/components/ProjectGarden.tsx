import type { ReactElement } from "react";
import { plural } from "@/client/lib/format";
import { activeWorstFirst, HEALTH_MARK, type Health, projectHealth } from "@/client/lib/project-health";
import type { InboxItem, ProjectRow } from "@/shared/types";
import { Mark } from "./Mark";

/** Stem heights by commits in the review's three weeks: a quiet project stays a seedling. */
const GROWTH: { atLeast: number; height: number }[] = [
  { atLeast: 11, height: 56 },
  { atLeast: 4, height: 42 },
  { atLeast: 1, height: 28 },
  { atLeast: 0, height: 14 },
];
const LEAF_EVERY = 14;
const STEM_WIDTH = 32;
const STEM_X = STEM_WIDTH / 2;
const BLOOM_ROOM = 16;
const BLOOM_Y = BLOOM_ROOM / 2;
const PETALS = 5;
const PETAL_REACH = 4.2;

function stemHeight(commits: number): number {
  return GROWTH.find((step) => commits >= step.atLeast)?.height ?? 0;
}

/** "Thinking Out Loud (blog)" reads as "Thinking Out Loud" under a plant. */
function shortName(name: string): string {
  return name.replace(/\s*\(.*\)$/, "");
}

/** Nothing on the plate: a full flower, so it never reads like the pencil ring of "worth a look". */
function Bloom(): ReactElement {
  const petals = Array.from({ length: PETALS }, (_, index) => {
    const angle = (index / PETALS) * 2 * Math.PI - Math.PI / 2;
    return { x: STEM_X + PETAL_REACH * Math.cos(angle), y: BLOOM_Y + PETAL_REACH * Math.sin(angle) };
  });
  return (
    <g>
      {petals.map((petal) => (
        <circle key={`${petal.x}-${petal.y}`} className="g-petal" cx={petal.x} cy={petal.y} r="3" />
      ))}
      <circle className="g-heart" cx={STEM_X} cy={BLOOM_Y} r="2" />
    </g>
  );
}

function Stem({ height, isBlooming }: { height: number; isBlooming: boolean }): ReactElement {
  const top = isBlooming ? BLOOM_ROOM : 0;
  const total = height + top;
  const leaves = Array.from({ length: Math.floor(height / LEAF_EVERY) }, (_, index) => total - 6 - index * LEAF_EVERY);
  return (
    <svg
      className="plant-stem"
      width={STEM_WIDTH}
      height={total}
      viewBox={`0 0 ${STEM_WIDTH} ${total}`}
      aria-hidden="true"
    >
      <path className="g-stem" d={`M${STEM_X} ${total}V${top}`} />
      {leaves.map((y, index) => (
        <path
          key={y}
          className="g-leaf"
          d={index % 2 === 0 ? `M${STEM_X} ${y}q-8-1-9-8q8 0 9 8z` : `M${STEM_X} ${y}q8-1 9-8q-8 0-9 8z`}
        />
      ))}
      {isBlooming && <Bloom />}
    </svg>
  );
}

function Plant({ project, health, onPlate }: { project: ProjectRow; health: Health; onPlate: number }): ReactElement {
  const commits = project.facts?.recentCommits.length ?? 0;
  const isDone = health === "done";
  const label = `${project.name}: ${HEALTH_MARK[health].label}. ${
    onPlate > 0 ? `${onPlate} on your plate` : "Nothing on your plate"
  }, ${plural(commits, "commit")} in three weeks.`;
  return (
    <li>
      <a className="plant" href="#projects" aria-label={label} title={label}>
        <span className="plant-figure">
          {!isDone && <Mark kind={HEALTH_MARK[health].kind} />}
          <Stem height={stemHeight(commits)} isBlooming={isDone} />
        </span>
        <span className="plant-name">{shortName(project.name)}</span>
      </a>
    </li>
  );
}

/**
 * Each active project as a plant, worst first. Its head is the brief's mark for its worst item, a flower when
 * nothing is on its plate; it grows taller with the commits of the last three weeks.
 */
export function ProjectGarden({ projects, items }: { projects: ProjectRow[]; items: InboxItem[] }): ReactElement {
  const active = activeWorstFirst(projects, items);
  return (
    <section className="project-garden" aria-labelledby="project-garden-title">
      <h2 id="project-garden-title" className="section-title">
        Your garden
      </h2>
      <ol className="plant-bed">
        {active.map((project) => (
          <Plant
            key={project.slug}
            project={project}
            health={projectHealth(project, items)}
            onPlate={items.filter((item) => item.project === project.slug).length}
          />
        ))}
      </ol>
      <p className="plant-legend">Worst first. Taller means more commits in three weeks.</p>
    </section>
  );
}
