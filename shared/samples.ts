import type { DocNode } from './markdown.ts'

/**
 * Sample projects written into a brand new library, so the first visit isn't
 * empty. Plain data only: the server decides how to store it.
 */

export interface SampleProject {
  key: string
  name: string
  description: string
  parent: string | null
  starred?: boolean
}

export interface SampleNote {
  project: string | null
  title: string
  content: DocNode
  starred?: boolean
  important?: boolean
  ageHours: number
}

/* Tiny builders for TipTap documents */
type M = 'bold' | 'italic' | 'highlight' | 'code'
const t = (text: string, ...marks: M[]): DocNode => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) })
const p = (...c: (DocNode | string)[]): DocNode => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? t(x) : x)) })
const h = (level: 1 | 2 | 3, text: string): DocNode => ({ type: 'heading', attrs: { level }, content: [t(text)] })
const ul = (...items: (DocNode | string)[][]): DocNode => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: [p(...c)] })) })
const ol = (...items: string[]): DocNode => ({ type: 'orderedList', content: items.map((c) => ({ type: 'listItem', content: [p(c)] })) })
const todo = (...items: [boolean, string][]): DocNode => ({
  type: 'taskList',
  content: items.map(([checked, text]) => ({ type: 'taskItem', attrs: { checked }, content: [p(text)] })),
})
const quote = (text: string): DocNode => ({ type: 'blockquote', content: [p(text)] })
const hr: DocNode = { type: 'horizontalRule' }
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content })

