#!/usr/bin/env node
// Stands in for the GitHub CLI in tests. It records each call in FAKE_GH_LOG and answers:
// `pr view <branch>` has no pull request yet, `pr create` opens #7, `pr view <url>` reports FAKE_GH_STATE
// (or MERGED once `pr merge` ran), and `repo view` allows merge commits and rebases but not squash.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const input = args.includes("--body-file") ? readFileSync(0, "utf8") : "";
appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify({ args, input })}\n`);

const URL = "https://github.com/owner/repo/pull/7";
const mergedFile = `${process.env.FAKE_GH_LOG}.merged`;
if (args[0] === "pr" && args[1] === "create") {
  process.stdout.write(`${URL}\n`);
} else if (args[0] === "pr" && args[1] === "merge" && args[2] === URL) {
  writeFileSync(mergedFile, "yes");
} else if (args[0] === "repo" && args[1] === "view") {
  process.stdout.write(
    JSON.stringify({ squashMergeAllowed: false, mergeCommitAllowed: true, rebaseMergeAllowed: true })
  );
} else if (args[0] === "pr" && args[1] === "view" && args[2] === URL) {
  const state = existsSync(mergedFile) ? "MERGED" : (process.env.FAKE_GH_STATE ?? "OPEN");
  process.stdout.write(
    JSON.stringify({
      state,
      title: "fix: make add add",
      mergedAt: state === "MERGED" ? "2026-12-06T12:00:00Z" : null,
      mergeStateStatus: state === "OPEN" ? "CLEAN" : "UNKNOWN",
      baseRefName: "main",
    })
  );
} else {
  process.stderr.write("no pull requests found for branch\n");
  process.exit(1);
}
