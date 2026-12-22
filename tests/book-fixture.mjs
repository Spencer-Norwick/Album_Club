import {readFileSync} from 'node:fs'

export const artwork = 'data:image/jpeg;base64,'+readFileSync('docs/art/blue.jpg').toString('base64')

export function weekDate(week) {
  return new Date(Date.UTC(2027, 0, 4) + (week - 1) * 7 * 86400000).toISOString().slice(0, 10)
}

export function sampleExport() {
  const members = ['Alex Rowan', 'Maya Chen', 'Theo Brooks']
  return {
    version: 2,
    id: 1,
    name: 'Album Club 2027',
    start: '2027-01-04',
    weeks: 52,
    members,
    picks: [
      {week: 1, title: 'High Country', artist: 'Mara Vale', link: '', note: 'A bright first listen.', owner: 0, updated: '2027-01-04T09:00:00.000Z'},
      {week: 2, title: 'Blue Hour', artist: 'The Kiso Trio', link: 'https://example.org/blue-hour', note: 'A record for the blue hour: patient, luminous and full of night air. Play it after the last light leaves the room.', owner: 1, updated: '2027-01-11T09:00:00.000Z'},
      {week: 3, title: 'Paper Lanterns', artist: 'June Harbour', link: '', note: 'Next week.', owner: 2, updated: '2027-01-18T09:00:00.000Z'}
    ],
    reviews: [
      {week: 2, member: 0, reaction: 'The slow opening felt like watching a harbour settle after a storm. I kept returning to the space between the piano and the room.', track: 'Harbour Light', updated: '2027-01-12T19:15:00.000Z'},
      {week: 2, member: 1, reaction: 'It asks for your attention gently, then gives the whole evening back to you.', track: '', updated: '2027-01-12T20:40:00.000Z'},
      {week: 2, member: 2, reaction: 'By the last piece I had stopped noticing the time. The brushed drums and long shadows at the end are the thing I will remember.', track: 'After the Rain', updated: '2027-01-13T08:05:00.000Z'}
    ],
    assignments: [],
    themes: [{month: '2027-01', theme: 'After dark'}],
    covers: [2],
    artwork: {2: artwork},
    schedule: Array.from({length: 52}, (_, index) => ({
      date: weekDate(index + 1),
      week: index + 1,
      selector: members[index % members.length]
    })),
    policies: members.map(() => ({periods: [[1, 52]], history: 'joined', active: true}))
  }
}
