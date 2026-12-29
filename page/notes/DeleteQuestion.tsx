import { useEffect, useRef, type ReactElement } from "react";
import { ConfirmProvider, useConfirm } from "@rightplace/ui";

interface Props { what: "note" | "reply"; onAnswer(yes: boolean): void }

/** Asks before something is deleted for everybody. In a window of the app, which a website cannot press. */
export function DeleteQuestion(props: Props): ReactElement {
  return <ConfirmProvider><Question {...props} /></ConfirmProvider>;
}

function Question({ what, onAnswer }: Props): null {
  const confirm = useConfirm();
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  useEffect(() => {
    let live = true;
    void confirm({ title: `Delete this ${what}?`, description: "It is deleted for everybody who uses this Browser. This cannot be undone.", confirmLabel: "Delete", variant: "danger" })
      .then((yes) => { if (live) answer.current(yes); });
    return () => { live = false; };
  }, [confirm, what]);
  return null;
}
