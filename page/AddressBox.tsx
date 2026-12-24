import { Modal } from "@rightplace/ui";
import AddressPanel, { type AddressChoice, type AddressPanelProps } from "./AddressPanel.js";

export type AddressBoxMode = "current" | "new";
export type AddressBoxChoice = AddressChoice;

export interface AddressBoxProps extends Pick<AddressPanelProps, "initialText" | "tabs" | "findVisits" | "onChoose"> {
  onClose: () => void;
}

/**
 * The address panel over a website. Drawn by the page inside its own area with the host's
 * Modal (portaled to body, so the native website is cut out under it).
 */
export default function AddressBox({ onClose, ...panel }: AddressBoxProps) {
  return (
    <Modal
      open
      onClose={onClose}
      maxWidth={640}
      maxHeight="76dvh"
      aria-label="Address"
      className="comp-browser-applet__address-box"
    >
      <AddressPanel {...panel} focus onEscape={onClose} />
    </Modal>
  );
}
