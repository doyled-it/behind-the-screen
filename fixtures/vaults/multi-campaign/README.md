# Multi-campaign fixture

Two campaigns in one vault, `alpha-road` and `beta-harbor`. Each has a campaign note, a note named `Session 1`, one NPC and one thread.

It tests that a reader resolves each note to its own campaign by `bts-campaign`, even though both session notes share a file name. Links use the path form (`[[campaigns/alpha-road/sessions/Session 1|Session 1]]`) because the bare name is ambiguous. All notes must pass the schemas.
