export const members = [
  {
    id: "alex",
    name: "Alex",
    role: "Host",
    color: "#df5524",
    deep: "#a93b15",
    persona: "Long Game",
    tagline: "Long notes, patient records, and a weakness for a perfect opening track.",
    quote: "I wanted to start at year zero. Ten tracks, no wasted bars, Queensbridge rendered like a film.",
    sigil: "A"
  },
  {
    id: "maya",
    name: "Maya",
    role: "Selector",
    color: "#c25774",
    deep: "#82364b",
    persona: "Hook Hunter",
    tagline: "If a chorus opens a door, Maya will walk through it twice.",
    quote: "A record that can hold a whole life in it. I wanted the soul, the raps, the hooks, the skits—all of it.",
    sigil: "M"
  },
  {
    id: "sam",
    name: "Sam",
    role: "Selector",
    color: "#8b9a62",
    deep: "#5b663a",
    persona: "Sharp Edges",
    tagline: "Always looking for the moment a record stops behaving.",
    quote: "I wanted a record that sounds like a machine discovering it has a pulse. No one else could have made this.",
    sigil: "S"
  },
  {
    id: "jo",
    name: "Jo",
    role: "Selector",
    color: "#479197",
    deep: "#2c646a",
    persona: "Window Seat",
    tagline: "Takes the scenic route, especially with headphones.",
    quote: "I wanted a record that could end the season by opening the ceiling.",
    sigil: "J"
  }
]

export const themes = [
  {
    id: "canon",
    name: "The canon",
    month: "September",
    range: "Weeks 01–04",
    from: "#df5524",
    to: "#f0a63b",
    blurb: "Four records that rewired the language."
  },
  {
    id: "pressure",
    name: "Pressure",
    month: "October",
    range: "Weeks 05–08",
    from: "#6f5a7a",
    to: "#9b7f95",
    blurb: "Tense, heavy, and built for headphones."
  },
  {
    id: "close",
    name: "Close listening",
    month: "November",
    range: "Weeks 09–12",
    from: "#3b7d84",
    to: "#8b9a62",
    blurb: "Four records that reward the room going quiet."
  }
]

