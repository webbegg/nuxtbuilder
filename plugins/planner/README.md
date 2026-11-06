# @nuxtbuilder/plugin-planner

Plans Jira tickets and GitHub pull requests on the free time of the day.

- **Spots**: the free blocks of a day, between calendar events. A task dropped on a spot takes the
  whole of it. A spot holds one task, plus one per whole hour (under 1h: 1, 1h: 2, 2h: 3, 3h: 4…),
  and its tasks share its time equally, in order. The same task goes into a spot once, but into any
  number of spots. A spot is keyed by its end, because today's first spot starts at now.
- **Storage**: the placements are kept in `placements.json` in the plugin's data folder, on this
  machine only; nothing is written to the calendar. Days already over are dropped as they are read.

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:planner:placements` | the placements of today on: `{ [spot key]: { start, end, tasks } }` |
| `plugin:planner:save` | stores the placements sent, all of them, and answers with what it stored (malformed spots and tasks, extra tasks and days already over dropped) |

## Tests

`pnpm --filter @nuxtbuilder/plugin-planner test`: the placement rules (capacity, refusals, the slot
under the pointer, moving, reordering, tallies, reading back a stored shape) and the main module
against a temporary data folder.
