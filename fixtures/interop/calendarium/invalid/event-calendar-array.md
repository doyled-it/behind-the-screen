---
bts-type: event
bts-campaign: "[[Example Campaign]]"
fc-date: "1402-03-15"
fc-calendar:
  - Example Calendar
  - Other Calendar
---

Fails: the docs allow an array, but Calendarium calls `.trim()` on `fc-calendar`, so only a single string is supported.
