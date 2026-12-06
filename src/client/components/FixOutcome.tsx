import { type ReactElement, useEffect, useRef, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import { fixError, useFixDiff } from "@/client/hooks/useFix";
import type { Mark as MarkKind } from "@/client/lib/describe";
import {
  asTask,
  checksSummary,
  helperReport,
  type OtherWay,
  otherWays,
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
const MAX_BOX_ROWS = 8;
const CHARS_PER_ROW = 80;

/** One mark for all the checks: the worst of them, so a single failure is not hidden among passes. */
function worstTone(tones: Tone[]): Tone {
  return (["broken", "look", "working", "fine"] as const).find((tone) => tones.includes(tone)) ?? "fine";
}

function ToneMark({ tone }: { tone: Tone }): ReactElement {
  return <Mark kind={TONE_MARK[tone]} label={TONE_WORDS[tone]} />;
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
      {run.model && (
        <div>
          <dt>Model</dt>
          <dd>{run.model}</dd>
        </div>
      )}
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
  const diff = useFixDiff(run.id, isShowingDiff && isReady);
  const ways = otherWays(run);
  const questions = run.questions ?? [];
  const found = run.found ?? [];
  const hasPick = suggestion(run) !== undefined;
  const reason = canSendBack ? sendBackReason(run) : undefined;
  // Once there is a note in the box, sending it is the next step.
  const sendFirst = reason !== undefined || (isWriting && instruction.trim() !== "");
  const failure = fixError(actions, run.id);
  const added = run.files.reduce((sum, file) => sum + file.added, 0);
  const removed = run.files.reduce((sum, file) => sum + file.removed, 0);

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
        { onSuccess: () => setDraft(undefined) }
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
      disabled={actions.keep.isPending || run.files.length === 0}
      title={run.files.length === 0 ? "Claude changed nothing." : undefined}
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
        Your call on Claude's change
      </h2>
      {reason && <p className="decision-next">{reason}</p>}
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
            rows={Math.min(MAX_BOX_ROWS, Math.max(MIN_BOX_ROWS, Math.ceil(instruction.length / CHARS_PER_ROW) + 1))}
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
          {!canSendBack ? keepButton : sendFirst ? [sendButton, keepButton] : [keepButton, sendButton]}
          <button type="button" onClick={() => setConfirmingDiscard(true)}>
            Throw it away
          </button>
        </div>
      )}
      <p className="quiet fix-explain">
        Send to Claude gives it your note in the same conversation, then the second look reads the new change. Keep
        commits the change on its own branch, with any edits you made in your editor; main stays as it is and nothing is
        pushed.
      </p>
    </section>
  ) : (
    <KeptPanel run={run} failure={failure} />
  );

  return (
    <div className="outcome">
      <Suggested run={run} />

      {/* Your call sits in the margin, beside Claude's suggestion, and stays in view while you read. */}
      <aside className="outcome-side" aria-label="Your call">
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
