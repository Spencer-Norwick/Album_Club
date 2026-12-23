import {recap} from './wrapped-data.mjs'

const $ = (selector, scope = document) => scope.querySelector(selector)
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)]
const root = document.documentElement
const main = $('#recap-story')
const dialog = $('#album-dialog')
const announcer = $('#wrapped-announcer')

const memberMap = new Map(recap.members.map(member => [member.id, member]))
const themeMap = new Map(recap.themes.map(theme => [theme.id, theme]))
const weekMap = new Map(recap.weeks.map(week => [week.week, week]))
const pad = value => String(value).padStart(2, '0')
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))
const lerp = (from, to, progress) => from + (to - from) * progress
const smooth = value => {
  const t = clamp(value)
  return t * t * t * (t * (t * 6 - 15) + 10)
}
const escapeHtml = value => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
const formatDate = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC'
})
const memberFor = id => memberMap.get(id)
const themeFor = id => themeMap.get(id)
const totalWords = recap.allReactions.reduce((sum, reaction) => sum + reaction.words, 0)
const topTracks = recap.topTracks.slice(0, 6)
const topTrack = recap.trackOfTheYear
const unanimousWeek = recap.unanimous[0]
const mostElectricTheme = [...recap.themes].sort((a, b) => b.electric - a.electric)[0]
const mostCinematicTheme = [...recap.themes].sort((a, b) => b.cinematic - a.cinematic)[0]
const softestTheme = [...recap.themes].sort((a, b) => a.cinematic - b.cinematic)[0]
const defaultMoodWeek = topTrack?.week || 6

