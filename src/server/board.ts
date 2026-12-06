import type { Board, Finding, InboxItem, ProjectRow, ProjectsFile, Severity } from "../shared/types.js";
import type { FactsData, ReviewData } from "./store.js";

/**
 * Inbox order: what can break comes first, then your own todos (the oldest, most
 * forgotten ones first), then the review's smaller points.
 */
const FINDING_RANK: Record<Severity, number> = { high: 0, medium: 2, low: 3 };
const TODO_RANK = 1;
const DONE_SHOWN = 30;

/** Findings you have already handled: dismissed, turned into a todo, or about a todo that is no longer open. */
function openFindings(data: ProjectsFile, review: ReviewData): Finding[] {
  const dismissed = new Set(data.dismissed);
  const adopted = new Set(data.todos.flatMap((todo) => (todo.fromFinding ? [todo.fromFinding] : [])));
  const openTodoIds = new Set(data.todos.filter((todo) => !todo.done).map((todo) => todo.id));
  const tracked = new Set(
    data.projects.filter((project) => project.status !== "archived").map((project) => project.slug)
  );
  return review.findings.filter(
    (finding) =>
      tracked.has(finding.project) &&
      !dismissed.has(finding.id) &&
      !adopted.has(finding.id) &&
      (finding.kind !== "todo-done" || (finding.todoId !== null && openTodoIds.has(finding.todoId)))
  );
}

export function buildInbox(data: ProjectsFile, review: ReviewData): InboxItem[] {
  const todoText = new Map(data.todos.map((todo) => [todo.id, todo.text]));
  const active = new Set(
    data.projects.filter((project) => project.status !== "archived").map((project) => project.slug)
  );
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
  const todos: InboxItem[] = data.todos
    .filter((todo) => !todo.done && active.has(todo.project))
    .map((todo) => ({ type: "todo", rank: TODO_RANK, project: todo.project, todo }));

  const time = (item: InboxItem): string => (item.type === "todo" ? item.todo.createdAt : item.finding.firstSeenAt);
  return [...findings, ...todos].sort((first, second) => {
    if (first.rank !== second.rank) return first.rank - second.rank;
    // Todos: oldest first, they are the ones you forget. Findings: newest first.
    return first.type === "todo" ? time(first).localeCompare(time(second)) : time(second).localeCompare(time(first));
  });
}

export function buildBoard(data: ProjectsFile, facts: FactsData, review: ReviewData, checking: boolean): Board {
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
    inbox: buildInbox(data, review),
    done,
    ...(facts.checkedAt ? { checkedAt: facts.checkedAt } : {}),
    ...(review.ranAt ? { reviewedAt: review.ranAt } : {}),
    ...(review.summary ? { summary: review.summary } : {}),
    checking,
  };
}
