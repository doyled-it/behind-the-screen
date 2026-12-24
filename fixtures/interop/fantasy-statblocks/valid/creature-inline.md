---
statblock: inline
bts-type: creature
bts-campaign: "[[Example Campaign]]"
---

With `statblock: inline` the creature is the first fenced `statblock` block in this note, so the name lives in the block and not in the frontmatter.

```statblock
name: Lantern Wisp
size: Tiny
type: elemental
ac: 13
hp: 9
speed: fly 30 ft.
stats: [3, 16, 10, 8, 12, 7]
cr: 0.25
traits:
  - name: Flicker
    desc: The wisp can move through gaps as narrow as one inch.
actions:
  - name: Spark
    desc: "Ranged Spell Attack: +4 to hit, range 30 ft. Hit: 5 (1d10) lightning damage."
```
