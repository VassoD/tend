#!/usr/bin/env node
// Stands in for `claude -p --output-format stream-json` in tests: reads the prompt,
// fixes math.js in the current folder and prints the events Claude Code would print.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

readFileSync(0, "utf8");
const file = path.join(process.cwd(), "math.js");
const print = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const tool = (id, name, input) =>
  print({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id, isError = false, content = "ok") =>
  print({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content }] } });

print({ type: "system", subtype: "init", model: "claude-test-model" });
print({ type: "assistant", message: { content: [{ type: "text", text: "PLAN: Read math.js\nPLAN: Fix add" }] } });
tool("t1", "Read", { file_path: file });
result("t1");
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
  result: "Fixed it.\nSUMMARY: add now adds. I read the file to check.\nCOMMIT: fix: make add add",
});
