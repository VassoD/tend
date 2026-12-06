import { type ReactElement, useState } from "react";
import { useFix } from "@/client/hooks/FixContext";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemAction, itemEvidence, itemKey, itemMark, itemState, itemWhy, splitTokens } from "@/client/lib/describe";
import { standing } from "@/client/lib/fix-standing";
import { ago } from "@/client/lib/format";
import type { InboxItem } from "@/shared/types";
import { Evidence } from "./Evidence";
import { ItemActions } from "./ItemActions";
import { Mark } from "./Mark";

interface FirstThingProps {
  item: InboxItem | undefined;
  projectName: string;
  actions: BoardActions;
  onPutOff: () => void;
}

/** "Claude is fixing it" reads on its own; "Ready for your call" needs to say whose. */
function fixLine(words: string): string {
  return /^(Claude|The)\b/.test(words) ? words : `Claude's fix: ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/** The handover's opening: the one action for today, and why it matters. */
export function FirstThing({ item, projectName, actions, onPutOff }: FirstThingProps): ReactElement {
  const [isShowingWhere, setIsShowingWhere] = useState(false);
  const { buttonFor } = useFix();
  const openFix = item ? buttonFor(itemKey(item)).open : undefined;

  if (!item) {
    return (
      <section className="first calm" aria-label="First thing">
        <h1 className="action">Nothing to hand over today.</h1>
        <p className="why">Everything is done, or put off until tomorrow. Write down anything that is on your mind.</p>
      </section>
    );
  }

  const state = itemState(item);
  const why = itemWhy(item);
  const evidence = itemEvidence(item);
  return (
    <section className={`first ${item.broken ? "broken" : itemMark(item)}`} aria-label="First thing">
      <p className="state">
        <Mark kind={itemMark(item)} isBroken={item.broken} />
        {state ? `${state}, ${projectName}` : projectName}
      </p>
      {openFix && (
        <p className="state fix-state">
          <Mark kind={standing(openFix).mark ?? "working"} />
          {fixLine(standing(openFix).words)}, started {ago(openFix.startedAt)}
        </p>
      )}
      <h1 className="action">
        {splitTokens(itemAction(item)).map((part, index) =>
          part.isToken ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence, never reordered
            <span key={index} className="token">
              {part.text}
            </span>
          ) : (
            part.text
          )
        )}
      </h1>
      {why && (
        <p className="why">
          <strong>Why it matters.</strong> {why}
        </p>
      )}
      {isShowingWhere && evidence && <Evidence text={evidence} />}
      <ItemActions item={item} actions={actions} isPrimary>
        <button type="button" onClick={onPutOff}>
          Not today <kbd>n</kbd>
        </button>
        {evidence && (
          <button type="button" aria-expanded={isShowingWhere} onClick={() => setIsShowingWhere((shown) => !shown)}>
            {isShowingWhere ? "Hide the source" : "Show the source"}
          </button>
        )}
      </ItemActions>
    </section>
  );
}
