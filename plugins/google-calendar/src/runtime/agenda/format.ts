// Formats shared by the Home dashboard pieces of <GoogleCalendarAgenda>, in the user's locale.

export const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
export const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