function isReduced() {
  return window.prototypeRuntime?.isReduced?.()
    ?? (root.dataset.motion === 'reduced'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function announce(message) {
  if (!announcer) return
  announcer.textContent = ''
  window.setTimeout(() => {
    if (announcer.isConnected) announcer.textContent = message
  }, 20)
}

/* -------------------------------------------------------------------------- */
/* Templates                                                                  */
/* -------------------------------------------------------------------------- */

function heroTemplate() {
  const sheet = recap.weeks.map(week => `
    <figure class="hero-sheet-item">
      <img src="${week.cover}" alt="" decoding="async">
      <figcaption>${pad(week.week)}</figcaption>
    </figure>`).join('')
  return `
    <section class="hero" id="top" data-chapter="hero" aria-labelledby="wrapped-hero-title">
      <div class="hero-shape" aria-hidden="true"></div>
      <div class="hero-grid">
        <div class="hero-copy" data-reveal>
          <p class="chapter-kicker"><span>Issue 01</span> Album Club / 2026</p>
          <h1 class="hero-title" id="wrapped-hero-title">Wrapped</h1>
          <p class="hero-club"><em>The Lantern Room</em> — twelve Mondays in the listening room.</p>
          <p class="hero-lede">Twelve albums, four listeners, forty-eight notes. A fictional club with a very real year of listening.</p>
          <div class="hero-stats" aria-label="Recap totals">
            <div class="hero-stat"><strong data-count="${recap.albumCount}">0</strong><span>albums</span></div>
            <div class="hero-stat"><strong data-count="${recap.reactionCount}">0</strong><span>notes</span></div>
            <div class="hero-stat"><strong data-count="${recap.memberCount}">0</strong><span>listeners</span></div>
            <div class="hero-stat"><strong data-count="${recap.themeCount}">0</strong><span>themes</span></div>
          </div>
          <div class="hero-actions">
            <a class="text-link" href="#groove" data-jump>Start with the shape <span aria-hidden="true">↓</span></a>
            <button class="text-link" type="button" data-open-mood>See all twelve sleeves <span aria-hidden="true">↗</span></button>
          </div>
        </div>
        <div class="hero-sheet" data-reveal style="--delay:.08s" aria-hidden="true">
          <div class="hero-sheet-grid">${sheet}</div>
          <p class="hero-sheet-caption"><span>The year in sleeves</span><span>Weeks 01–12</span></p>
        </div>
      </div>
      <div class="hero-foot">
        <span>Scroll to read</span>
        <span>Fictional albums and listeners / no member data</span>
      </div>
    </section>`
}

function grooveTemplate() {
  const arcs = recap.themes.map((theme, index) => `
    <circle class="groove-arc arc-${index}" cx="300" cy="300" r="264" pathLength="360"
      stroke="${theme.from}" stroke-dasharray="108 252" stroke-dashoffset="108"
      transform="rotate(${-100 + index * 120} 300 300)" style="--arc-delay:${0.3 + index * 0.16}s"></circle>`).join('')
  const nodes = recap.weeks.map((week, index) => {
    const angle = (-90 + index * 30) * Math.PI / 180
    const left = 50 + Math.cos(angle) * 43
    const top = 50 + Math.sin(angle) * 43
    const member = memberFor(week.selector)
    return `
      <button class="groove-node" type="button" data-album="${week.week}"
        style="--left:${left.toFixed(3)}%;--top:${top.toFixed(3)}%;--member:${member.color};--i:${index}"
        aria-label="Week ${week.week}: ${escapeHtml(week.title)} by ${escapeHtml(week.artist)}. Picked by ${escapeHtml(member.name)}. Open all reactions.">
        <span class="groove-cover"><img src="${week.cover}" alt="" loading="lazy" decoding="async"></span>
        <span class="groove-week" aria-hidden="true">${pad(week.week)}</span>
      </button>`
  }).join('')
  const dots = recap.weeks.flatMap((week, weekIndex) => recap.members.map((member, memberIndex) => {
    const radius = 26.5 + memberIndex * 3.25
    const angle = (-90 + weekIndex * 30 + (memberIndex - 1.5) * 3.6) * Math.PI / 180
    const left = 50 + Math.cos(angle) * radius
    const top = 50 + Math.sin(angle) * radius
    return `<i class="groove-dot" aria-hidden="true" style="--left:${left.toFixed(3)}%;--top:${top.toFixed(3)}%;--member:${member.color};--i:${weekIndex};--j:${memberIndex}"></i>`
  })).join('')
  const themeStack = recap.themes.map(theme => `
    <div class="theme-row" style="--from:${theme.from};--to:${theme.to}">
      <span class="theme-swatch" aria-hidden="true"></span>
      <div>
        <p><strong>${escapeHtml(theme.name)}</strong><small>${escapeHtml(theme.month)} · ${escapeHtml(theme.range)}</small></p>
        <span>${escapeHtml(theme.blurb)}</span>
      </div>
      <em>${theme.words} words</em>
    </div>`).join('')
  return `
    <section class="chapter groove-chapter" id="groove" data-chapter="groove">
      <div class="chapter-layout">
        <div class="chapter-copy copy-sticky" data-reveal>
          <p class="chapter-kicker"><span>01</span> The shape</p>
          <h2>Twelve Mondays,<br><em>one shape.</em></h2>
          <p class="chapter-lede">Each Monday added one record to the room. Some weeks converged around a single song; others split four ways. Here is the whole season at a glance.</p>
          <div class="theme-stack">${themeStack}</div>
          <p class="chapter-aside">Four listeners. Three picks each. Forty-eight notes around the edge.</p>
        </div>
        <figure class="viz-card groove-card" data-reveal style="--delay:.12s">
          <figcaption class="viz-head"><span>Season wheel</span><span>12 weeks / 48 notes</span></figcaption>
          <div class="groove-stage" id="groove-stage">
            <svg class="groove-svg" viewBox="0 0 600 600" aria-hidden="true">
              <circle cx="300" cy="300" r="290" class="groove-hairline"/>
              <circle cx="300" cy="300" r="242" class="groove-hairline"/>
              <circle cx="300" cy="300" r="206" class="groove-hairline"/>
              <circle cx="300" cy="300" r="164" class="groove-hairline groove-hairline-soft"/>
              <circle cx="300" cy="300" r="124" class="groove-hairline groove-hairline-soft"/>
              ${arcs}
            </svg>
            <div class="groove-core" aria-hidden="true">
              <span>the room</span>
              <strong>12</strong>
              <small>weeks</small>
              <em>48 notes</em>
            </div>
            ${dots}
            ${nodes}
          </div>
          <div class="groove-legend" aria-label="Selector legend">
            ${recap.members.map(member => `<span><i style="--member:${member.color}"></i>${escapeHtml(member.name)}</span>`).join('')}
            <small>Each dot is one reaction.</small>
          </div>
        </figure>
      </div>
    </section>`
}

function mapTemplate() {
  const points = recap.weeks.map((week, index) => {
    const member = memberFor(week.selector)
    return `
      <button class="mood-point" type="button" data-album="${week.week}" data-mood="${week.week}"
        style="--left:${(8 + week.mood.electric * 84).toFixed(2)}%;--top:${(92 - week.mood.cinematic * 84).toFixed(2)}%;--member:${member.color};--i:${index}"
        aria-label="Week ${week.week}: ${escapeHtml(week.title)} by ${escapeHtml(week.artist)}. Open all reactions.">
        <span class="mood-cover"><img src="${week.cover}" alt="" loading="lazy" decoding="async"></span>
        <span class="mood-week" aria-hidden="true">${pad(week.week)}</span>
      </button>`
  }).join('')
  return `
    <section class="chapter map-chapter" id="map" data-chapter="map">
      <div class="chapter-layout">
        <div class="chapter-copy copy-sticky" data-reveal>
          <p class="chapter-kicker"><span>02</span> Mood map</p>
          <h2>Where the records<br><em>landed.</em></h2>
          <p class="chapter-lede">Not a score—a weather map. Quiet to electric on one axis, intimate to cinematic on the other. October pushed the room toward the big screen; November brought it back to the table.</p>
          <div class="mood-insights">
            <div><span style="--dot:${mostElectricTheme.from}"></span><strong>Most electric</strong><small>${escapeHtml(mostElectricTheme.name)} · ${Math.round(mostElectricTheme.electric * 100)}/100</small></div>
            <div><span style="--dot:${mostCinematicTheme.from}"></span><strong>Most cinematic</strong><small>${escapeHtml(mostCinematicTheme.name)} · ${Math.round(mostCinematicTheme.cinematic * 100)}/100</small></div>
            <div><span style="--dot:${softestTheme.from}"></span><strong>Closest to the table</strong><small>${escapeHtml(softestTheme.name)} · ${Math.round(softestTheme.cinematic * 100)}/100 cinematic</small></div>
          </div>
          <p class="chapter-aside">Hover or focus a sleeve to place it. Open it to read the week.</p>
        </div>
        <figure class="viz-card mood-card" data-reveal style="--delay:.12s">
          <figcaption class="viz-head"><span>Season mood map</span><span>Subjective placement / 12 albums</span></figcaption>
          <div class="mood-plot" id="mood-plot">
            <span class="mood-quadrant q1">Wide screen</span>
            <span class="mood-quadrant q2">Neon city</span>
            <span class="mood-quadrant q3">Window seat</span>
            <span class="mood-quadrant q4">Loud room</span>
            <span class="mood-axis-y">Cinematic ↑</span>
            <span class="mood-axis-x">Electric →</span>
            <span class="mood-axis-origin">Quiet</span>
            ${points}
          </div>
          <div class="mood-spotlight" id="mood-spotlight" aria-live="polite"></div>
        </figure>
      </div>
    </section>`
}

function flipbookTemplate() {
  const cards = recap.weeks.map((week, index) => {
    const member = memberFor(week.selector)
    return `
      <button class="flip-card" type="button" data-album="${week.week}" data-index="${index}"
        style="--member:${member.color};--i:${index}"
        aria-label="Week ${week.week}: ${escapeHtml(week.title)} by ${escapeHtml(week.artist)}. Picked by ${escapeHtml(member.name)}. Open all reactions.">
        <span class="flip-card-inner">
          <img src="${week.cover}" alt="" loading="lazy" decoding="async">
          <span class="flip-badge" aria-hidden="true">${pad(week.week)}</span>
          <span class="flip-selector-dot" aria-hidden="true"></span>
        </span>
      </button>`
  }).join('')
  return `
    <section class="flipbook-section" id="sleeves" data-chapter="sleeves" aria-labelledby="sleeves-title">
      <div class="flip-stage" id="flip-stage" data-phase="stream">
        <div class="flip-heading">
          <p class="chapter-kicker"><span>03</span> The sleeves</p>
          <h2 class="flip-title-stream" id="sleeves-title">One record<br> <em>at a time.</em></h2>
          <h2 class="flip-title-settled">All twelve,<br> <em>laid flat.</em></h2>
        </div>
        <div class="flip-deck" id="flip-deck">${cards}</div>
        <div class="flip-caption" id="flip-caption" aria-live="polite"></div>
        <div class="flip-settled-info">
          <p>Select a sleeve to read its week.</p>
          <div class="flip-legend">
            ${recap.members.map(member => `<span><i style="--member:${member.color}"></i>${escapeHtml(member.name)}</span>`).join('')}
          </div>
        </div>
      </div>
    </section>`
}

function smoothPath(points) {
  if (!points.length) return ''
  if (points.length === 1) return `M${points[0][0]} ${points[0][1]}`
  let path = `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`
  for (let index = 0; index < points.length - 1; index++) {
    const p0 = points[index - 1] || points[index]
    const p1 = points[index]
    const p2 = points[index + 1]
    const p3 = points[index + 2] || p2
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    path += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`
  }
  return path
}

function volumeChart() {
  const compact = innerWidth < 680
  const width = compact ? 380 : 720
  const height = compact ? 236 : 342
  const left = compact ? 28 : 44
  const right = compact ? 8 : 18
  const top = compact ? 14 : 24
  const bottom = compact ? 28 : 42
  const innerW = width - left - right
  const innerH = height - top - bottom
  const series = recap.members.map(member => ({
    ...member,
    points: recap.weeks.map((week, index) => {
      const reaction = week.reactions.find(entry => entry.member === member.id)
      return {week: week.week, words: reaction.words, x: left + index * innerW / (recap.weeks.length - 1)}
    })
  }))
  const maxValue = Math.ceil(Math.max(...series.flatMap(member => member.points.map(point => point.words))) / 10) * 10
  const y = value => top + innerH - (value / maxValue) * innerH
  const grid = Array.from({length: 5}, (_, index) => {
    const value = maxValue * index / 4
    const py = y(value)
    return `<line x1="${left}" y1="${py}" x2="${width - right}" y2="${py}" class="volume-grid"/>
      <text x="${left - 10}" y="${py + 4}" class="volume-axis-label" text-anchor="end">${Math.round(value)}</text>`
  }).join('')
  const weekLabels = recap.weeks.map((week, index) => {
    const px = left + index * innerW / (recap.weeks.length - 1)
    return `<text x="${px}" y="${height - 14}" class="volume-axis-label" text-anchor="middle">W${week.week}</text>`
  }).join('')
  const peakX = left + (recap.peakWeek.week - 1) * innerW / (recap.weeks.length - 1)
  const peakBand = `<rect class="volume-peak-band" x="${peakX - 17}" y="${top}" width="34" height="${innerH}" rx="10"/>`
  const lines = series.map((member, memberIndex) => {
    const points = member.points.map(point => [point.x, y(point.words)])
    return `<path class="volume-line" d="${smoothPath(points)}" pathLength="100" stroke="${member.color}"
        style="--member:${member.color};--line-delay:${0.1 + memberIndex * 0.11}s"/>`
  }).join('')
  const dots = series.map((member, memberIndex) => member.points.map((point, index) =>
    `<circle class="volume-dot" cx="${point.x}" cy="${y(point.words)}" r="5" fill="${member.color}"
      style="--member:${member.color};--dot-delay:${0.45 + memberIndex * 0.1 + index * 0.035}s"><title>${escapeHtml(member.name)}, Week ${point.week}: ${point.words} words</title></circle>`
  ).join('')).join('')
  const table = recap.weeks.map(week =>
    `<tr><th scope="row">W${pad(week.week)} · ${escapeHtml(week.title)}</th>${recap.members.map(member =>
      `<td>${week.reactions.find(reaction => reaction.member === member.id).words}</td>`).join('')}<td>${week.words}</td></tr>`
  ).join('')
  return `
    <svg class="volume-svg" viewBox="0 0 ${width} ${height}" role="img"
      aria-label="Line chart of words written per reaction by Alex, Maya, Sam and Jo across twelve weeks. Peak volume is week ${recap.peakWeek.week}; quietest is week ${recap.quietWeek.week}.">
      ${grid}${peakBand}${weekLabels}${lines}${dots}
    </svg>
    <details class="viz-table">
      <summary>View chart data</summary>
      <div class="table-scroll">
        <table>
          <thead><tr><th>Week</th>${recap.members.map(member => `<th scope="col">${escapeHtml(member.name)}</th>`).join('')}<th>Total</th></tr></thead>
          <tbody>${table}</tbody>
        </table>
      </div>
    </details>`
}

function chorusMarkup() {
  const memberOrder = new Map(recap.members.map((member, index) => [member.id, index]))
  return recap.weeks.map((week, weekIndex) => {
    const groups = new Map()
    for (const reaction of week.reactions) {
      if (!groups.has(reaction.track)) groups.set(reaction.track, [])
      groups.get(reaction.track).push(reaction)
    }
    const ordered = [...groups.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    const count = ordered.length
    const dots = ordered.flatMap(([track, reactions], groupIndex) => {
      const lefts = count === 1 ? [50]
        : count === 2 ? [33, 67]
          : count === 3 ? [20, 50, 80]
            : [13, 38, 62, 87]
      const sorted = [...reactions].sort((a, b) => memberOrder.get(a.member) - memberOrder.get(b.member))
      return sorted.map((reaction, stackIndex) => {
        const member = memberFor(reaction.member)
        const bottom = 8 + stackIndex * 13
        return `<i class="chorus-dot" aria-hidden="true"
          title="${escapeHtml(member.name)} · ${escapeHtml(track)}"
          style="--left:${lefts[groupIndex]}%;--bottom:${bottom}px;--member:${member.color};--dot-delay:${weekIndex * 0.035 + groupIndex * 0.02 + stackIndex * 0.02}s"></i>`
      }).join('')
    }).join('')
    const description = week.chorus === 'unanimous'
      ? `All four listeners chose ${week.topFavorite}`
      : week.chorus === 'split'
        ? 'Four different favorite tracks'
        : `${week.topFavorite} was named by ${week.topFavoriteCount} listeners`
    return `
      <div class="chorus-week ${week.chorus === 'unanimous' ? 'is-unanimous' : ''} ${week.chorus === 'split' ? 'is-split' : ''}"
        role="img" aria-label="Week ${week.week}: ${escapeHtml(description)}">
        <div class="chorus-stack">${dots}</div>
        <span class="chorus-week-label" aria-hidden="true">${pad(week.week)}</span>
      </div>`
  }).join('')
}

function roomTemplate() {
  const legend = recap.members.map(member => `
    <span><i style="--member:${member.color}"></i><strong>${escapeHtml(member.name)}</strong><small>${member.words} words · avg ${member.averageWords}</small></span>`).join('')
  const trackRows = topTracks.map((track, index) => `
    <li class="track-row" style="--pct:${track.count / topTracks[0].count * 100}%;--member:${memberFor(weekMap.get(track.week).selector).color};--i:${index}">
      <span class="track-rank">${pad(index + 1)}</span>
      <span class="track-main"><strong>${escapeHtml(track.track)}</strong><small>${escapeHtml(track.albumTitle)} · Week ${pad(track.week)}</small></span>
      <span class="track-count">${track.count}×</span>
      <span class="track-bar" aria-hidden="true"><i></i></span>
    </li>`).join('')
  return `
    <section class="chapter room-chapter" id="room" data-chapter="room">
      <div class="chapter-head" data-reveal>
        <p class="chapter-kicker"><span>04</span> The numbers</p>
        <h2>What the room<br><em>wrote down.</em></h2>
        <p class="chapter-lede">Forty-eight reactions and ${totalWords.toLocaleString('en-US')} words. Some weeks got a sentence; some got a paragraph. A few found everyone naming the same favorite track.</p>
      </div>
      <div class="room-grid">
        <figure class="viz-card volume-card" data-reveal>
          <figcaption class="viz-head"><span>Words per album, by listener</span><span>${totalWords} words / 48 reactions</span></figcaption>
          <div class="volume-chart">${volumeChart()}</div>
          <div class="chart-legend">${legend}</div>
          <p class="chart-note">Most words: Week ${pad(recap.peakWeek.week)} with ${recap.peakWeek.words} on <em>${escapeHtml(recap.peakWeek.title)}</em>. Fewest: Week ${pad(recap.quietWeek.week)} with ${recap.quietWeek.words}. Longest single reaction: ${escapeHtml(recap.longestReaction.memberName)}, ${recap.longestReaction.words} words.</p>
        </figure>
        <div class="room-subgrid">
          <figure class="viz-card chorus-card" data-reveal style="--delay:.1s">
            <figcaption class="viz-head"><span>Favorite-track consensus</span><span>One dot per listener</span></figcaption>
            <div class="chorus-grid">${chorusMarkup()}</div>
            <div class="chorus-key">
              <span><i class="stack-icon"></i>Stacked dots = same song</span>
              <span><i class="spread-icon"></i>Spread dots = different songs</span>
            </div>
            <p class="chart-note">${recap.unanimous.length} unanimous week: Week ${pad(unanimousWeek.week)}, <em>${escapeHtml(unanimousWeek.title)}</em>. ${recap.split.length} weeks scattered four ways. Stacked dots mean the same favorite track.</p>
          </figure>
          <figure class="viz-card tracks-card" data-reveal style="--delay:.18s">
            <figcaption class="viz-head"><span>Most-named favorite tracks</span><span>Across 48 notes</span></figcaption>
            <ol class="tracks-list">${trackRows}</ol>
            <p class="chart-note"><em>The Last Good Taxi</em> took all four listeners in Week 06—the season's only clean sweep.</p>
          </figure>
        </div>
      </div>
    </section>`
}

function voicesTemplate() {
  const cards = recap.members.map((member, index) => `
    <article class="profile-card" data-reveal style="--member:${member.color};--deep:${member.deep};--delay:${index * 0.08}s">
      <span class="profile-sigil" aria-hidden="true">${escapeHtml(member.sigil)}</span>
      <div class="profile-top"><span>Member ${pad(index + 1)} / 04</span><span>${escapeHtml(member.role)}</span></div>
      <h3>${escapeHtml(member.name)}</h3>
      <p class="profile-persona">${escapeHtml(member.persona)}</p>
      <p class="profile-tagline">${escapeHtml(member.tagline)}</p>
      <blockquote>“${escapeHtml(member.quote)}”</blockquote>
      <div class="profile-picks" aria-label="${escapeHtml(member.name)}'s album picks">
        ${member.picks.map(pick => `
          <button type="button" class="profile-pick" data-album="${pick.week}" aria-label="Week ${pick.week}: ${escapeHtml(pick.title)} by ${escapeHtml(pick.artist)}. Open reactions.">
            <img src="${pick.cover}" alt="" loading="lazy" decoding="async">
            <span>W${pad(pick.week)}</span>
          </button>`).join('')}
      </div>
      <dl class="profile-stats">
        <div><dt>Picks</dt><dd>${member.picks.length}</dd></div>
        <div><dt>Notes</dt><dd>${member.reactions.length}</dd></div>
        <div><dt>Words</dt><dd>${member.words}</dd></div>
        <div><dt>Avg / note</dt><dd>${member.averageWords}</dd></div>
      </dl>
    </article>`).join('')
  return `
    <section class="chapter voices-chapter" id="voices" data-chapter="voices">
      <div class="chapter-head" data-reveal>
        <p class="chapter-kicker"><span>05</span> Four listeners</p>
        <h2>Four ways to<br><em>hear it.</em></h2>
        <p class="chapter-lede">Alex followed the long view. Maya followed the hook. Sam brought the sharp edges. Jo found the window seat. Same records, four different rooms.</p>
      </div>
      <div class="profile-grid">${cards}</div>
    </section>`
}

function fieldNotesTemplate() {
  const splitWeeks = recap.split.map(week => `W${pad(week.week)}`).join(' / ')
  const runnerUp = recap.topTracks[1]
  const notes = [
    {
      tag: 'Unanimous',
      title: `Week ${pad(unanimousWeek.week)}`,
      meta: `${unanimousWeek.title} / picked by ${memberFor(unanimousWeek.selector).name}`,
      body: `All four listeners named “${unanimousWeek.topFavorite}” as their favorite track. The only clean sweep of the season.`,
      album: unanimousWeek.week
    },
    {
      tag: 'Four-way splits',
      title: `${recap.split.length} weeks`,
      meta: splitWeeks,
      body: `${recap.split.map(week => week.title).join(', ')} each produced four different favorite tracks.`,
      album: recap.split[1]?.week || recap.split[0].week
    },
    {
      tag: 'Most-named track',
      title: topTrack.track,
      meta: `${topTrack.albumTitle} / Week ${pad(topTrack.week)}`,
      body: `Named by ${topTrack.count} of ${recap.memberCount} listeners.${runnerUp ? ` ${runnerUp.track} was next with ${runnerUp.count}.` : ''}`,
      album: topTrack.week
    },
    {
      tag: 'Longest reaction',
      title: `${recap.longestReaction.memberName}, ${recap.longestReaction.words} words`,
      meta: `Week ${pad(recap.longestReaction.week)} / ${recap.longestReaction.albumTitle}`,
      body: `On ${recap.longestReaction.track}; the longest single response of the season.`,
      album: recap.longestReaction.week
    },
    {
      tag: 'Busiest week',
      title: `Week ${pad(recap.peakWeek.week)} / ${recap.peakWeek.words} words`,
      meta: recap.peakWeek.title,
      body: 'Four reactions added up to the largest word count of the season.',
      album: recap.peakWeek.week
    },
    {
      tag: 'Quietest theme',
      title: softestTheme.name,
      meta: `${softestTheme.month} / ${softestTheme.words} words`,
      body: `Lowest cinematic average at ${Math.round(softestTheme.cinematic * 100)}/100. The season ended close to the table.`,
      album: recap.weeks.find(week => week.theme === softestTheme.id)?.week || 9
    }
  ]
  return `
    <section class="chapter notes-chapter" id="notes" data-chapter="notes">
      <div class="chapter-head" data-reveal>
        <p class="chapter-kicker"><span>06</span> Field notes</p>
        <h2>What the season<br><em>left behind.</em></h2>
        <p class="chapter-lede">Six facts from the data, in no particular order.</p>
      </div>
      <div class="notes-grid">
        ${notes.map((note, index) => `
          <article class="note-card" data-reveal style="--delay:${(index % 3) * 0.06}s">
            <div class="note-top"><span>${pad(index + 1)}</span><span>${escapeHtml(note.tag)}</span></div>
            <h3>${escapeHtml(note.title)}</h3>
            <p class="note-meta">${escapeHtml(note.meta)}</p>
            <p class="note-body">${escapeHtml(note.body)}</p>
            ${note.album ? `<button class="note-link" type="button" data-album="${note.album}">Open week <span aria-hidden="true">↗</span></button>` : ''}
          </article>`).join('')}
      </div>
    </section>`
}

function ledgerTemplate() {
  return recap.weeks.map(week => {
    const selector = memberFor(week.selector)
    const theme = themeFor(week.theme)
    return `
      <article class="ledger-week" id="ledger-week-${week.week}">
        <div class="ledger-head">
          <img src="${week.cover}" alt="" loading="lazy" decoding="async">
          <div>
            <p class="ledger-kicker">Week ${pad(week.week)} · ${formatDate(week.date)}, 2026 · ${escapeHtml(theme.name)}</p>
            <h3>${escapeHtml(week.title)}</h3>
            <p class="ledger-byline">${escapeHtml(week.artist)} · picked by ${escapeHtml(selector.name)}</p>
          </div>
        </div>
        <p class="ledger-note"><strong>Selector’s note:</strong> ${escapeHtml(week.note)}</p>
        <ul class="ledger-reactions">
          ${week.reactions.map(reaction => {
            const member = memberFor(reaction.member)
            return `
              <li class="ledger-reaction" style="--member:${member.color}">
                <div class="ledger-who"><i aria-hidden="true"></i><strong>${escapeHtml(member.name)}</strong><span>Favorite: ${escapeHtml(reaction.track)}</span></div>
                <p>${escapeHtml(reaction.text)}</p>
              </li>`
          }).join('')}
        </ul>
      </article>`
  }).join('')
}

function finaleTemplate() {
  const mosaic = recap.weeks.map(week => `<img src="${week.cover}" alt="" loading="lazy" decoding="async">`).join('')
  return `
    <section class="finale" id="finale" data-chapter="finale" aria-labelledby="finale-title">
      <div class="finale-shell">
        <div class="finale-card" data-reveal>
          <div class="finale-card-head">
            <p>${escapeHtml(recap.club)} / ${recap.year}</p>
            <span>Fictional wrapped showcase</span>
          </div>
          <h2 id="finale-title">Same time<br> <em>next Monday.</em></h2>
          <p class="finale-copy">Twelve albums, forty-eight reactions, one track the whole room named. The year is already worth keeping.</p>
          <div class="finale-top-track">
            <img src="${topTrack.cover}" alt="" loading="lazy" decoding="async">
            <div><span>Track of the season</span><strong>${escapeHtml(topTrack.track)}</strong><small>${escapeHtml(topTrack.albumTitle)} / named by ${topTrack.count} listeners</small></div>
          </div>
          <div class="finale-mosaic" aria-hidden="true">${mosaic}</div>
          <div class="finale-stats">
            <span><strong>${recap.albumCount}</strong> albums</span>
            <span><strong>${recap.reactionCount}</strong> reactions</span>
            <span><strong>${recap.memberCount}</strong> listeners</span>
            <span><strong>${totalWords.toLocaleString('en-US')}</strong> words</span>
          </div>
          <div class="finale-actions">
            <button type="button" class="btn-ink" data-replay>Replay the year <span aria-hidden="true">↑</span></button>
            <a class="btn-ink ghost" href="/">Open Album Club <span aria-hidden="true">↗</span></a>
            <a class="btn-ink ghost" href="/?view=simple">Simple controls <span aria-hidden="true">↗</span></a>
          </div>
        </div>
        <details class="full-ledger" id="full-ledger">
          <summary><span>Read every reaction</span><small>All 12 weeks / 48 notes / selector notes included</small></summary>
          <div class="ledger-grid">${ledgerTemplate()}</div>
        </details>
        <footer class="wrapped-footer">
          <p><strong>Fictional demo.</strong> The Lantern Room, its members, albums, artists and reactions are invented for this Album Club showcase. No production club data or photographs are used.</p>
          <p><a href="#top">Back to the top ↑</a> · <a href="/?view=simple">Simple controls</a></p>
        </footer>
      </div>
    </section>`
}

function buildPage() {
  main.innerHTML = [
    heroTemplate(),
    grooveTemplate(),
    mapTemplate(),
    flipbookTemplate(),
    roomTemplate(),
    voicesTemplate(),
    fieldNotesTemplate(),
    finaleTemplate()
  ].join('')
}

/* -------------------------------------------------------------------------- */
/* Album dialog                                                               */
/* -------------------------------------------------------------------------- */

let dialogTrigger = null

function albumDialogMarkup(week) {
  const selector = memberFor(week.selector)
  const theme = themeFor(week.theme)
  return `
    <div class="album-dialog-shell">
      <div class="album-dialog-head">
        <p class="chapter-kicker"><span>Week ${pad(week.week)}</span> ${formatDate(week.date)}, 2026 · ${escapeHtml(theme.name)}</p>
        <button type="button" class="dialog-close" id="album-dialog-close" aria-label="Close album details">Close ×</button>
      </div>
      <div class="album-dialog-main">
        <img class="dialog-cover" src="${week.cover}" alt="Cover for ${escapeHtml(week.title)} by ${escapeHtml(week.artist)}">
        <div class="dialog-title-block">
          <p class="dialog-label">${escapeHtml(selector.name)}’s pick · ${escapeHtml(theme.month)}</p>
          <h2 id="album-dialog-title">${escapeHtml(week.title)}</h2>
          <p class="dialog-artist">${escapeHtml(week.artist)}</p>
          <p class="dialog-mood">Mood map: ${Math.round(week.mood.electric * 100)} electric / ${Math.round(week.mood.cinematic * 100)} cinematic</p>
          <p class="dialog-note">“${escapeHtml(week.note)}”</p>
        </div>
      </div>
      <div class="dialog-notes-head"><h3>The room reacts</h3><span>${week.reactions.length} notes · ${week.words} words</span></div>
      <ul class="dialog-reactions">
        ${week.reactions.map(reaction => {
          const member = memberFor(reaction.member)
          return `
            <li class="dialog-reaction" style="--member:${member.color}">
              <div class="dialog-reaction-head"><i aria-hidden="true"></i><strong>${escapeHtml(member.name)}</strong><span>Favorite: ${escapeHtml(reaction.track)}</span></div>
              <p>${escapeHtml(reaction.text)}</p>
            </li>`
        }).join('')}
      </ul>
      <div class="dialog-nav">
        <button type="button" data-dialog-step="-1" ${week.week === 1 ? 'disabled' : ''}>← Week ${pad(Math.max(1, week.week - 1))}</button>
        <span>${pad(week.week)} / 12</span>
        <button type="button" data-dialog-step="1" ${week.week === 12 ? 'disabled' : ''}>Week ${pad(Math.min(12, week.week + 1))} →</button>
      </div>
    </div>`
}

let dialogWeek = 1

function renderDialogWeek(weekNumber) {
  const week = weekMap.get(weekNumber)
  if (!week) return
  dialogWeek = weekNumber
  const hadFocus = dialog.contains(document.activeElement)
  const focusedControl = hadFocus ? document.activeElement?.getAttribute('data-dialog-step') : null
  dialog.innerHTML = albumDialogMarkup(week)
  $('#album-dialog-close', dialog).addEventListener('click', () => dialog.close())
  for (const button of $$('[data-dialog-step]', dialog)) {
    button.addEventListener('click', () => {
      const next = dialogWeek + Number(button.dataset.dialogStep)
      if (next >= 1 && next <= recap.weeks.length) renderDialogWeek(next)
    })
  }
  const focusTarget = focusedControl
    ? $(`[data-dialog-step="${focusedControl}"]:not([disabled])`, dialog) || $('#album-dialog-close', dialog)
    : $('#album-dialog-close', dialog)
  focusTarget?.focus({preventScroll: true})
}

function openAlbumDialog(weekNumber, trigger = document.activeElement) {
  const week = weekMap.get(Number(weekNumber))
  if (!week) return
  dialogTrigger = trigger instanceof HTMLElement ? trigger : null
  renderDialogWeek(week.week)
  if (!dialog.open) dialog.showModal()
  announce(`Week ${week.week}, ${week.title} by ${week.artist}.`)
}

dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close()
})
dialog.addEventListener('close', () => {
  if (dialogTrigger?.isConnected) dialogTrigger.focus({preventScroll: true})
  dialogTrigger = null
})

/* -------------------------------------------------------------------------- */
/* Page behavior                                                              */
/* -------------------------------------------------------------------------- */

function setMoodSpotlight(weekNumber) {
  const spotlight = $('#mood-spotlight')
  if (!spotlight) return
  const week = weekMap.get(Number(weekNumber))
  if (!week) return
  const member = memberFor(week.selector)
  const theme = themeFor(week.theme)
  spotlight.innerHTML = `
    <img src="${week.cover}" alt="" loading="lazy" decoding="async">
    <div>
      <p>Week ${pad(week.week)} · ${escapeHtml(theme.name)}</p>
      <strong>${escapeHtml(week.title)}</strong>
      <span>${escapeHtml(week.artist)} · picked by ${escapeHtml(member.name)}</span>
      <small>${Math.round(week.mood.electric * 100)} electric · ${Math.round(week.mood.cinematic * 100)} cinematic</small>
    </div>`
  for (const point of $$('.mood-point')) {
    point.classList.toggle('is-active', Number(point.dataset.mood) === Number(weekNumber))
  }
}

function bindAlbumTriggers() {
  for (const button of $$('[data-album]', main)) {
    button.addEventListener('click', () => openAlbumDialog(button.dataset.album, button))
  }
  for (const point of $$('.mood-point', main)) {
    const update = () => setMoodSpotlight(point.dataset.mood)
    point.addEventListener('pointerenter', update)
    point.addEventListener('focus', update)
  }
  const plot = $('#mood-plot')
  plot?.addEventListener('pointerleave', () => {
    if (!document.activeElement?.matches?.('.mood-point')) setMoodSpotlight(defaultMoodWeek)
  })
  setMoodSpotlight(defaultMoodWeek)
}

function bindInternalLinks() {
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href^="#"]')
    if (!link) return
    const hash = link.getAttribute('href')
    const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null
    if (!target) return
    event.preventDefault()
    target.scrollIntoView({behavior: isReduced() ? 'auto' : 'smooth', block: 'start'})
    history.replaceState(null, '', hash)
  })
  $('[data-open-mood]')?.addEventListener('click', () => {
    $('#sleeves')?.scrollIntoView({behavior: isReduced() ? 'auto' : 'smooth', block: 'start'})
  })
  $('[data-replay]')?.addEventListener('click', () => {
    window.scrollTo({top: 0, behavior: isReduced() ? 'auto' : 'smooth'})
    announce('Back to the top of the recap.')
  })
}

function animateCounters() {
  const counters = $$('[data-count]')
  for (const counter of counters) {
    const target = Number(counter.dataset.count)
    if (!Number.isFinite(target)) continue
    if (isReduced()) {
      counter.textContent = target.toLocaleString('en-US')
      continue
    }
    const start = performance.now()
    const duration = 1100
    const tick = now => {
      const progress = clamp((now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      counter.textContent = Math.round(target * eased).toLocaleString('en-US')
      if (progress < 1 && isReduced() === false) requestAnimationFrame(tick)
      else counter.textContent = target.toLocaleString('en-US')
    }
    requestAnimationFrame(tick)
  }
}

let revealObserver = null
let revealTimer = null

function setupReveals() {
  const items = $$('[data-reveal]')
  if (isReduced()) {
    for (const item of items) item.classList.add('is-visible')
    animateCounters()
    return
  }
  revealObserver?.disconnect()
  revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('is-visible')
      revealObserver.unobserve(entry.target)
    }
  }, {threshold: 0.16, rootMargin: '0px 0px -7% 0px'})
  for (const item of items) revealObserver.observe(item)
  if (revealTimer) window.clearTimeout(revealTimer)
  revealTimer = window.setTimeout(() => {
    $('.hero-copy')?.classList.add('is-visible')
    animateCounters()
  }, 80)
}

function refreshReducedState() {
  const reduced = isReduced()
  root.dataset.wrappedMotion = reduced ? 'reduced' : 'full'
  if (reduced) {
    revealObserver?.disconnect()
    for (const item of $$('[data-reveal]')) item.classList.add('is-visible')
    for (const counter of $$('[data-count]')) counter.textContent = Number(counter.dataset.count).toLocaleString('en-US')
  } else {
    for (const item of $$('[data-reveal]:not(.is-visible)')) {
      const rect = item.getBoundingClientRect()
      if (rect.top < innerHeight * 0.94) item.classList.add('is-visible')
    }
  }
  measureFlipbook()
  layoutFlipbook()
}

/* -------------------------------------------------------------------------- */
/* Scroll-linked sleeve flipbook                                              */
/* -------------------------------------------------------------------------- */

let flipSection = null
let flipStage = null
let flipDeck = null
let flipCards = []
let flipCaption = null
let flipMetrics = null
let lastCaption = null
let lastPhase = null

function measureFlipbook() {
  if (!flipSection) return
  const compact = innerWidth < 680
  const cols = compact ? 3 : 4
  const rows = compact ? 4 : 3
  const gap = compact ? 10 : 16
  const maxCell = compact ? 102 : 178
  const availW = innerWidth - (compact ? 32 : 64)
  const topMargin = compact ? 190 : 246
  const bottomMargin = compact ? 64 : 68
  const availH = innerHeight - topMargin - bottomMargin
  const cell = Math.max(54, Math.floor(Math.min(
    (availW - gap * (cols - 1)) / cols,
    (availH - gap * (rows - 1)) / rows,
    maxCell
  )))
  const gridW = cols * cell + gap * (cols - 1)
  const gridH = rows * cell + gap * (rows - 1)
  const top = topMargin + Math.max(0, (innerHeight - topMargin - bottomMargin - gridH) / 2)
  const startX = (innerWidth - gridW) / 2
  const grid = flipCards.map((_, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    return {
      x: startX + col * (cell + gap) + cell / 2 - innerWidth / 2,
      y: top + row * (cell + gap) + cell / 2 - innerHeight / 2,
      size: cell
    }
  })
  flipMetrics = {compact, cols, rows, gap, cell, grid}
  if (isReduced()) {
    flipSection.style.height = ''
  } else {
    flipSection.style.height = `${Math.round(innerHeight * 5.15)}px`
  }
}

function setFlipCaption(week) {
  if (!flipCaption || !week) return
  if (lastCaption === week.week) return
  lastCaption = week.week
  const member = memberFor(week.selector)
  const theme = themeFor(week.theme)
  flipCaption.innerHTML = `
    <span>Week ${pad(week.week)} · ${escapeHtml(theme.name)}</span>
    <strong>${escapeHtml(week.title)}</strong>
    <span>${escapeHtml(week.artist)} · picked by ${escapeHtml(member.name)}</span>`
}

function setFlipPhase(phase) {
  if (!flipStage || lastPhase === phase) return
  lastPhase = phase
  flipStage.dataset.phase = phase
}

function layoutFlipbook() {
  if (!flipSection || !flipStage || !flipDeck || !flipCards.length) return
  const reduced = isReduced()
  if (reduced) {
    flipSection.style.height = ''
    setFlipPhase('static')
    for (const card of flipCards) {
      card.style.width = ''
      card.style.height = ''
      card.style.transform = ''
      card.style.opacity = ''
      card.style.zIndex = ''
      card.style.pointerEvents = ''
      card.tabIndex = 0
    }
    return
  }
  if (!flipMetrics) measureFlipbook()
  const travel = Math.max(1, flipSection.offsetHeight - innerHeight)
  const progress = clamp(-flipSection.getBoundingClientRect().top / travel)
  flipStage.dataset.progress = progress.toFixed(3)
  const count = flipCards.length
  const streamProgress = clamp((progress - 0.035) / 0.595)
  const rawCenter = streamProgress * (count - 1)
  const centerBase = Math.floor(rawCenter)
  const centerFraction = rawCenter - centerBase
  const centerIndex = Math.min(count - 1, centerBase + smooth(clamp((centerFraction - 0.28) / 0.44)))
  const gatherProgress = clamp((progress - 0.68) / 0.2)
  const phase = progress >= 0.88 ? 'settled' : progress >= 0.68 ? 'gather' : 'stream'
  setFlipPhase(phase)
  const streamSize = Math.min(innerWidth * 0.64, innerHeight * 0.48, 360)
  const spacing = Math.min(innerWidth * 0.69, 430)
  const baseY = innerHeight * 0.055
  let activeIndex = -1
  flipCards.forEach((card, index) => {
    const distance = index - centerIndex
    const abs = Math.abs(distance)
    const sx = distance * spacing
    const sy = baseY + Math.min(abs, 2.2) * 6
    const sRotY = clamp(-distance * 15, -58, 58)
    const sRotZ = clamp(distance * 1.5, -9, 9)
    const sScale = 1 / (1 + Math.max(0, abs - 0.2) * 0.16)
    const sOpacity = abs > 2.8 ? 0 : Math.max(0, 1 - Math.max(0, abs - 1.65) / 1.15)
    const grid = flipMetrics.grid[index]
    const localGather = clamp((gatherProgress - (index / Math.max(1, count - 1)) * 0.18) / 0.82)
    const ease = smooth(localGather)
    const x = lerp(sx, grid.x, ease)
    const y = lerp(sy, grid.y, ease)
    const size = lerp(streamSize, grid.size, ease)
    const rotateY = lerp(sRotY, 0, ease)
    const rotateZ = lerp(sRotZ, 0, ease)
    const scale = lerp(sScale, 1, ease)
    const opacity = lerp(sOpacity, 1, ease)
    card.style.width = `${size.toFixed(2)}px`
    card.style.height = `${size.toFixed(2)}px`
    card.style.transform = `translate(-50%,-50%) translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotateY(${rotateY.toFixed(2)}deg) rotateZ(${rotateZ.toFixed(2)}deg) scale(${scale.toFixed(4)})`
    card.style.opacity = opacity.toFixed(3)
    card.style.zIndex = String(Math.round(100 - abs * 10 + ease * 20 + index))
    const interactive = phase === 'settled' || (phase === 'stream' && abs < 0.72)
    card.style.pointerEvents = interactive ? 'auto' : 'none'
    card.tabIndex = phase === 'settled' || (phase === 'stream' && index === Math.round(centerIndex)) ? 0 : -1
    if (phase === 'stream' && index === Math.round(centerIndex)) activeIndex = index
  })
  if (phase === 'stream' && activeIndex >= 0) setFlipCaption(recap.weeks[activeIndex])
}

let scrollFrame = 0

function updateProgress() {
  const progressBar = $('#wrapped-progress-bar')
  if (!progressBar) return
  const max = Math.max(1, root.scrollHeight - innerHeight)
  progressBar.style.transform = `scaleX(${clamp(scrollY / max)})`
}

function updateHero() {
  const hero = $('.hero')
  if (!hero || isReduced()) return
  const offset = Math.min(scrollY, innerHeight)
  hero.style.setProperty('--hero-shift', `${offset * 0.035}px`)
}

function onScroll() {
  if (scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    updateProgress()
    updateHero()
    layoutFlipbook()
  })
}

function onResize() {
  measureFlipbook()
  updateProgress()
  layoutFlipbook()
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */

buildPage()
flipSection = $('#sleeves')
flipStage = $('#flip-stage')
flipDeck = $('#flip-deck')
flipCards = $$('.flip-card', flipDeck)
flipCaption = $('#flip-caption')

bindInternalLinks()
bindAlbumTriggers()
setupReveals()
measureFlipbook()
updateProgress()
layoutFlipbook()

window.addEventListener('scroll', onScroll, {passive: true})
window.addEventListener('resize', onResize)

new MutationObserver(refreshReducedState).observe(root, {attributes: true, attributeFilter: ['data-motion']})
window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', refreshReducedState)

root.dataset.wrappedReady = 'true'