export function samples(): { projects: SampleProject[]; notes: SampleNote[] } {
  const projects: SampleProject[] = []
  const notes: SampleNote[] = []
  const createProject = (name: string, parent: string | null, description = '') => {
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    projects.push({ key, name, description, parent })
    return key
  }
  const note = (project: string | null, title: string, content: DocNode, extra: { starred?: boolean; important?: boolean } = {}, ageHours = 0) => {
    notes.push({ project, title, content, ageHours, ...extra })
  }

  /* Guitar ---------------------------------------------------------- */
  const guitar = createProject('Guitar', null, 'Everything about playing: what I am learning, how practice is going, and the gear that makes it sound right.')
  const songs = createProject('Songs', guitar, 'Songs in progress, with notes on the tricky parts.')
  const gear = createProject('Gear', guitar, 'Strings, setup and the pedalboard.')

  note(
    guitar,
    'Practice log',
    doc(
      h(2, 'This week'),
      p('Thirty minutes a day, metronome on. Slow and clean beats fast and messy.'),
      todo(
        [true, 'Travis picking in drop D at 70 bpm'],
        [true, 'Chord changes: G to C to D, one minute each'],
        [false, 'Push the picking pattern to 85 bpm'],
        [false, 'Record one take and actually listen back'],
      ),
      h(2, 'Notes to self'),
      p('The thumb keeps drifting onto the wrong string when I speed up. Anchor the pinky on the top a little, then let it go once it feels natural.'),
      quote('Play it slow until it gets boring, then play it slow a bit longer.'),
    ),
    { important: true, starred: true },
    2,
  )

  note(
    guitar,
    'Theory scraps',
    doc(
      p('Small things that finally clicked.'),
      ul(
        [t('Major scale', 'bold'), ' is whole, whole, half, whole, whole, whole, half.'],
        [t('Relative minor', 'bold'), ' starts on the sixth note. C major and A minor share every note.'],
        [t('Capo', 'bold'), ' on the 2nd fret turns a G shape into an A.'],
        [t('Power chords', 'bold'), ' are just the root and the fifth, so they fit over major or minor.'],
      ),
      p('Next up: the ', t('CAGED', 'highlight'), ' system, so the neck stops feeling like five different instruments.'),
    ),
    {},
    30,
  )

  note(
    songs,
    'Blackbird',
    doc(
      p('Fingerstyle, in G. The open G string rings between the moving shapes, which is what makes it sound bigger than it is.'),
      h(3, 'How I am learning it'),
      ol('Intro and verse shapes, no rhythm yet', 'Get the thumb and finger pinch even', 'Add the bridge once the verse is automatic', 'Play along with the record'),
      p('Stuck on the bridge stretch. Leave it for a week and come back.'),
    ),
    { starred: true },
    5,
  )

  note(
    songs,
    'Wish You Were Here intro',
    doc(
      p('The riff over Em7 and G, with the hammer-ons. Sounds best on the acoustic with fresh strings.'),
      p('Tip from a lesson: let the hammer-ons ring and keep the strumming hand loose. It should feel lazy.'),
    ),
    {},
    52,
  )

  note(
    songs,
    'Learning list',
    doc(
      todo(
        [true, 'Blackbird, verse'],
        [false, 'Blackbird, bridge'],
        [false, 'Wish You Were Here, intro riff'],
        [false, 'Dust in the Wind, the picking pattern'],
        [false, 'Something with a slide, any slide'],
      ),
    ),
    {},
    70,
  )

  note(
    gear,
    'Strings and setup',
    doc(
      ul(
        [t('Acoustic:', 'bold'), ' 12 to 53 phosphor bronze. Change every six weeks or when they go dull.'],
        [t('Electric:', 'bold'), ' 10s. Anything lighter and the bends get sloppy.'],
        [t('Action', 'bold'), ' feels high above the 9th fret. Ask about a setup before buying anything new.'],
      ),
      p('Keep the humidifier in the case through winter. The neck moved last year.'),
    ),
    {},
    120,
  )

  note(
    gear,
    'Pedalboard ideas',
    doc(
      p('Keep it small. Three pedals, maybe four.'),
      ol('Tuner', 'Overdrive, something warm and not too loud', 'Delay with a tap tempo', 'Reverb, set long for slow songs'),
      p('No looper until the timing is solid. ', t('Seriously.', 'italic')),
    ),
    {},
    160,
  )

  /* Red Dead ------------------------------------------------------- */
  const rdr = createProject('Red Dead', null, 'Notes from the frontier: hunting, horses and places worth riding back to.')
  const hunting = createProject('Hunting', rdr, 'Legendary animals and how to get a perfect pelt.')
  const horses = createProject('Horses', rdr, 'The stable, the wishlist, and how to keep a horse happy.')

  note(
    hunting,
    'Legendary animals',
    doc(
      p('Check them off as they go. Study the clues first, they spook easily.'),
      todo(
        [true, 'Legendary Buck, Big Valley'],
        [true, 'Legendary White Bison, Lake Isabella'],
        [false, 'Legendary Bharati Grizzly Bear'],
        [false, 'Legendary Moose, Roanoke Ridge'],
        [false, 'Legendary Wolf, Cotorra Springs'],
        [false, 'Legendary Bull Gator'],
        [false, 'Legendary Panther'],
      ),
    ),
    { starred: true },
    8,
  )

  note(
    hunting,
    'Perfect pelts',
    doc(
      p('A three star pelt needs a three star animal and one clean kill.'),
      ul(
        [t('Small game:', 'bold'), ' varmint rifle or small game arrows.'],
        [t('Deer and wolves:', 'bold'), ' bow, aimed at the head or heart.'],
        [t('Bears and bison:', 'bold'), ' rifle with high velocity rounds.'],
      ),
      p('Study first with binoculars so the quality shows up. Wrong weapon means a ruined pelt, every time.'),
    ),
    { important: true },
    26,
  )

  note(
    horses,
    'The stable',
    doc(
      h(2, 'Current'),
      p(t('Arabian.', 'bold'), ' Fast, nervous, beautiful. The white one near Lake Isabella was worth the ride up the mountain.'),
      h(2, 'Wishlist'),
      ul(['Missouri Fox Trotter, for long rides'], ['Turkoman, for when things get loud']),
      h(2, 'Bonding'),
      p('Brush after every ride, feed it, talk to it. Higher bond means better speed and stamina, and a horse that stays calm in a gunfight.'),
    ),
    {},
    40,
  )

  note(
    rdr,
    'Places to ride back to',
    doc(
      ul(
        ['Valentine, for the saloon and the mud'],
        ['Strawberry, quiet and cold in the morning'],
        ['Saint Denis at night, all the lamps'],
        ['Bluewater Marsh, slowly, with a fishing rod'],
        ['Mount Shann, just for the view'],
      ),
      hr,
      p('No missions. Just ride and see what happens.'),
    ),
    {},
    96,
  )

  /* Loose notes --------------------------------------------------- */
  note(
    null,
    'Song idea, drop D',
    doc(
      p('Open D drone with a walking bass line on the low string. Slow, like riding out at dawn. Maybe 72 bpm.'),
      p('Needs a second part. Try going to the relative minor and back.'),
    ),
    { important: true },
    1,
  )

  note(
    null,
    'How Sonatelle works',
    doc(
      p('Everything saves as you type and stays in this browser. No account needed.'),
      ul(
        [t('Projects', 'bold'), ' can live inside other projects, as deep as you like.'],
        [t('Star', 'bold'), ' anything you come back to often. It shows up at the top.'],
        [t('The pick', 'bold'), ' marks a note as important.'],
        [t('Drag', 'bold'), ' notes and projects in the sidebar to move them.'],
      ),
      p('Type ', t('#', 'code'), ' for a heading, ', t('-', 'code'), ' for a list, ', t('[ ]', 'code'), ' for a checklist and ', t('>', 'code'), ' for a quote. Back up from Settings now and then.'),
    ),
    {},
    200,
  )

  return { projects, notes }
}
