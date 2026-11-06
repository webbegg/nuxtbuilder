import type { Meeting } from './meetings'

/**
 * Two meetings starting 30 seconds after `now`, so they are due right away: one with a
 * video link (Join), other links, notes and a calendar page, one with none of them. Used when the framework seeds the plugin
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
      videoUrl: 'https://meet.google.com/abc-defg-hij',
      links: [
        { label: 'More joining options (tel.meet)', url: 'https://tel.meet/abc-defg-hij?pin=1234' },
        { label: 'Link in location (zoom.us)', url: 'https://zoom.us/j/123456789' }
      ],
      description: 'Agenda:\n• Yesterday\n• Today\n• Blockers',
      calendarUrl: 'https://calendar.google.com/calendar/',
      color: '#039be5'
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
