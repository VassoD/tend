import { describe, expect, it } from "vitest";
import {
  asTask,
  blockedChecks,
  checksSummary,
  checksWarning,
  helperReport,
  isUnsureStep,
  otherWays,
  reviewOverclaims,
  reviewSummary,
  sendBackReason,
  shouldSendBack,
  suggestedInstruction,
  suggestion,
  totalCost,
  tryInstead,
} from "@/client/lib/fix-voices";
import type { FixRun } from "@/shared/types";

function run(overrides: Partial<FixRun> = {}): FixRun {
  return {
    id: "f-1",
    itemKey: "t-12345678",
    project: "inteply",
    action: "Replace the retired Sonnet",
    branch: "fix/replace-the-retired-sonnet",
    status: "ready",
    startedAt: "2026-12-06T10:00:00.000Z",
    steps: [],
    files: [{ path: "src/routes/rag.ts", added: 9, removed: 7 }],
    summary: "Swapped the model and dropped temperature.",
    ...overrides,
  };
}

describe("other ways", () => {
  it("should list Claude's alternatives, then the second look's, without saying one twice", () => {
    const ways = otherWays(
      run({
        alternatives: [{ option: "Haiku 5.5", why: "cheaper; grouping duplicates is simple" }],
        review: {
          status: "done",
          concerns: [],
          alternatives: [{ option: "haiku 5.5" }, { option: "Drop the fallback", why: "Haiku 4.5 rarely fails" }],
        },
      })
    );
    expect(ways).toEqual([
      { option: "Haiku 5.5", why: "cheaper; grouping duplicates is simple", from: "Claude" },
      { option: "Drop the fallback", why: "Haiku 4.5 rarely fails", from: "the second look" },
    ]);
    expect(tryInstead(ways[0] as (typeof ways)[number])).toBe(
      "Do it this way instead: Haiku 5.5 (cheaper; grouping duplicates is simple). Keep the rest of the fix where it still fits, and run the checks again."
    );
  });
});

describe("checks and the second look", () => {
  it("should count the checks and name the ones that did not pass", () => {
    expect(
      checksSummary(
        run({
          checks: [
            { name: "Typecheck", result: "passed" },
            { name: "Full suite", result: "passed", note: "546 pass" },
            { name: "4 test files", result: "not run", note: "SUPABASE_URL is not set" },
            { name: "Lint", result: "failed" },
          ],
        })
      )
    ).toEqual({
      tones: ["fine", "fine", "look", "broken"],
      text: "2 passed (Typecheck, Full suite), 1 failed, 1 did not run",
      problems: [{ text: "4 test files did not run", note: "SUPABASE_URL is not set" }, { text: "Lint failed" }],
    });
  });

  it("should say nothing about checks or the second look for a fix made before they existed", () => {
    expect(checksSummary(run())).toBeUndefined();
    expect(reviewSummary(run())).toBeUndefined();
    expect(checksSummary(run({ checks: [] }))?.text).toBe("Claude did not report any checks.");
  });

  it("should give the second look's verdict and concerns, or say it did not finish", () => {
    expect(
      reviewSummary(run({ review: { status: "done", verdict: "Close, but tight.", concerns: ["max_tokens"] } }))
    ).toEqual({ tone: "look", text: "Close, but tight.", isVerdict: true, concerns: ["max_tokens"] });
    expect(reviewSummary(run({ review: { status: "failed", concerns: [], error: "You skipped it." } }))).toEqual({
      tone: "look",
      text: "did not finish.",
      note: "You skipped it.",
      concerns: [],
    });
  });
});

describe("helper tasks", () => {
  it("should read a helper's task after 'was asked to', keeping names in capitals", () => {
    expect(asTask("Check Sonnet 5.5 sampling")).toBe("check Sonnet 5.5 sampling");
    expect(asTask("CI logs for the last run")).toBe("CI logs for the last run");
  });
});

describe("the decision", () => {
  it("should put sending back first when the second look asks for a change or a check failed", () => {
    const asked = run({ review: { status: "done", concerns: ["x"], instruction: "Fix x." } });
    expect(suggestedInstruction(asked)).toBe("Fix x.");
    expect(shouldSendBack(asked)).toBe(true);
    expect(shouldSendBack(run({ checks: [{ name: "Tests", result: "failed" }] }))).toBe(true);
    expect(shouldSendBack(run({ review: { status: "done", concerns: [] } }))).toBe(false);
  });

  it("should add the second look's cost to the fix's", () => {
    expect(totalCost(run({ costUsd: 1.19, review: { status: "done", concerns: [], costUsd: 0.31 } }))).toBeCloseTo(1.5);
    expect(totalCost(run())).toBeUndefined();
  });
});

