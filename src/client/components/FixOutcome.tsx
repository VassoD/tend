import { Fragment, type ReactElement, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { fixError, useFixDiff } from "@/client/hooks/useFix";
import type { Mark as MarkKind } from "@/client/lib/describe";
import {
  asTask,
  blockedChecks,
  checksSummary,
  checksWarning,
  helperReport,
  type OtherWay,
  otherWays,
  reviewOverclaims,
  reviewSummary,
  roundStart,
  sendBackReason,
  suggestedInstruction,
  suggestion,
  type Tone,
  totalCost,
  tryInstead,
} from "@/client/lib/fix-voices";
import { duration, plural } from "@/client/lib/format";
import { type FixPullRequest, type FixRun, SEND_BACK_MAX_CHARS } from "@/shared/types";
import { DiffBlock, Plan, StepList } from "./FixSteps";
import { Mark } from "./Mark";
import { ModelFact } from "./ModelFact";
import { Markdown, Prose } from "./Prose";

/** The brief's marks: a sage tick for fine, a pencil ring for worth a look, berry for broken, a sprout while working. */
const TONE_MARK: Record<Tone, MarkKind> = { fine: "done", look: "minor", broken: "broken", working: "working" };
const TONE_WORDS: Record<Tone, string> = {
  fine: "Fine",
  look: "Worth a look",
  broken: "Failed",
  working: "Still going",
};

/** The send-back box grows with its text, so a suggested instruction is never cut off. */
const MIN_BOX_ROWS = 3;
const MAX_BOX_PX = 320;

/** One mark for all the checks: the worst of them, so a single failure is not hidden among passes. */
function worstTone(tones: Tone[]): Tone {
  return (["broken", "look", "working", "fine"] as const).find((tone) => tones.includes(tone)) ?? "fine";
}

function ToneMark({ tone }: { tone: Tone }): ReactElement {
  return <Mark kind={TONE_MARK[tone]} label={TONE_WORDS[tone]} />;
}

/** Names short enough to read in one breath are listed; otherwise a count, since the checks list names them. */
const BLOCKED_NAMES_CHARS = 60;

function blockedWords(names: string[]): string {
  if (names.length === 0) return "Claude cannot run some commands";
  const listed = names.join(", ");
  return listed.length <= BLOCKED_NAMES_CHARS
    ? `Claude cannot run ${listed}`
    : `Claude cannot run ${names.length} of its checks`;
}

/** Said where you keep, push or merge: what the checks did not confirm. */
function ChecksWarning({ run }: { run: FixRun }): ReactElement | null {
  const warning = checksWarning(run);
  if (!warning) return null;
  return (
    <p className="checks-warning">
      <Mark kind="minor" label="Worth a look" />
      {warning}
    </p>
  );
}

/** The top of the page: what Claude suggests, whether the second look agrees, and what to do next. */
function Suggested({ run }: { run: FixRun }): ReactElement {
  const pick = suggestion(run);
  const review = reviewSummary(run);
  return (
    <section className="suggestion" aria-labelledby="suggestion-title">
      <p id="suggestion-title" className="suggestion-label">
        {pick ? "Claude suggests" : "What Claude did"}
      </p>
      {pick ? (
        <>
          <p className="suggestion-pick">
            <Prose text={pick.option} />
          </p>
          {pick.why && (
            <p className="suggestion-why">
              <Prose text={pick.why} />
            </p>
          )}
        </>
      ) : (
        <p className="suggestion-why">
          <Prose text={run.summary ?? "Claude did not say what it changed."} />
        </p>
      )}
      {review && (
        <div className="suggestion-review">
          <ToneMark tone={review.tone} />
          <div>
            <p>
              <strong>The second look{review.isVerdict ? ":" : ""}</strong> <Prose text={review.text} />
              {review.note && (
                <span className="quiet">
                  {" "}
                  <Prose text={review.note} />
                </span>
              )}
            </p>
            {review.concerns.length > 0 && (
              <ul className="concerns">
                {review.concerns.map((concern) => (
                  <li key={concern}>
                    <Prose text={concern} />
                  </li>
                ))}
              </ul>
            )}
            {reviewOverclaims(run) && (
              <p className="quiet review-overclaim">
                The second look cannot run the checks, and none passed on this change, so read that as its opinion.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function OtherWays({
  ways,
  canTry,
  onTry,
}: {
  ways: OtherWay[];
  canTry: boolean;
  onTry: (way: OtherWay) => void;
}): ReactElement {
  return (
    <section className="outcome-section other-ways" aria-labelledby="other-ways-title">
      <h2 id="other-ways-title" className="section-title">
        Other ways
      </h2>
      <ul>
        {ways.map((way) => (
          <li key={way.option}>
            <p>
              <Prose text={way.option} />
            </p>
            {way.why && (
              <p className="quiet other-way-why">
                <Prose text={way.why} />
              </p>
            )}
            <p className="other-way-foot">
              <span className="quiet">From {way.from}</span>
              {canTry && (
                <button type="button" className="link-button" onClick={() => onTry(way)}>
                  Try this instead
                </button>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Questions({
  questions,
  onAnswer,
}: {
  questions: string[];
  onAnswer?: (question: string) => void;
}): ReactElement {
  return (
    <section className="questions-block" aria-labelledby="questions-title">
      <h3 id="questions-title" className="suggestion-label">
        {onAnswer ? "Claude asks you, before you decide" : "Questions Claude left open"}
      </h3>
      <ul className="questions">
        {questions.map((question) => (
          <li key={question}>
            <ToneMark tone="look" />
            <div>
              <p>
                <Prose text={question} />
              </p>
              {onAnswer && (
                <button type="button" className="link-button" onClick={() => onAnswer(question)}>
                  Answer it in your note
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the helpers looked up and how the checks went, in a sentence each. */
function Others({ run }: { run: FixRun }): ReactElement | null {
  const checks = checksSummary(run);
  const helpers = run.helpers ?? [];
  if (!checks && helpers.length === 0) return null;
  return (
    <ul className="others" aria-label="What the helpers and checks found">
      {helpers.map((helper) => (
        <li key={helper.id}>
          <ToneMark tone={helper.report ? "fine" : "look"} />
          <div>
            <p>
              <strong>A helper</strong> was asked to <Prose text={asTask(helper.task)} />
              {helper.report ? "." : <span className="quiet">, but did not report back.</span>}
            </p>
            {helper.report && (
              <details className="other-report">
                <summary>Read what it found</summary>
                <div className="step-note">
                  <Markdown text={helperReport(helper.report)} />
                </div>
              </details>
            )}
          </div>
        </li>
      ))}
      {checks && (
        <li>
          <ToneMark tone={worstTone(checks.tones)} />
          <div>
            <p>
              <strong>Checks:</strong> {checks.text}.
            </p>
            {checks.problems.map((problem) => (
              <p key={problem.text} className="quiet">
                <Prose text={problem.text} />
                {problem.note && (
                  <>
                    : <Prose text={problem.note} />
                  </>
                )}
                .
              </p>
            ))}
          </div>
        </li>
      )}
    </ul>
  );
}

/** What GitHub says about merging now, in a sentence, and whether tend should offer the merge at all. */
const MERGE_STATE_WORDS: Record<NonNullable<FixPullRequest["mergeState"]>, { text: string; canMerge: boolean }> = {
  clean: { text: "GitHub says it can be merged.", canMerge: true },
  blocked: { text: "GitHub blocks the merge for now: a required review or check is missing.", canMerge: true },
  behind: { text: "The branch is behind; GitHub may ask to bring it up to date first.", canMerge: true },
  failing: { text: "Some checks on GitHub are failing.", canMerge: true },
  conflicts: { text: "It conflicts with the base branch. Resolve that on GitHub first.", canMerge: false },
  draft: { text: "It is a draft on GitHub. Mark it ready there first.", canMerge: false },
  unknown: { text: "GitHub is still working out whether it can be merged.", canMerge: true },
};

function MergeControls({ run, pullRequest }: { run: FixRun; pullRequest: FixPullRequest }): ReactElement {
  const { actions } = useFix();
  const [isConfirming, setConfirming] = useState(false);
  const state = pullRequest.mergeState ? MERGE_STATE_WORDS[pullRequest.mergeState] : undefined;
  const target = pullRequest.base ? ` into ${pullRequest.base}` : "";
  const name = pullRequest.number ? `pull request #${pullRequest.number}` : "the pull request";
  const refresh = actions.refreshPullRequest.mutate;

  useEffect(() => {
    refresh(run.id);
  }, [refresh, run.id]);

  return (
    <>
      {state && <p className={state.canMerge ? undefined : "problem"}>{state.text}</p>}
      {isConfirming ? (
        <div className="confirm">
          <p>
            Merge {name}
            {target}? GitHub merges it and deletes the branch there, and tend marks the item done.
          </p>
          <div className="fix-actions">
            <button
              type="button"
              className="primary"
              onClick={() => actions.merge.mutate(run.id)}
              disabled={actions.merge.isPending}
            >
              {actions.merge.isPending ? "Merging…" : "Yes, merge it"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={actions.merge.isPending}>
              Not yet
            </button>
          </div>
        </div>
      ) : (
        <div className="fix-actions">
          <button
            type="button"
            className="primary"
            onClick={() => setConfirming(true)}
            disabled={state?.canMerge === false}
          >
            Merge it
          </button>
          <a className="button" href={pullRequest.url} target="_blank" rel="noreferrer">
            Open it on GitHub
          </a>
        </div>
      )}
    </>
  );
}

/** After you keep it: push and open the pull request in one click, merge it from here, then the item is done. */
function KeptPanel({ run, failure }: { run: FixRun; failure?: Error }): ReactElement {
  const { actions } = useFix();
  const pullRequest = run.pullRequest;
  const name = pullRequest?.number ? `Pull request #${pullRequest.number}` : "The pull request";
  const link = pullRequest && (
    <div className="fix-actions">
      <a className="button" href={pullRequest.url} target="_blank" rel="noreferrer">
        Open it on GitHub
      </a>
    </div>
  );
  if (pullRequest?.state === "merged") {
    return (
      <section className="decision" aria-labelledby="decision-title">
        <h2 id="decision-title" className="section-title">
          {name} is merged
        </h2>
        {link}
        <p className="quiet fix-explain">
          {pullRequest.itemDone
            ? "tend marked the item done, with the pull request's title as the note."
            : "tend marks the item done in a moment."}
        </p>
      </section>
    );
  }
  if (pullRequest) {
    return (
      <section className="decision" aria-labelledby="decision-title">
        <h2 id="decision-title" className="section-title">
          {pullRequest.state === "closed" ? `${name} was closed without merging` : `${name} is open`}
        </h2>
        {pullRequest.state === "closed" ? (
          <>
            {link}
            <p className="quiet fix-explain">The item stays on your list.</p>
          </>
        ) : (
          <>
            {failure && <p className="problem">{failure.message}</p>}
            <ChecksWarning run={run} />
            <MergeControls run={run} pullRequest={pullRequest} />
            <p className="quiet fix-explain">
              Merge it here or on GitHub. Either way, tend marks the item done with the pull request's title.
            </p>
          </>
        )}
      </section>
    );
  }
  return (
    <section className="decision" aria-labelledby="decision-title">
      <h2 id="decision-title" className="section-title">
        Kept on its own branch
      </h2>
      {failure && <p className="problem">{failure.message}</p>}
      <ChecksWarning run={run} />
      <div className="fix-actions">
        <button
          type="button"
          className="primary"
          onClick={() => actions.publish.mutate(run.id)}
          disabled={actions.publish.isPending}
        >
          {actions.publish.isPending ? "Pushing…" : "Push and open a pull request"}
        </button>
      </div>
      <p className="quiet fix-explain">
        Nothing is pushed yet. This pushes the branch and opens a pull request, with the summary, the checks and the
        open questions as its description.
      </p>
    </section>
  );
}

function Facts({ run }: { run: FixRun }): ReactElement {
  const cost = totalCost(run);
  return (
    <dl className="fix-facts outcome-facts">
      <div>
        <dt>Branch</dt>
        <dd>{run.branch}</dd>
      </div>
      <ModelFact run={run} />
      {run.review?.model && (
        <div>
          <dt>Second look</dt>
          <dd>{run.review.model}</dd>
        </div>
      )}
      {run.endedAt && (
        <div>
          <dt>{run.sentBack?.length ? "Last round" : "Time"}</dt>
          <dd className="figure">{duration(roundStart(run), new Date(run.endedAt).getTime())}</dd>
        </div>
      )}
      {cost !== undefined && (
        <div>
          <dt>Cost if billed by the API</dt>
          <dd className="figure">${cost.toFixed(2)}</dd>
        </div>
      )}
    </dl>
  );
}

const DRAFT_PREFIX = "tend.fix-note.";

/** Your note to Claude, kept per fix for this browser session, so looking at another fix never loses it. */
function useDraft(id: string, fallback: string): [string | undefined, (text: string | undefined) => void] {
  const key = `${DRAFT_PREFIX}${id}`;
  const [draft, setDraftState] = useState<string | undefined>(() => sessionStorage.getItem(key) ?? undefined);
  const setDraft = (text: string | undefined): void => {
    setDraftState(text);
    if (text === undefined || text === fallback) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, text);
  };
  return [draft, setDraft];
}

/** Room kept above the sticky panel, matching its CSS top offset. */
const STICKY_TOP_PX = 20;

/**
 * True while the element fits in the window. A sticky panel taller than the window would hide its last buttons
 * inside its own scroll area, so it only sticks when it fits.
 */
function useFitsInWindow(element: RefObject<HTMLElement | null>): boolean {
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const measure = (): void => setFits(target.offsetHeight + STICKY_TOP_PX * 2 <= window.innerHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [element]);
  return fits;
}

/** Under the track once Claude is done: the suggestion and your call first, then the other ways and the details. */
export function FixOutcome({ run }: { run: FixRun }): ReactElement {
  const { actions } = useFix();
  const isReady = run.status === "ready";
  const canSendBack = isReady && run.sessionId !== undefined;
  const suggestionText = suggestedInstruction(run);
  const [draft, setDraft] = useDraft(run.id, suggestionText);
  const instruction = draft ?? suggestionText;
  const [isWriting, setWriting] = useState(draft !== undefined || suggestionText !== "");
  const [isConfirmingDiscard, setConfirmingDiscard] = useState(false);
  const [isShowingDiff, setShowingDiff] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const side = useRef<HTMLElement>(null);
  const sideFits = useFitsInWindow(side);
  const diff = useFixDiff(run.id, isShowingDiff && isReady);
  const ways = otherWays(run);
  const questions = run.questions ?? [];
  const found = run.found ?? [];
  const hasPick = suggestion(run) !== undefined;
  const reason = canSendBack ? sendBackReason(run) : undefined;
  const changedNothing = run.files.length === 0;
  const requests = canSendBack ? (run.requests ?? []) : [];
  const ranAllowed = (run.allowed ?? []).length > 0;
  // Once Claude names the commands it needs, letting it run them is the way forward, not a note.
  const blocked = isReady && requests.length === 0 ? blockedChecks(run) : undefined;
  const hasNote = isWriting && instruction.trim() !== "";
  // Once there is a note in the box, sending it is the next step; with nothing to keep, it is the only one.
  const sendFirst = hasNote || (requests.length === 0 && (reason !== undefined || changedNothing));
  const [isConfirmingAllow, setConfirmingAllow] = useState(false);
  const failure = fixError(actions, run.id);
  const added = run.files.reduce((sum, file) => sum + file.added, 0);
  const removed = run.files.reduce((sum, file) => sum + file.removed, 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the box is measured again whenever its text changes
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight + 2, MAX_BOX_PX)}px`;
  }, [instruction, isWriting]);

  const write = (text: string): void => {
    setDraft(text);
    setWriting(true);
    requestAnimationFrame(() => {
      box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      box.current?.focus({ preventScroll: true });
      box.current?.setSelectionRange(text.length, text.length);
    });
  };
  const send = (): void => {
    if (!isWriting) write("");
    else if (instruction.trim()) {
      actions.sendBack.mutate(
        { id: run.id, instruction: instruction.trim() },
        {
          onSuccess: () => {
            setDraft(undefined);
            // The page turns back into the live view: start where Claude's work is shown.
            window.scrollTo({ top: 0, behavior: "smooth" });
          },
        }
      );
    }
  };
  const answer = (question: string): void => {
    const start = instruction.trim() ? `${instruction.trim()}\n\n` : "";
    // Only the question itself: Claude sometimes adds a request after it.
    const asked = /^[^?]*\?/.exec(question)?.[0] ?? question;
    write(`${start}About "${asked}": `);
  };

  const sendButton = (
    <button
      key="send"
      type="button"
      className={sendFirst ? "primary" : undefined}
      onClick={send}
      disabled={actions.sendBack.isPending || (isWriting && !instruction.trim())}
    >
      {actions.sendBack.isPending ? "Sending…" : "Send to Claude"}
    </button>
  );
  const keepButton = (
    <button
      key="keep"
      type="button"
      className={sendFirst ? undefined : "primary"}
      onClick={() => actions.keep.mutate(run.id)}
      disabled={actions.keep.isPending}
    >
      {actions.keep.isPending
        ? "Keeping…"
        : reason !== undefined
          ? "Keep Claude's change anyway"
          : "Keep Claude's change"}
    </button>
  );

  const decision = isReady ? (
    <section className="decision" aria-labelledby="decision-title">
      <h2 id="decision-title" className="section-title">
        {requests.length > 0
          ? "Claude needs your go-ahead"
          : changedNothing
            ? ranAllowed
              ? "Claude ran what you allowed"
              : "Claude changed nothing"
            : "Your call on Claude's change"}
      </h2>
      {requests.length > 0 && (
        <div className="run-requests">
          <p className="decision-next">
            {requests.length === 1
              ? "Claude needs to run this command, which tend refuses unless you allow it."
              : "Claude needs to run these commands, which tend refuses unless you allow them."}{" "}
            It will run exactly what you see, once, and nothing else.
          </p>
          <ul>
            {requests.map((command) => (
              <li key={command}>
                {/* Lines break only between words, so a branch name like feat/web-dashboard is never split. */}
                <code>
                  {command.split(" ").map((word, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: words of one fixed command, never reordered
                    <Fragment key={index}>
                      {index > 0 && " "}
                      <span className="command-word">{word}</span>
                    </Fragment>
                  ))}
                </code>
              </li>
            ))}
          </ul>
          {isConfirmingAllow ? (
            <div className="confirm">
              <p>
                Let Claude run {requests.length === 1 ? "it" : "them"} now? What a command does outside this copy of the
                repo, like deleting a branch on GitHub, cannot be undone from tend.
              </p>
              <div className="fix-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    actions.allow.mutate(run.id, {
                      onSuccess: () => {
                        setConfirmingAllow(false);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      },
                    })
                  }
                  disabled={actions.allow.isPending}
                >
                  {actions.allow.isPending ? "Starting…" : "Yes, let Claude run it"}
                </button>
                <button type="button" onClick={() => setConfirmingAllow(false)} disabled={actions.allow.isPending}>
                  Not now
                </button>
              </div>
            </div>
          ) : (
            <div className="fix-actions">
              <button
                type="button"
                className={hasNote ? undefined : "primary"}
                onClick={() => setConfirmingAllow(true)}
              >
                {requests.length === 1 ? "Let Claude run it" : "Let Claude run them"}
              </button>
            </div>
          )}
        </div>
      )}
      {reason && <p className="decision-next">{reason}</p>}
      {blocked && (
        <p className="decision-next blocked">
          {blockedWords(blocked)} in tend, and a note will not change that: a fix's tools are fixed when it starts. Run{" "}
          {blocked.length === 1 ? "it" : "them"} yourself in the worktree (Open in editor below).
        </p>
      )}
      {!changedNothing && <ChecksWarning run={run} />}
      {questions.length > 0 && <Questions questions={questions} {...(canSendBack ? { onAnswer: answer } : {})} />}
      {failure && <p className="problem">{failure.message}</p>}
      {isWriting && canSendBack && (
        <label className="send-back">
          <span className="send-back-label">
            {instruction === suggestionText && suggestionText
              ? "To Claude, drafted by the second look"
              : "To Claude: what should it change?"}
          </span>
          <textarea
            ref={box}
            value={instruction}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={SEND_BACK_MAX_CHARS}
            rows={MIN_BOX_ROWS}
          />
        </label>
      )}
      {isWriting && canSendBack && suggestionText && instruction !== suggestionText && (
        <button type="button" className="link-button restore-suggestion" onClick={() => write(suggestionText)}>
          Use the second look's draft again
        </button>
      )}
      {isConfirmingDiscard ? (
        <div className="confirm">
          <p>Throw away Claude's change and its branch? Your project stays as it is. This cannot be undone.</p>
          <div className="fix-actions">
            <button
              type="button"
              className="primary"
              onClick={() => actions.discard.mutate(run.id)}
              disabled={actions.discard.isPending}
            >
              {actions.discard.isPending ? "Throwing it away…" : "Yes, throw it away"}
            </button>
            <button type="button" onClick={() => setConfirmingDiscard(false)} disabled={actions.discard.isPending}>
              Keep looking
            </button>
          </div>
        </div>
      ) : (
        <div className="fix-actions">
          {changedNothing
            ? canSendBack && sendButton
            : !canSendBack
              ? keepButton
              : sendFirst
                ? [sendButton, keepButton]
                : [keepButton, sendButton]}
          {changedNothing ? (
            // Nothing to lose: closing only removes Claude's copy of the repo.
            <button type="button" onClick={() => actions.discard.mutate(run.id)} disabled={actions.discard.isPending}>
              {actions.discard.isPending ? "Closing…" : "Close it"}
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmingDiscard(true)}>
              Throw it away
            </button>
          )}
        </div>
      )}
      <p className="quiet fix-explain">
        {changedNothing
          ? "Send to Claude gives it your note in the same conversation. Close it removes Claude's copy of the repo; your project stays as it is."
          : "Send to Claude gives it your note in the same conversation, then the second look reads the new change. Keep commits the change on its own branch, with any edits you made in your editor; main stays as it is and nothing is pushed."}
      </p>
    </section>
  ) : (
    <KeptPanel run={run} failure={failure} />
  );

  return (
    <div className="outcome">
      <Suggested run={run} />

      {/* Your call sits in the margin, beside Claude's suggestion, and stays in view while you read. */}
      <aside ref={side} className={`outcome-side${sideFits ? " sticks" : ""}`} aria-label="Your call">
        {decision}
      </aside>

      <div className="outcome-rest">
        {ways.length > 0 && <OtherWays ways={ways} canTry={canSendBack} onTry={(way) => write(tryInstead(way))} />}

        {!isReady && questions.length > 0 && (
          <section className="outcome-section">
            <Questions questions={questions} />
          </section>
        )}

        <section className="outcome-section" aria-labelledby="did-title">
          <h2 id="did-title" className="section-title">
            What Claude did
          </h2>
          {hasPick && run.summary && (
            <p className="outcome-summary">
              <Prose text={run.summary} />
            </p>
          )}
          <Others run={run} />
          {found.length > 0 && (
            <details className="other-report found">
              <summary>What it learned on the way ({found.length})</summary>
              <ul className="concerns">
                {found.map((fact) => (
                  <li key={fact}>
                    <Prose text={fact} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="outcome-files">
            <p>
              {run.files.length === 0 ? (
                "No files changed."
              ) : (
                <>
                  {plural(run.files.length, "file")} changed{" "}
                  <span className="figure">
                    <span className="added">+{added}</span> <span className="removed">−{removed}</span>
                  </span>
                </>
              )}
            </p>
            {isReady && run.files.length > 0 && (
              <>
                <button type="button" onClick={() => actions.open.mutate(run.id)} disabled={actions.open.isPending}>
                  {actions.open.isPending ? "Opening…" : "Open in editor"}
                </button>
                <button type="button" onClick={() => setShowingDiff(!isShowingDiff)} aria-expanded={isShowingDiff}>
                  {isShowingDiff ? "Hide the changes" : "Show the changes here"}
                </button>
                {actions.open.isSuccess && <span className="quiet">Opened in your editor.</span>}
              </>
            )}
          </div>
          {isShowingDiff && isReady && (
            <div className="fix-diff">
              {diff.isPending && <p className="quiet">Reading the changes…</p>}
              {diff.isError && <p className="problem">{diff.error.message}</p>}
              {diff.data && <DiffBlock diff={diff.data.diff} />}
            </div>
          )}
        </section>

        <details className="history">
          <summary>
            Step by step
            <span className="quiet history-meta">
              {" "}
              {[run.turns !== undefined ? plural(run.turns, "turn") : "", plural(run.steps.length, "step")]
                .filter(Boolean)
                .join(", ")}
            </span>
          </summary>
          <div className="history-body">
            {run.plan && run.plan.length > 0 && <Plan plan={run.plan} checks={run.checks} />}
            <StepList run={run} />
            <Facts run={run} />
          </div>
        </details>
      </div>
    </div>
  );
}
