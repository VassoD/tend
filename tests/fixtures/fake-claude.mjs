#!/usr/bin/env node
// Stands in for `claude -p --output-format stream-json` in tests: reads the prompt, then plays
// one of three parts and prints the events Claude Code would print:
// the fixer (fixes math.js, with a helper), the fixer sent back (--resume), or the second look.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const input = readFileSync(0, "utf8");
// The quick look that sizes a task before the fix: plain text, two lines.
if (input.startsWith("Pick the model")) {
  if (process.env.FAKE_CLAUDE_TRIAGE_LOG) writeFileSync(process.env.FAKE_CLAUDE_TRIAGE_LOG, input);
  process.stdout.write(`MODEL: ${process.env.FAKE_CLAUDE_TRIAGE ?? "sonnet"}\nWHY: One file and a clear cause.\n`);
  process.exit(0);
}
if (process.env.FAKE_CLAUDE_MODEL_LOG && !input.includes("second opinion")) {
  appendFileSync(process.env.FAKE_CLAUDE_MODEL_LOG, `${process.argv[process.argv.indexOf("--model") + 1]}\n`);
}
if (process.env.FAKE_CLAUDE_FIX_LOG && !input.includes("second opinion")) {
  appendFileSync(process.env.FAKE_CLAUDE_FIX_LOG, `ARGS: ${JSON.stringify(process.argv.slice(2))}\n${input}\n---\n`);
}
const file = path.join(process.cwd(), "math.js");
const print = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const tool = (id, name, toolInput, parent = null) =>
  print({
    type: "assistant",
    parent_tool_use_id: parent,
    message: { content: [{ type: "tool_use", id, name, input: toolInput }] },
  });
const result = (id, isError = false, content = "ok") =>
  print({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content }] } });

if (input.includes("second opinion")) {
  if (process.env.FAKE_CLAUDE_REVIEW_LOG) writeFileSync(process.env.FAKE_CLAUDE_REVIEW_LOG, input);
  print({ type: "system", subtype: "init", model: "claude-review-model", session_id: "review-session" });
  print({
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 2,
    total_cost_usd: 0.02,
    result: [
      "Read the diff.",
      input.includes("- Add a test for add.")
        ? "LOOKS: Yes, it adds the test you asked for."
        : "LOOKS: Mostly right, but add has no test.",
      "CONCERN: Nothing checks that add adds.",
      "ALTERNATIVE: Use a library sum | only if more math is coming",
      "SEND_BACK: Add a test for add.",
    ].join("\n"),
  });
} else if (process.argv.includes("--resume")) {
  print({ type: "system", subtype: "init", model: "claude-test-model", session_id: "fix-session" });
  tool("r1", "Write", { file_path: path.join(process.cwd(), "math.test.js"), content: "test" });
  writeFileSync(path.join(process.cwd(), "math.test.js"), "// add adds\n");
  result("r1");
  print({
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 2,
    total_cost_usd: 0.01,
    result: "CHECK: Tests | passed | 1 pass\nSUMMARY: Added a test for add.\nCOMMIT: fix: make add add",
  });
} else {
  print({ type: "system", subtype: "init", model: "claude-test-model", session_id: "fix-session" });
  print({ type: "assistant", message: { content: [{ type: "text", text: "PLAN: Read math.js\nPLAN: Fix add" }] } });
  tool("t1", "Read", { file_path: file });
  result("t1");
  tool("h1", "Task", { description: "Check what add should do", prompt: "Find the docs for add." });
  tool("h1-read", "Read", { file_path: file }, "h1");
  print({
    type: "assistant",
    parent_tool_use_id: "h1",
    message: { content: [{ type: "text", text: "A long helper note that belongs in its report." }] },
  });
  result("h1-read");
  result("h1", false, [{ type: "text", text: "add should return a + b." }]);
  print({ type: "assistant", message: { content: [{ type: "text", text: "NOW: 2\nThe add function subtracts." }] } });
  tool("t2", "Edit", { file_path: file, old_string: "a - b", new_string: "a + b" });
  writeFileSync(file, readFileSync(file, "utf8").replace("a - b", "a + b"));
  result("t2");
  tool("t3", "Bash", { command: "git push origin HEAD", description: "Push the fix" });
  result("t3", true, "Permission to use Bash with command git push origin HEAD has been denied.");
  print({
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 4,
    total_cost_usd: 0.05,
    result: [
      "Fixed it.",
      "CHOSE: Swap the operator, the smallest change that makes add add",
      "ALTERNATIVE: Rewrite add with reduce | more code for the same result",
      "FOUND: add should return a + b",
      "CHECK: Tests | not run | there are none",
      "OPEN: Should add also accept strings?",
      ...(process.env.FAKE_CLAUDE_RUN ? [`RUN: ${process.env.FAKE_CLAUDE_RUN}`] : []),
      "SUMMARY: add now adds. I read the file to check.",
      "COMMIT: fix: make add add",
    ].join("\n"),
  });
}
