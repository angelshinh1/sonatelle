// Restores a snapshot over the live database. Stop the server first.
//   npm run restore -- data/backups/sonatelle-20261115-0930.db
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const src = process.argv[2]
const dataDir = resolve(process.env.SONATELLE_DATA_DIR ?? 'data')
const live = resolve(dataDir, 'sonatelle.db')
if (!src || !existsSync(src)) {
  console.error('Usage: npm run restore -- <snapshot.db>')
  process.exit(1)
}
const check = new DatabaseSync(src, { readOnly: true })
const ok = Object.values(check.prepare('PRAGMA integrity_check').get())[0]
check.close()
if (ok !== 'ok') {
  console.error(`That snapshot failed its integrity check: ${ok}`)
  process.exit(1)
}
if (existsSync(live)) {
  const aside = `${live}.before-restore-${Date.now()}`
  renameSync(live, aside)
  for (const ext of ['-wal', '-shm']) if (existsSync(live + ext)) rmSync(live + ext)
  console.log(`Current database kept at ${aside}`)
}
copyFileSync(src, live)
console.log(`Restored ${src}. Start the server again.`)
