import type { Meeting } from './meetings'

/**
 * Two meetings starting 30 seconds after `now`, so they are due right away: one with a
 * video link (Join), one without. Used when the framework seeds the plugin
 * (`ctx.devSeed`), which never happens in a packaged app.
 */
export function devSeedMeetings(now: number): Meeting[] {
  const start = now + 30_000
  const end = start + 30 * 60_000
  return [
    {
      id: 'dev-seed-standup',
      title: 'Daily standup',
      start,
      end,
      organizer: 'ada@example.com',
      videoUrl: 'https://meet.google.com/abc-defg-hij'
    },
    {
      id: 'dev-seed-review',
      title: 'Design review',
      start,
      end,
      organizer: 'grace@example.com'
    }
  ]
}
