import { spawn } from "node:child_process";
import path from "node:path";

const PYTHON = process.env.TEND_PYTHON ?? "/Library/Frameworks/Python.framework/Versions/3.12/bin/python3";
const CHECK_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Runs the fact check (git, CI, packages, model IDs) on demand, one at a time.
 * The AI review is left to the daily job, so a click never costs a model run.
 */
export class Checker {
  private running = false;

  constructor(private readonly scriptPath: string) {}

  get isRunning(): boolean {
    return this.running;
  }

  /** Starts a check unless one is running. Returns false when one already was. */
  start(onDone: (ok: boolean) => void = () => undefined): boolean {
    if (this.running) return false;
    this.running = true;
    const child = spawn(PYTHON, ["-I", this.scriptPath, "--facts"], {
      cwd: path.dirname(this.scriptPath),
      stdio: "ignore",
      timeout: CHECK_TIMEOUT_MS,
    });
    const finish = (ok: boolean): void => {
      if (!this.running) return;
      this.running = false;
      onDone(ok);
    };
    child.on("exit", (code) => finish(code === 0));
    child.on("error", () => finish(false));
    return true;
  }
}
