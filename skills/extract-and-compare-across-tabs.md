# Pull the same facts from many tabs and compare

1. Decide the columns first (for a purchase: name, price with currency, condition, delivery
   cost, seller rating, return terms).
2. `readTabs` with `"mode":"data"` over all the tabs: one call, a row per tab.
3. Where a column is missing: read one such tab with `outline` or `text` to find it, then
   `readTabs` over the rest with `"mode":"fields","fields":{"price":".price"}`.
4. Normalise yourself: same currency, total = price + delivery. Mark what you could not find as
   unknown; never guess a price.
5. Give the comparison as a table, best first, and name the tab (`t4`) for each row.
