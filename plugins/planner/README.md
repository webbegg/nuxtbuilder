# @nuxtbuilder/plugin-planner

Plans Jira tickets and GitHub pull requests on the free time of the day.

- **Spots**: the free blocks of a day, between calendar events. A task dropped on a spot takes the
  whole of it. A spot holds one task, plus one per whole hour (under 1h: 1, 1h: 2, 2h: 3, 3h: 4…),
  and its tasks share its time equally, in order. The same task goes into a spot once, but into any
  number of spots. A spot is keyed by its end, because today's first spot starts at now.
- **Storage**: the placements are kept in `placements.json` in the plugin's data folder, on this
  machine only; nothing is written to the calendar. Days already over are dropped as they are read.

## Components

- `<PlannerDragSource>` wraps task lists and makes their rows draggable. A row is a task when it
  carries `data-task-id` (unique across sources), `data-task-source` (`jira` or `github`),
  `data-task-label` and `data-task-title`, as the jira and github plugins' rows do. A press becomes
  a drag once it moves 5px; a card follows the pointer with the task's planned time so far, and the
  row stays in its list. The click that ends a drag does not open the row. Escape cancels.
- `<PlannerOverlay :spots>` draws over an hour grid, in its coordinates: give it the `spots` of the
  google-calendar agenda's `grid-overlay` slot (`{ start, end, top, height }`, pixels from the
  grid's top). It shows the placed tasks. While a task is dragged, the spots that take it light up,
  the others say why not (`already here`, `full · N max`), and the hovered spot previews the drop
  in the slot under the pointer. Placed tasks drag again: within their spot to reorder, onto another
  spot to move. × removes one.

```vue
<PlannerDragSource><WorkPanel /></PlannerDragSource>
<Agenda>
  <template #grid-overlay="{ spots }"><PlannerOverlay :spots="spots" /></template>
</Agenda>
```

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:planner:placements` | the placements of today on: `{ [spot key]: { start, end, tasks } }` |
| `plugin:planner:save` | stores the placements sent, all of them, and answers with what it stored (malformed spots and tasks, extra tasks and days already over dropped) |

## Actions for the assistant

The assistant panel's chat can run these (kit ADR 0009). They only read, so they run without an
approval card.

| Action | What it answers |
| --- | --- |
| `plan` | Each planned spot, earliest first, with ISO start and end and its tasks |

## Modules for other plugins

- `@nuxtbuilder/plugin-planner/planner`: the channels and the pure placement rules (`place`,
  `refusal`, `capacity`, `spotKey`...), so another plugin checks a placement as the planner does.
- `@nuxtbuilder/plugin-planner/state`: the renderer state `<PlannerOverlay>` shows. `adopt(placements)`
  shows placements someone else already saved on `plugin:planner:save` (such as a day plan applied
  from Home), without saving them again.

## Tests

`pnpm --filter @nuxtbuilder/plugin-planner test`: the placement rules (capacity, refusals, the slot
under the pointer, moving, reordering, tallies, reading back a stored shape) and the main module
against a temporary data folder.
