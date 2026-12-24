# Keep pictures of pages in a document

1. `captureTab` with all the tabs you need, once. You get file paths; the picture is the visible
   part of each page, so scroll there first with `actOnTab` when it matters.
2. Docs: pick or create a Docs Resource and find its folder as the Docs skills say. Copy the
   pictures into its `media/` folder with `@rightplace/docs.copyFiles`, and refer to them as
   `media/<file>` in the Markdown you write with `@rightplace/docs.writeFile`.
3. Do not send pictures through the chat unless the person asks to see one there.
