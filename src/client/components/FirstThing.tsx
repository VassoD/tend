import { type ReactElement, useState } from "react";
import type { BoardActions } from "@/client/hooks/useBoard";
import { itemAction, itemEvidence, itemMark, itemState, itemWhy, splitTokens } from "@/client/lib/describe";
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

/** The handover's opening: the one action for today, and why it matters. */
export function FirstThing({ item, projectName, actions, onPutOff }: FirstThingProps): ReactElement {
  const [isShowingWhere, setIsShowingWhere] = useState(false);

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
    <section className={`first ${itemMark(item)}`} aria-label="First thing">
      <p className="state">
        <Mark kind={itemMark(item)} />
        {state ? `${state}, ${projectName}` : projectName}
      </p>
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
