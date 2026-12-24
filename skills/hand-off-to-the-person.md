# Hand a tab to the person

For a sign-in, a human check, a one-time code, a payment, or anything only they may do.

1. `handOffTab` with the tab, a `reason` (`sign_in`, `human_check`, `code`, `payment`, `other`)
   and a `message` that says exactly what to do: "Sign in to this shop, then press Done".
   Show the Browser if it is not on screen: `rprp open "<Browser name>"`.
2. Say the same in chat and end your turn. Do not wait in a loop or retry. Never ask for a
   password, code or card number in chat, and never type one.
3. When they return: `listTabs` says `handOff: "done"`. Read the tab again and go on.
