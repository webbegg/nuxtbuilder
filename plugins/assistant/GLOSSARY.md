# Assistant

A day assistant inside a NuxtBuilder app: a briefing of the user's day, an inbox of unread GitHub
and Jira items they can set aside, and a plan for the free time. Framework terms (plugin, channel,
main module, plugin data directory) are defined in the [kit glossary](../../packages/kit/GLOSSARY.md).
How it works lives in the [README](README.md).

## Language

### The day

**Briefing**:
The short summary of the user's day that Claude writes from today's meetings, the inbox and the
open tickets and pull requests, with the inbox items that deserve attention and a day plan. It is
generated on demand, not stored, and answers on one session so follow-up questions keep its context.
_Avoid_: Digest, report, summary (the summary is the briefing's text)

**Day plan**:
Claude's proposal to place candidate tasks (open Jira tickets, pull requests to review or of the
user's own) on the free spots of the day. Each placement is checked against the real free spots and
the planner's capacity before it is shown; the ones that do not fit are dropped. Applying the plan
adds the placements to the planner's; nothing is written to the calendar.
_Avoid_: Schedule, agenda (the agenda is the calendar's events)

### The inbox

**Inbox item**:
One thing waiting for the user, from GitHub (an unread notification, with its latest comment) or
Jira (a recent comment by someone else, or an open assigned ticket), identified by its key
`<source>:<kind>:<id>` and dated by its last activity.
_Avoid_: Notification (a GitHub inbox item is one, a Jira one is not), message

**Triage**:
What the user did with inbox items, kept on this machine only: which are snoozed or discarded, and
the item's last activity at that moment. GitHub and Jira are never written to.
_Avoid_: Read state (neither service learns of it), filter

**Snooze**:
Hides an inbox item until a time: an hour from now, or tomorrow at 09:00. The item comes back at
that time, or earlier if it has newer activity.
_Avoid_: Mute, postpone

**Discard**:
Hides an inbox item until it has newer activity than when it was discarded.
_Avoid_: Delete, dismiss, mark as read (nothing is deleted or marked on GitHub or Jira)
