# Fill in a form and submit it (bookings, enquiries, orders)

1. Get the facts from the person before you start: what, when, for whom, contact details.
   Never invent a name, phone number, address or date.
2. Read the form with `outline`. Fill what you can in one `actOnTab` (`fill`, `select`, `check`).
   Its `view` shows what changed: forms often change as they are filled (times appear after a
   date). Use `type` where `fill` does not take.
3. Check the filled values before going on.
4. The step that commits (Book, Send, Place order, Delete) must carry `confirm`, one plain
   sentence of what will happen: who, what, when, how much.
   `{"click":"a31","confirm":"Book a table for 2 at Mono, Friday 19:00, under Kim"}`.
   The person answers in the Browser. `declined`: stop and ask what to change.
5. `needs_person` (a password, a code, a card), a sign-in or a human check: load
   `hand-off-to-the-person`.
6. After submitting, read the result (`"mode":"text","find":"confirm"`) and report the
   confirmation number or the error exactly as shown. `captureTab` the confirmation.