export const weeks = [
  {
    week: 1,
    date: "2026-09-07",
    theme: "canon",
    selector: "alex",
    title: "Illmatic",
    artist: "Nas",
    catalog: "AC–001",
    cover: "/wrapped/covers/01-illmatic.jpg",
    mood: { electric: 0.76, cinematic: 0.64 },
    tracks: ["The Genesis", "N.Y. State of Mind", "Life's a Bitch", "The World Is Yours", "Halftime", "Memory Lane (Sittin' in da Park)", "One Love", "One Time 4 Your Mind", "Represent", "It Ain't Hard to Tell"],
    note: "I wanted to start at year zero. Ten tracks, no wasted bars, and Queensbridge rendered like a film. Headphones in.",
    reactions: [
      {
        member: "alex",
        track: "N.Y. State of Mind",
        text: "Ten tracks and not a wasted bar. “N.Y. State of Mind” turns a few blocks into a whole film, and the beat still sounds like it was carved out of concrete. The blueprint was poured here."
      },
      {
        member: "maya",
        track: "The World Is Yours",
        text: "I came for the famous opening and stayed for how loose the drums feel under how precise he is. “The World Is Yours” has been in my head all week. It feels effortless, which is probably the hardest thing to do."
      },
      {
        member: "sam",
        track: "Memory Lane (Sittin' in da Park)",
        text: "Sometimes canon records feel like homework. Not this one. “Memory Lane” is so quiet and specific that it sneaks up on you. The stakes are high all the way through and it never raises its voice just to prove it."
      },
      {
        member: "jo",
        track: "The World Is Yours",
        text: "I keep hearing a city in the background of every line—not just named, but built. “The World Is Yours” glides. I understand now why people talk about this one like it changed the weather."
      }
    ]
  },
  {
    week: 2,
    date: "2026-09-14",
    theme: "canon",
    selector: "maya",
    title: "Blue",
    artist: "Joni Mitchell",
    catalog: "AC–002",
    cover: "/wrapped/covers/02-blue.jpg",
    mood: { electric: 0.12, cinematic: 0.42 },
    tracks: ["All I Want", "My Old Man", "Little Green", "Carey", "Blue", "California", "This Flight Tonight", "River", "A Case of You", "The Last Time I Saw Richard"],
    note: "I needed something that could sit in a room without trying to fill it. This is one of the most open records I know.",
    reactions: [
      {
        member: "alex",
        track: "A Case of You",
        text: "“A Case of You” is so direct it almost feels unfair. The whole album sounds like it was recorded close enough to hear the room breathe. I keep noticing new details in the guitar, then losing the plot of the song entirely."
      },
      {
        member: "maya",
        track: "Blue",
        text: "The title track is the one I’ll keep coming back to. It isn’t a confession so much as a door left open, and the melody knows how to wait. I understand why people treat this record like a diary they were allowed to read."
      },
      {
        member: "sam",
        track: "River",
        text: "I always expect Blue to be too soft for me and then “River” lands and I’m staring out the window like a fool. It earns every bit of its reputation without asking you to agree with it."
      },
      {
        member: "jo",
        track: "A Case of You",
        text: "“A Case of You” is the one I keep returning to—a song that makes devotion sound matter-of-fact. The album never raises its voice, and somehow that makes it hit harder. I wanted to stay in the room after it ended."
      }
    ]
  },
  {
    week: 3,
    date: "2026-09-21",
    theme: "canon",
    selector: "sam",
    title: "Master of Puppets",
    artist: "Metallica",
    catalog: "AC–003",
    cover: "/wrapped/covers/03-master-of-puppets.jpg",
    mood: { electric: 0.92, cinematic: 0.44 },
    tracks: ["Battery", "Master of Puppets", "The Thing That Should Not Be", "Welcome Home (Sanitarium)", "Disposable Heroes", "Leper Messiah", "Orion", "Damage, Inc."],
    note: "Welcome to heavy week. No warm-up, no irony. Just the best metal band of their era at full speed.",
    reactions: [
      {
        member: "alex",
        track: "Orion",
        text: "“Master of Puppets” is a machine that starts at a sprint and somehow finds another gear. I admire the discipline more than I love the shouting, but “Orion” is genuinely beautiful—the one I’ll come back to."
      },
      {
        member: "maya",
        track: "Master of Puppets",
        text: "I was prepared to be overwhelmed and instead got hooked by the riffs. “Welcome Home (Sanitarium)” has an actual mood, not just volume. “Master of Puppets” is the easy favorite, but the clean middle section is what surprised me."
      },
      {
        member: "sam",
        track: "Orion",
        text: "This is the record I wanted for week three. “Orion” is the reason metal can be beautiful; “Battery” is the reason it can feel like a fist. The production still sounds enormous without turning to mush."
      },
      {
        member: "jo",
        track: "Welcome Home (Sanitarium)",
        text: "The first thing I noticed was how much space there is between the riffs. “Welcome Home (Sanitarium)” pulls you in before it starts throwing punches. I didn’t expect this to feel so careful."
      }
    ]
  },
  {
    week: 4,
    date: "2026-09-28",
    theme: "canon",
    selector: "jo",
    title: "In Rainbows",
    artist: "Radiohead",
    catalog: "AC–004",
    cover: "/wrapped/covers/04-in-rainbows.jpg",
    mood: { electric: 0.44, cinematic: 0.68 },
    tracks: ["15 Step", "Bodysnatchers", "Nude", "Weird Fishes/Arpeggi", "All I Need", "Faust Arp", "Reckoner", "House of Cards", "Jigsaw Falling into Place", "Videotape"],
    note: "A record that sounds like a room slowly changing color. I wanted something lush for the end of September.",
    reactions: [
      {
        member: "alex",
        track: "Weird Fishes/Arpeggi",
        text: "“Weird Fishes/Arpeggi” builds the way a tide comes in—you don’t notice how deep you are until you’re in it. The whole record balances anxiety with something close to tenderness. I’ll be listening to this one for a long time."
      },
      {
        member: "maya",
        track: "Reckoner",
        text: "“Reckoner” is the door into the album for me: a groove, a falsetto, a little space to breathe. Some of the experiments drift past me, but that one is perfect. I’m glad I listened on headphones."
      },
      {
        member: "sam",
        track: "Videotape",
        text: "I came for “Bodysnatchers” and stayed for the restraint everywhere else. “Videotape” feels like the last page of a book, or maybe a window closing. I didn’t expect to be this moved by a band this famous."
      },
      {
        member: "jo",
        track: "Nude",
        text: "“Weird Fishes/Arpeggi” makes me feel like I’m underwater and late for something. “Nude” is the one I’m taking with me, though. This album feels like a warm room with the lights off."
      }
    ]
  },
  {
    week: 5,
    date: "2026-10-05",
    theme: "pressure",
    selector: "alex",
    title: "To Pimp a Butterfly",
    artist: "Kendrick Lamar",
    catalog: "AC–005",
    cover: "/wrapped/covers/05-to-pimp-a-butterfly.jpg",
    mood: { electric: 0.34, cinematic: 0.86 },
    tracks: ["Wesley's Theory", "For Free? (Interlude)", "King Kunta", "Institutionalized", "These Walls", "u", "Alright", "For Sale? (Interlude)", "Momma", "Hood Politics", "How Much a Dollar Cost", "Complexion (A Zulu Love)", "The Blacker the Berry", "You Ain't Gotta Lie (Momma Said)", "i", "Mortal Man"],
    note: "October starts heavy. This record has more ideas in one track than most albums have in a year. I wanted us to sit with all of them.",
    reactions: [
      {
        member: "alex",
        track: "How Much a Dollar Cost",
        text: "“How Much a Dollar Cost” is the hinge for me—a whole moral argument in one conversation. The jazz players are not decoration; they are arguing with every voice. Dense, demanding, and worth the effort."
      },
      {
        member: "maya",
        track: "Alright",
        text: "“Alright” is the song I needed after the first listen. The whole record is restless and sometimes overwhelming, but that hook opens a window. I don’t always know where I am, and I still want to go back."
      },
      {
        member: "sam",
        track: "The Blacker the Berry",
        text: "“The Blacker the Berry” hits like a door kicked open. I don’t love every skit, but I respect a record that refuses to make itself easy. The last track had me sitting still for a minute."
      },
      {
        member: "jo",
        track: "Mortal Man",
        text: "“Mortal Man” feels like the room holding its breath. I kept noticing how much the music allows silence to matter. It’s a lot, and I mean that as a compliment."
      }
    ]
  },
  {
    week: 6,
    date: "2026-10-12",
    theme: "pressure",
    selector: "maya",
    title: "Unknown Pleasures",
    artist: "Joy Division",
    catalog: "AC–006",
    cover: "/wrapped/covers/06-unknown-pleasures.jpg",
    mood: { electric: 0.40, cinematic: 0.48 },
    tracks: ["Disorder", "Day of the Lords", "Candidate", "Insight", "New Dawn Fades", "She's Lost Control", "Shadowplay", "Wilderness", "Interzone", "I Remember Nothing"],
    note: "October needed some cold air. I wanted those guitar lines and that voice in a dark room.",
    reactions: [
      {
        member: "alex",
        track: "New Dawn Fades",
        text: "“New Dawn Fades” is the center of the record for me—a slow reveal that never quite resolves. The production is spare and icy, but the bass keeps it human. It sounds like a city at 4 a.m., which is exactly what I wanted."
      },
      {
        member: "maya",
        track: "Disorder",
        text: "“Disorder” opens the door at full speed and doesn’t look back. I love how the guitars are allowed to be sharp. The whole album is lean, moody, and completely in control of its own temperature."
      },
      {
        member: "sam",
        track: "She's Lost Control",
        text: "“She’s Lost Control” is the obvious choice and I don’t care. That bass line is a pulse you can feel in your teeth. I came into this expecting a museum piece and left with a song stuck in my head."
      },
      {
        member: "jo",
        track: "Shadowplay",
        text: "“Shadowplay” has the most beautiful kind of urgency. The album feels like a room with one window open on a cold night. I’m keeping it for late walks."
      }
    ]
  },
  {
    week: 7,
    date: "2026-10-19",
    theme: "pressure",
    selector: "sam",
    title: "Homogenic",
    artist: "Björk",
    catalog: "AC–007",
    cover: "/wrapped/covers/07-homogenic.jpg",
    mood: { electric: 0.68, cinematic: 0.82 },
    tracks: ["Hunter", "Jóga", "Unravel", "Bachelorette", "All Neon Like", "5 Years", "Immature", "Alarm Call", "Pluto", "All Is Full of Love"],
    note: "I wanted a record that sounds like a machine discovering it has a pulse. No one else could have made this.",
    reactions: [
      {
        member: "alex",
        track: "Jóga",
        text: "“Jóga” is enormous and intimate at the same time—a landscape with a heartbeat in the middle. The string arrangements feel like weather systems. I keep coming back to the title’s restraint at the end."
      },
      {
        member: "maya",
        track: "Unravel",
        text: "“Unravel” is the one that gets under my skin. The whole album is dramatic without being messy; every sound has a job. I was surprised how much warmth I found inside all that glass and static."
      },
      {
        member: "sam",
        track: "Bachelorette",
        text: "“Bachelorette” is pure theater and I love it. “Pluto” is the moment the room catches fire. Björk makes a breakup record that sounds like a volcanic eruption and somehow it’s still elegant."
      },
      {
        member: "jo",
        track: "Jóga",
        text: "“Jóga” made me feel like I’d stepped out of my own body for four minutes. The strings and the electronic pulse don’t fight; they braid together. Beautiful and completely strange."
      }
    ]
  },
  {
    week: 8,
    date: "2026-10-26",
    theme: "pressure",
    selector: "jo",
    title: "Loveless",
    artist: "My Bloody Valentine",
    catalog: "AC–008",
    cover: "/wrapped/covers/08-loveless.jpg",
    mood: { electric: 0.16, cinematic: 0.96 },
    tracks: ["Only Shallow", "Loomer", "Touched", "To Here Knows When", "When You Sleep", "I Only Said", "Come in Alone", "Sometimes", "Blown a Wish", "What You Want", "Soon"],
    note: "The loudest quiet record I know. Play it at a volume that makes the room feel larger.",
    reactions: [
      {
        member: "alex",
        track: "Sometimes",
        text: "“Sometimes” is like hearing a song from inside a snowbank—warm at the center, blurred at the edges. The guitars don’t hide the melody; they make you lean in to find it. I loved letting it wash over me."
      },
      {
        member: "maya",
        track: "When You Sleep",
        text: "“Only Shallow” hits like a wall of pink light, and “When You Sleep” is the melody I’ll be humming tomorrow. I don’t need to understand every texture to know this one is doing something special."
      },
      {
        member: "sam",
        track: "Soon",
        text: "I kept turning the volume up to find the vocals and eventually gave up and let the guitars win. “Soon” is a beautiful way to float out of the room. It’s the least heavy “loud” record we’ve played."
      },
      {
        member: "jo",
        track: "Sometimes",
        text: "“Sometimes” feels like a memory that keeps rewriting itself. I love how the record is soft and enormous at once. I can’t imagine the season without it now."
      }
    ]
  },
  {
    week: 9,
    date: "2026-11-02",
    theme: "close",
    selector: "alex",
    title: "Pink Moon",
    artist: "Nick Drake",
    catalog: "AC–009",
    cover: "/wrapped/covers/09-pink-moon.jpg",
    mood: { electric: 0.06, cinematic: 0.14 },
    tracks: ["Pink Moon", "Place to Be", "Road", "Which Will", "Horn", "Things Behind the Sun", "Know", "Parasite", "Free Ride", "Harvest Breed", "From the Morning"],
    note: "After all that noise, I wanted a record that could fit in one hand. Just voice, guitar, and the room.",
    reactions: [
      {
        member: "alex",
        track: "From the Morning",
        text: "“From the Morning” is the kind of song that makes a day feel possible. The record is so spare that every small decision matters. I love how it never asks for more time than it needs."
      },
      {
        member: "maya",
        track: "Pink Moon",
        text: "“Pink Moon” is almost too short to catch, which is why I keep pressing repeat. The whole album feels like a window left open at dusk. I wish it were longer and I know it shouldn’t be."
      },
      {
        member: "sam",
        track: "Things Behind the Sun",
        text: "“Things Behind the Sun” has a quiet unease that I didn’t expect. I kept waiting for a full band and then realized the space was the band. It’s a hard record to put on in the background."
      },
      {
        member: "jo",
        track: "Pink Moon",
        text: "“Pink Moon” feels like someone opening a curtain just enough to let the light in. I listened with headphones and heard the guitar strings doing as much work as the voice. It’s beautiful without making a show of it."
      }
    ]
  },
  {
    week: 10,
    date: "2026-11-09",
    theme: "close",
    selector: "maya",
    title: "The Miseducation of Lauryn Hill",
    artist: "Lauryn Hill",
    catalog: "AC–010",
    cover: "/wrapped/covers/10-the-miseducation-of-lauryn-hill.jpg",
    mood: { electric: 0.54, cinematic: 0.58 },
    tracks: ["Intro", "Lost Ones", "Ex-Factor", "To Zion", "Doo Wop (That Thing)", "Superstar", "Final Hour", "When It Hurts So Bad", "I Used to Love Him", "Forgive Them Father", "Every Ghetto, Every City", "Nothing Even Matters", "Everything Is Everything", "The Miseducation of Lauryn Hill", "Can't Take My Eyes Off of You", "Tell Him"],
    note: "A record that can hold a whole life in it. I wanted the soul, the raps, the hooks, the skits—all of it.",
    reactions: [
      {
        member: "alex",
        track: "Ex-Factor",
        text: "“Ex-Factor” is the heart of the record for me: a song that knows exactly how long to sit in a feeling before it moves. The raps and the singing belong to the same voice, which is what makes the album feel whole. A classic that still has edges."
      },
      {
        member: "maya",
        track: "Everything Is Everything",
        text: "“Doo Wop (That Thing)” is impossible not to move to, but “Everything Is Everything” is the one I keep going back to. The warmth in the production makes the hard lessons easier to hear. I think this record raised everyone’s expectations."
      },
      {
        member: "sam",
        track: "To Zion",
        text: "I expected the hits and got a whole classroom in my headphones. “To Zion” is huge and tender without getting sentimental. I even like the skits—they give the album a real pulse."
      },
      {
        member: "jo",
        track: "Ex-Factor",
        text: "“Ex-Factor” is the one that stayed with me after the last track. If this is education, the best parts are the ones you have to sit with. It made me want to call people I love."
      }
    ]
  },
  {
    week: 11,
    date: "2026-11-16",
    theme: "close",
    selector: "sam",
    title: "Carrie & Lowell",
    artist: "Sufjan Stevens",
    catalog: "AC–011",
    cover: "/wrapped/covers/11-carrie-and-lowell.jpg",
    mood: { electric: 0.26, cinematic: 0.24 },
    tracks: ["Death with Dignity", "Should Have Known Better", "All of Me Wants All of You", "Drawn to the Blood", "Eugene", "Fourth of July", "The Only Thing", "Carrie & Lowell", "John My Beloved", "No Shade in the Shadow of the Cross", "Blue Bucket of Gold"],
    note: "I’m warning everyone now: this one is quiet, and it is not small. I don’t want to say anything else before you hear it.",
    reactions: [
      {
        member: "alex",
        track: "Should Have Known Better",
        text: "“Should Have Known Better” has a melody so gentle that the ache underneath takes a while to arrive. The whole album feels like walking through a house after everyone has left. I had to stop and sit for a minute after it ended."
      },
      {
        member: "maya",
        track: "Fourth of July",
        text: "“Fourth of July” is devastating, and I mean that plainly. I love how the record never tries to tidy up grief. It just stays beside you, with those soft synths and that almost-whispered voice."
      },
      {
        member: "sam",
        track: "John My Beloved",
        text: "“John My Beloved” is the one that got me. I picked this album expecting to be wrecked and I was, but it’s the care in it that surprised me. There’s no clever frame around it—just a person trying to tell the truth."
      },
      {
        member: "jo",
        track: "Death with Dignity",
        text: "“Death with Dignity” opens like a door easing shut. I don’t know how something so quiet can feel this enormous. I listened once with headphones and once just to hear the room around it; both were different."
      }
    ]
  },
  {
    week: 12,
    date: "2026-11-23",
    theme: "close",
    selector: "jo",
    title: "Lateralus",
    artist: "Tool",
    catalog: "AC–012",
    cover: "/wrapped/covers/12-lateralus.jpg",
    mood: { electric: 0.94, cinematic: 0.96 },
    tracks: ["The Grudge", "Eon Blue Apocalypse", "The Patient", "Mantra", "Schism", "Parabol", "Parabola", "Ticks & Leeches", "Lateralus", "Disposition", "Reflection", "Triad", "Faaip de Oiad"],
    note: "Last Monday. I wanted a record that could end the season by opening the ceiling. Let it take its time.",
    reactions: [
      {
        member: "alex",
        track: "Lateralus",
        text: "“Lateralus” builds in spirals and somehow never loses the thread. The album is long, but the quiet sections earn the loud ones. I don’t need every lyrical idea to land; the scale of the thing is the point."
      },
      {
        member: "maya",
        track: "Lateralus",
        text: "“Schism” pulled me in, but “Lateralus” is the one I’ve been humming since. The bass sounds like it’s walking through a tunnel and the guitars keep changing their minds. There’s a hook in there, even if it takes the long way around."
      },
      {
        member: "sam",
        track: "Lateralus",
        text: "I thought I knew what heavy meant until “Ticks & Leeches” showed up. But “Lateralus” is the one I’ll come back to—a huge, patient piece of music that trusts the listener to stay with it. A wild way to finish."
      },
      {
        member: "jo",
        track: "Lateralus",
        text: "“Parabola” feels like the whole room lifting off the ground at once. I picked this album because it makes the world feel bigger than the speakers. I’m glad we ended with something that asks us to look up."
      }
    ]
  }
]

