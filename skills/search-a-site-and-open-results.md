# Search a site and open the results as tabs

1. Prefer the site's search address in one `goto` (for example `…/search?q=<words>`); it needs
   no typing. Otherwise read `outline` with `find: "search"`, then `fill` and `press: "Enter"`.
2. End the same `actOnTab` with `"then":{"mode":"items","limit":15}`. You get rows with `ref`,
   `text` and, where shown, `price`.
3. Pick by the person's criteria (price, condition, rating, delivery). Skip sponsored rows.
4. `openTabs` with `"links":{"tab":"t1","refs":["a12","a19"]}`. Do not copy addresses yourself.
5. More than one site: one results tab per site, then one `openTabs` per site.
