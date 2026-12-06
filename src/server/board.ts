import type {
  Away,
  Board,
  Finding,
  InboxItem,
  ProjectRow,
  ProjectsFile,
  Severity,
  TimelineEvent,
  Todo,
} from "../shared/types.js";
import type { FactsData, ReviewData, Visits } from "./store.js";

/**
 * Inbox order: what is broken or due within days comes first, then your own todos
 * (the oldest, most forgotten ones first), then the review's smaller points.
 */
const FINDING_RANK: Record<Severity, number> = { high: 0, medium: 2, low: 3 };
const URGENT_RANK = 0;
const TODO_RANK = 1;
const DONE_SHOWN = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A todo due within this many days is as urgent as a broken model. */
const DUE_SOON_DAYS = 3;
/** On a first visit there is no "last time": show the past week instead. */
const FIRST_VISIT_LOOKBACK_DAYS = 7;

function today(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function trackedSlugs(data: ProjectsFile): Set<string> {
  return new Set(data.projects.filter((project) => project.status !== "archived").map((project) => project.slug));
}

/** Findings you have not handled yet: not dismissed, not turned into a todo, not about a todo that is closed. */
function openFindings(data: ProjectsFile, review: ReviewData): Finding[] {
  const dismissed = new Set(data.dismissed);
  const adopted = new Set(data.todos.flatMap((todo) => (todo.fromFinding ? [todo.fromFinding] : [])));
  const openTodoIds = new Set(data.todos.filter((todo) => !todo.done).map((todo) => todo.id));
  const tracked = trackedSlugs(data);
  return review.findings.filter(
    (finding) =>
      tracked.has(finding.project) &&
      !dismissed.has(finding.id) &&
      !adopted.has(finding.id) &&
      (finding.kind !== "todo-done" || (finding.todoId !== null && openTodoIds.has(finding.todoId)))
  );
}

function openTodos(data: ProjectsFile): Todo[] {
  const tracked = trackedSlugs(data);
  return data.todos.filter((todo) => !todo.done && tracked.has(todo.project));
}

export function buildInbox(data: ProjectsFile, review: ReviewData, now = new Date()): InboxItem[] {
  const todoText = new Map(data.todos.map((todo) => [todo.id, todo.text]));
  const dueSoon = addDays(today(now), DUE_SOON_DAYS);
  const findings: InboxItem[] = openFindings(data, review).map((finding) => {
    const text = finding.todoId ? todoText.get(finding.todoId) : undefined;
    return {
      type: "finding",
      rank: FINDING_RANK[finding.severity],
      project: finding.project,
      finding,
      ...(text ? { todoText: text } : {}),
    };
  });
  const todos: InboxItem[] = openTodos(data).map((todo) => ({
    type: "todo",
    rank: todo.due && todo.due <= dueSoon ? URGENT_RANK : TODO_RANK,
    project: todo.project,
    todo,
  }));

  const time = (item: InboxItem): string => (item.type === "todo" ? item.todo.createdAt : item.finding.firstSeenAt);
  return [...findings, ...todos].sort((first, second) => {
    if (first.rank !== second.rank) return first.rank - second.rank;
    if (first.type !== second.type) return first.type === "finding" ? -1 : 1;
    // Todos: oldest first, they are the ones you forget. Findings: newest first.
    return first.type === "todo" ? time(first).localeCompare(time(second)) : time(second).localeCompare(time(first));
  });
}

function windowStart(visits: Visits, now: Date): string {
  return visits.previous ?? new Date(now.getTime() - FIRST_VISIT_LOOKBACK_DAYS * DAY_MS).toISOString();
}

export function buildAway(
  data: ProjectsFile,
  facts: FactsData,
  review: ReviewData,
  visits: Visits,
  now = new Date()
): Away {
  const start = windowStart(visits, now);
  const tracked = trackedSlugs(data);
  const moved = data.projects
    .filter((project) => tracked.has(project.slug))
    .map((project) => ({
      project: project.slug,
      commits: (facts.bySlug[project.slug]?.recentCommits ?? []).filter((commit) => commit.date > start).length,
    }))
    .filter((entry) => entry.commits > 0)
    .sort((first, second) => second.commits - first.commits);
  return {
    ...(visits.previous ? { since: visits.previous } : {}),
    newFindings: openFindings(data, review).filter((finding) => finding.firstSeenAt > start),
    doneTodos: data.todos.filter((todo) => todo.done && (todo.doneAt ?? "") > start),
    moved,
  };
}

export function buildTimeline(
  data: ProjectsFile,
  facts: FactsData,
  review: ReviewData,
  visits: Visits,
  now = new Date()
): TimelineEvent[] {
  const start = windowStart(visits, now);
  const day = today(now);
  const events: TimelineEvent[] = [];

  for (const project of data.projects.filter((candidate) => trackedSlugs(data).has(candidate.slug))) {
    const byDay = new Map<string, { count: number; latest: string }>();
    for (const commit of facts.bySlug[project.slug]?.recentCommits ?? []) {
      if (commit.date <= start) continue;
      const commitDay = commit.date.slice(0, 10);
      const entry = byDay.get(commitDay) ?? { count: 0, latest: commit.date };
      const latest = [entry.latest, commit.date].sort().at(-1) ?? commit.date;
      byDay.set(commitDay, { count: entry.count + 1, latest });
    }
    for (const [commitDay, { count, latest }] of byDay) {
      events.push({
        key: `commit:${project.slug}:${commitDay}`,
        kind: "commit",
        at: latest,
        project: project.slug,
        label: `${count} commit${count === 1 ? "" : "s"}`,
      });
    }
  }

  for (const finding of openFindings(data, review)) {
    if (finding.dueDate) {
      events.push({
        key: `due:${finding.id}`,
        kind: finding.dueDate <= day ? "broken" : "deadline",
        at: finding.dueDate,
        project: finding.project,
        label: finding.title,
        itemKey: finding.id,
      });
    } else if (finding.firstSeenAt > start) {
      events.push({
        key: `found:${finding.id}`,
        kind: "finding",
        at: finding.firstSeenAt,
        project: finding.project,
        label: finding.title,
        itemKey: finding.id,
      });
    }
  }

  for (const todo of openTodos(data)) {
    if (!todo.due) continue;
    events.push({
      key: `due:${todo.id}`,
      kind: todo.due < day ? "broken" : "deadline",
      at: todo.due,
      project: todo.project,
      label: todo.text,
      itemKey: todo.id,
    });
  }

  for (const todo of data.todos) {
    if (!todo.done || (todo.doneAt ?? "") <= start) continue;
    events.push({
      key: `done:${todo.id}`,
      kind: "done",
      at: todo.doneAt ?? "",
      project: todo.project,
      label: todo.text,
    });
  }

  return events.sort((first, second) => first.at.localeCompare(second.at));
}

export function buildBoard(
  data: ProjectsFile,
  facts: FactsData,
  review: ReviewData,
  checking: boolean,
  visits: Visits = {},
  now = new Date()
): Board {
  const findings = openFindings(data, review);
  const projects: ProjectRow[] = data.projects.map((project) => {
    const own = findings.filter((finding) => finding.project === project.slug);
    const projectFacts = facts.bySlug[project.slug];
    return {
      ...project,
      ...(projectFacts ? { facts: projectFacts } : {}),
      openTodos: data.todos.filter((todo) => todo.project === project.slug && !todo.done).length,
      findings: own.length,
      highFindings: own.filter((finding) => finding.severity === "high").length,
    };
  });
  const done = data.todos
    .filter((todo) => todo.done)
    .sort((first, second) => (second.doneAt ?? "").localeCompare(first.doneAt ?? ""))
    .slice(0, DONE_SHOWN);

  return {
    projects,
    inbox: buildInbox(data, review, now),
    done,
    away: buildAway(data, facts, review, visits, now),
    timeline: buildTimeline(data, facts, review, visits, now),
    ...(facts.checkedAt ? { checkedAt: facts.checkedAt } : {}),
    ...(review.ranAt ? { reviewedAt: review.ranAt } : {}),
    ...(review.summary ? { summary: review.summary } : {}),
    checking,
  };
}