describe("suggestion", () => {
  it("should split Claude's pick from its reason at the bar", () => {
    expect(suggestion(run({ choice: "`claude-sonnet-5-5` | it is the named replacement" }))).toEqual({
      option: "`claude-sonnet-5-5`",
      why: "it is the named replacement",
    });
  });

  it("should split an older one-sentence choice at because", () => {
    expect(suggestion(run({ choice: "Sonnet 5.5 using the helpers, because it is the replacement" }))).toEqual({
      option: "Sonnet 5.5 using the helpers",
      why: "Because it is the replacement",
    });
  });

  it("should keep a choice without a reason whole, and give nothing without a choice", () => {
    expect(suggestion(run({ choice: "Swap the operator" }))).toEqual({ option: "Swap the operator" });
    expect(suggestion(run())).toBeUndefined();
  });
});

describe("send-back reason", () => {
  it("should name the second look's request first, then a failed check, else nothing", () => {
    const failed = { name: "Tests", result: "failed" as const };
    expect(sendBackReason(run({ review: { status: "done", concerns: [], instruction: "Add a test." } }))).toMatch(
      /second look/
    );
    expect(sendBackReason(run({ checks: [failed] }))).toMatch(/check failed/);
    expect(sendBackReason(run())).toBeUndefined();
  });
});

describe("helper reports and plan steps", () => {
  it("should drop the agent id and token usage Claude Code adds after a helper's report", () => {
    const raw = "## Notes\n- Gemini 3 is out.\n\nagentId: af31d9 <usage>subagent_tokens: 53896 tool_uses: 6</usage>";
    expect(helperReport(raw)).toBe("## Notes\n- Gemini 3 is out.");
    expect(helperReport("Nothing to strip.")).toBe("Nothing to strip.");
    const wrapped =
      "<tools-used-before-summary>WebFetch</tools-used-before-summary>\n[Harness note, not part of the report: no files.] [Subagent hand-back] Notes for the model. The report follows:\n  Both pages redirect.\n\nagentId: a1";
    expect(helperReport(wrapped)).toBe("Both pages redirect.");
  });

  it("should doubt a finished plan step that names a check when a check did not pass", () => {
    const notRun = [{ name: "Typecheck", result: "not run" as const }];
    expect(isUnsureStep("Run the backend typecheck and the related tests", notRun)).toBe(true);
    expect(isUnsureStep("Update the model ids", notRun)).toBe(false);
    expect(isUnsureStep("Run the tests", [{ name: "Tests", result: "passed" as const }])).toBe(false);
    expect(isUnsureStep("Run the tests", undefined)).toBe(false);
  });
});

describe("what the checks did not confirm", () => {
  it("should say a note cannot unlock a command the fix run may not use", () => {
    const denied = run({ checks: [{ name: "npm audit", result: "not run", note: "needs approval" }] });
    expect(blockedChecks(denied)).toEqual(["npm audit"]);
    const steps: FixRun["steps"] = [
      { id: "s1", at: "2026-12-06T10:01:00.000Z", kind: "run", label: "npm install", status: "refused" },
    ];
    expect(blockedChecks(run({ steps, checks: [{ name: "Build", result: "not run" }] }))).toEqual([]);
    expect(blockedChecks(run({ steps, checks: [{ name: "Tests", result: "passed" }] }))).toBeUndefined();
    expect(blockedChecks(run({ checks: [{ name: "Tests", result: "not run", note: "no test script" }] }))).toBe(
      undefined
    );
  });

  it("should warn before keeping or merging when no check confirmed the change", () => {
    expect(checksWarning(run({ checks: [] }))).toMatch(/no checks/);
    expect(checksWarning(run({ checks: [{ name: "Typecheck", result: "not run" }] }))).toMatch(/No check ran/);
    expect(
      checksWarning(
        run({
          checks: [
            { name: "Typecheck", result: "passed" },
            { name: "Tests", result: "not run" },
          ],
        })
      )
    ).toBe("Not run on this change: Tests.");
    expect(checksWarning(run({ checks: [{ name: "Lint", result: "failed" }] }))).toBe("Failed on this change: Lint.");
    expect(checksWarning(run({ checks: [{ name: "Typecheck", result: "passed" }] }))).toBeUndefined();
  });

  it("should flag a second look that claims the code type-checks when no check passed", () => {
    const review = { status: "done" as const, verdict: "Keep it, it type-checks cleanly.", concerns: [] };
    expect(reviewOverclaims(run({ review, checks: [{ name: "Typecheck", result: "not run" }] }))).toBe(true);
    expect(reviewOverclaims(run({ review, checks: [{ name: "Typecheck", result: "passed" }] }))).toBe(false);
    expect(reviewOverclaims(run({ review: { ...review, verdict: "Keep it." } }))).toBe(false);
  });

  it("should start Claude's pick with a capital letter", () => {
    expect(suggestion(run({ choice: "change nothing | the lockfile is fine" }))?.option).toBe("Change nothing");
  });
});
