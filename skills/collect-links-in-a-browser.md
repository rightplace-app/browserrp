# Put several web addresses into one Browser as tabs

When you have two or more addresses for the person (research results, candidates, sources),
do not list links in chat. Put them in one Browser, so they can look through them and return.

1. Pick the Browser: `rprp resource ls --json`, type `rightplace.browser.page`. Reuse one that
   fits the topic; else create one named after it:
   `rprp resource create --project-id <id> --type rightplace.browser.page --name "<topic>"`.
2. Choose 5 to 15: the exact page (the product, the review), not a search page or home page.
3. One call, best first. Add a short `title` where the address does not say what it is:

   ```
   rprp execute --id @rightplace/browser.openTabs --args '{"resourceId":"<id>",
     "urls":["https://shop.example/desk-a",{"url":"https://shop.example/p/1187","title":"Desk B"}]}'
   ```

   `added` and `existing` give each tab's handle (`t4`). `skipped` with `limit` means the Browser
   is full (32). From a results page you have read, use `"links":{"tab":"t1","refs":["a5"]}`
   in place of `urls`. When full, do not close the person's tabs, say what did not fit.
4. Show it: `rprp open "<Browser name>"`. Report in two lines: the Browser, how many tabs, your
   finding. Do not repeat the addresses in chat.

`listTabs` shows what is there. `closeTabs` closes only tabs an agent opened;
`includePersonTabs` is for when the person asked you to close theirs.
Never open an address that carries a password, key or token.