export const wrapped = {
  club: "The Lantern Room",
  title: "Twelve weeks in the listening room",
  year: 2026,
  dateRange: "September 7 — November 23, 2026",
  tagline: "Twelve Mondays. Four listeners. One very full room.",
  members,
  themes,
  weeks
}

const wordCount = text => text.trim().split(/\s+/).filter(Boolean).length

function topEntry(counts) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || ["", 0]
}

export function deriveRecap(data = wrapped) {
  const byMember = new Map(data.members.map(member => [member.id, member]))
  const weekRows = data.weeks.map(album => {
    const reactions = album.reactions.map(reaction => ({...reaction, words: wordCount(reaction.text)}))
    const trackCounts = new Map()
    let words = 0
    for (const reaction of reactions) {
      trackCounts.set(reaction.track, (trackCounts.get(reaction.track) || 0) + 1)
      words += reaction.words
    }
    const [topFavorite, topFavoriteCount] = topEntry(trackCounts)
    const distinctFavorites = trackCounts.size
    const chorus = distinctFavorites === 1 ? "unanimous"
      : distinctFavorites === 3 ? "near"
        : distinctFavorites === 2 ? "pair"
          : "split"
    const groups = [...trackCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([track, count]) => ({track, count}))
    return {...album, reactions, words, trackCounts, topFavorite, topFavoriteCount, distinctFavorites, chorus, groups}
  })
  const favoriteMentions = new Map()
  const allReactions = []
  for (const album of weekRows) {
    for (const reaction of album.reactions) {
      favoriteMentions.set(reaction.track, (favoriteMentions.get(reaction.track) || 0) + 1)
      allReactions.push({
        ...reaction,
        week: album.week,
        albumTitle: album.title,
        artist: album.artist,
        cover: album.cover,
        selector: album.selector,
        theme: album.theme,
        words: reaction.words,
        memberName: byMember.get(reaction.member)?.name || reaction.member,
        memberColor: byMember.get(reaction.member)?.color || "#fff"
      })
    }
  }
  const topTracks = [...favoriteMentions.entries()]
    .map(([track, count]) => {
      const al = weekRows.find(album => album.reactions.some(reaction => reaction.track === track))
      return {track, count, week: al?.week, albumTitle: al?.title, cover: al?.cover}
    })
    .sort((a, b) => b.count - a.count || a.week - b.week)
  const memberRows = data.members.map(member => {
    const reactions = allReactions.filter(reaction => reaction.member === member.id)
    const picks = weekRows.filter(album => album.selector === member.id)
    const named = new Map()
    for (const reaction of reactions) named.set(reaction.track, (named.get(reaction.track) || 0) + 1)
    const [topFavorite, topFavoriteCount] = topEntry(named)
    const words = reactions.reduce((sum, reaction) => sum + reaction.words, 0)
    return {
      ...member,
      picks,
      reactions,
      words,
      averageWords: reactions.length ? Math.round(words / reactions.length) : 0,
      distinctFavorites: named.size,
      topFavorite,
      topFavoriteCount
    }
  })
  const themeRows = data.themes.map(theme => {
    const albums = weekRows.filter(album => album.theme === theme.id)
    return {
      ...theme,
      weeks: albums,
      words: albums.reduce((sum, album) => sum + album.words, 0),
      electric: albums.reduce((sum, album) => sum + album.mood.electric, 0) / albums.length,
      cinematic: albums.reduce((sum, album) => sum + album.mood.cinematic, 0) / albums.length
    }
  })
  const unanimous = weekRows.filter(album => album.chorus === "unanimous")
  const split = weekRows.filter(album => album.chorus === "split")
  const longestReaction = [...allReactions].sort((a, b) => b.words - a.words || a.week - b.week)[0]
  const peakWeek = [...weekRows].sort((a, b) => b.words - a.words || a.week - b.week)[0]
  const quietWeek = [...weekRows].sort((a, b) => a.words - b.words || a.week - b.week)[0]
  return {
    ...data,
    albumCount: weekRows.length,
    reactionCount: allReactions.length,
    memberCount: data.members.length,
    themeCount: data.themes.length,
    weeks: weekRows,
    members: memberRows,
    themes: themeRows,
    allReactions,
    favoriteMentions,
    topTracks,
    unanimous,
    split,
    longestReaction,
    peakWeek,
    quietWeek,
    trackOfTheYear: topTracks[0]
  }
}

export const recap = deriveRecap(wrapped)
