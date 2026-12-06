import type { Finding } from "../shared/types.js";
import type { FactsData } from "./store.js";

const SHA_SHOWN = 12;

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "A check";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * What the check finds broken on its own, without waiting for the daily review: a failing build or deploy on a
 * project's default branch. One finding per failing commit, so "Not a problem" on one never hides the next.
 */
export function checkFindings(facts: FactsData): Finding[] {
  return Object.entries(facts.bySlug).flatMap(([slug, projectFacts]): Finding[] => {
    const github = projectFacts.github;
    const ci = github?.ci;
    if (ci?.conclusion !== "failure" || !ci.sha) return [];
    const names = ci.failing?.length ? ci.failing : [ci.workflowName ?? "A check"];
    const branch = github?.defaultBranch ?? "the default branch";
    const commit = ci.subject ? `"${ci.subject}"` : `commit ${ci.sha.slice(0, 7)}`;
    const failedAt = ci.at || projectFacts.checkedAt;
    return [
      {
        id: `${slug}/ci:${ci.sha.slice(0, SHA_SHOWN)}`,
        project: slug,
        severity: "high",
        kind: "ci",
        title: `${joinNames(names)} ${names.length > 1 ? "are" : "is"} failing on ${branch}`,
        detail: `GitHub shows ${joinNames(names)} failing on the latest commit of ${branch}, ${commit}. Its log may need a login, so reproduce it with the project's own build and checks and fix what breaks.`,
        evidence: ci.url ?? "",
        suggestedTodo: `Make ${joinNames(names)} pass again on ${branch}`,
        todoId: null,
        firstSeenAt: failedAt,
        dueDate: failedAt.slice(0, 10),
        fixModel: "opus",
        fixModelWhy: "The cause is unknown and the log may need a login, so it takes investigating.",
      },
    ];
  });
}
