// The picture of a note: a small one with the text, on every computer at once. The original comes only when somebody enlarges it.
import { useEffect, useState, type ReactElement } from "react";
import { Image as ImageIcon, X } from "lucide-react";
import { Button, Modal } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { NoteCalls, NotePicture, OriginalPicture } from "./api.js";
import { picture as drawable } from "./link.js";

const smallOf = (picture: NotePicture) => drawable(picture.preview, 60_000);

/** How soon the original is asked for again: while it comes, and while its computer has not stored it. */
const COMING_MS = 1500;
const WAITING_MS = 10_000;

export function pictureNote(found: OriginalPicture): string | null {
  if (found.state === "coming") return found.bytesTotal ? `Getting the original, ${Math.floor(((found.bytesDone ?? 0) / found.bytesTotal) * 100)}%` : "Getting the original";
  if (found.state === "waiting") return "The original is still on the other computer. It comes by itself.";
  return found.state === "failed" ? found.reason ?? "The original could not be fetched. Try again later." : null;
}

/** An address for `file` of the Browser's folder on this computer. */
async function urlOf(ctx: AppletCtx, resourceId: string, file: string): Promise<string | null> {
  const base = await ctx.sdk.fileUrls?.base({ resourceId }).catch(() => null);
  return base ? `${base.baseUrl.replace(/\/$/, "")}/${file.split("/").map(encodeURIComponent).join("/")}` : null;
}

function useOriginal(ctx: AppletCtx, calls: NoteCalls, picture: NotePicture): { url: string | null; note: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { id, file } = picture;
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = async (at: string) => {
      const found = await urlOf(ctx, calls.resourceId, at);
      if (!live) return;
      setUrl(found);
      setNote(found ? null : "The original could not be opened here.");
    };
    const ask = async () => {
      const found = await calls.getPicture({ id }).catch((): OriginalPicture => ({ state: "failed", file: "" }));
      if (!live) return;
      if (found.state === "here") { void show(found.file); return; }
      setNote(pictureNote(found));
      if (found.state !== "failed") timer = setTimeout(() => void ask(), found.state === "coming" ? COMING_MS : WAITING_MS);
    };
    void (file ? show(file) : ask());
    return () => { live = false; clearTimeout(timer); };
  }, [ctx, calls, id, file]);
  return { url, note };
}

/** The picture with a text. A press enlarges it. */
export function PictureTile({ picture, onOpen }: { picture: NotePicture; onOpen(): void }): ReactElement {
  const small = smallOf(picture);
  return (
    <button type="button" className="comp-page-notes__picture" aria-label="Open the screenshot" onClick={onOpen} data-rp-id={picture.id} data-rp-type="browser.note.picture" data-rp-label="Screenshot">
      {small ? <img src={small} alt="Screenshot" width={picture.width} height={picture.height} draggable={false} /> : <span className="comp-page-notes__picture-none"><ImageIcon size={16} aria-hidden />Screenshot</span>}
    </button>
  );
}

/** The picture of a note in the list, small: a press on the note opens it. */
export function PictureThumb({ picture }: { picture: NotePicture }): ReactElement {
  const small = smallOf(picture);
  return small ? <img className="comp-page-notes__thumb" src={small} alt="Screenshot" draggable={false} /> : <span className="comp-page-notes__small">Screenshot</span>;
}

/** The small one at the size of the original at once, then the original in its place. */
export function PictureWindow({ ctx, calls, picture, onClose }: { ctx: AppletCtx; calls: NoteCalls; picture: NotePicture; onClose(): void }): ReactElement {
  const { url, note } = useOriginal(ctx, calls, picture);
  const src = url ?? smallOf(picture);
  return (
    <Modal open onClose={onClose} aria-label="Screenshot" maxWidth={1100} className="comp-note-picture overflow-hidden">
      <header className="comp-page-notes__bar">
        <span className="comp-page-notes__title">Screenshot</span>
        <span className="comp-page-notes__small">{picture.width} × {picture.height}</span>
        <span role="status" className="comp-page-notes__small comp-note-picture__note">{note}</span>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X aria-hidden /></Button>
      </header>
      <div className="comp-note-picture__body">
        {src ? <img src={src} alt="Screenshot" style={{ width: picture.width, aspectRatio: `${picture.width} / ${picture.height}` }} /> : <ImageIcon size={32} aria-hidden />}
      </div>
    </Modal>
  );
}
