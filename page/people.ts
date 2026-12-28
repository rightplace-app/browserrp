import { useEffect, useState } from "react";
import * as RightPlaceUI from "@rightplace/ui";

// A page that imports a name an older RightPlace does not have would not load at all there.
export const usePeople = (RightPlaceUI as Partial<typeof RightPlaceUI>).usePeople ?? (() => ({ people: [], me: null, known: false }));

/** Pictures made so far, by the picture they are made from. */
const small = new Map<string, string | null>();

/** A square picture of 48 pixels as a data: address: a sidebar row takes no larger one. */
async function shrink(src: string): Promise<string | null> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    canvas.getContext("2d")?.drawImage(image, 0, 0, 48, 48);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/** The small picture of each of `sources`, as far as they are ready. */
export function useSmallPictures(sources: readonly string[]): ReadonlyMap<string, string | null> {
  const [, drawn] = useState(0);
  const key = sources.join("\n");
  useEffect(() => {
    let live = true;
    for (const src of key ? key.split("\n") : []) {
      if (small.has(src)) continue;
      small.set(src, null);
      void shrink(src).then((picture) => {
        small.set(src, picture);
        if (live) drawn((count) => count + 1);
      });
    }
    return () => { live = false; };
  }, [key]);
  return small;
}
