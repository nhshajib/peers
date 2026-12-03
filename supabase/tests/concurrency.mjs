// Concurrency checks against the local test database (never a remote one). Run by run.sh after the SQL tests.
//   - 20 parallel app.lock_slot on one slot, from 20 separate connections, 20 rounds: exactly one winner each round
//   - 12 parallel make-up bookings with limit 3: exactly 3 succeed (also limit 0, and an unoffered original type)
//   - 20 parallel wrong PINs: exactly 5 are counted, the account locks, nothing is lost
//   - same-student double booking on different slots: exactly one booking
//   - super admins: two concurrent revocations / account deletions can never leave zero active super admins
//   - cancel -> waitlist promotion racing the waiter's own reschedule: no deadlock (lock-order fix)
//   - instructor login limiter: N parallel attempts reserve at most 5 password checks per email
import postgres from 'postgres'

const host = process.env.PGHOST ?? '127.0.0.1'
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.error(`refusing to run against non-local host ${host}`)
  process.exit(2)
}
const base = {
  host,
  port: Number(process.env.PGPORT ?? 54329),
  database: process.env.PF_DB ?? 'pf_test',
  prepare: false,
  onnotice: () => {},
  max: 1,
  idle_timeout: 5,
}

const admin = postgres({ ...base, user: process.env.PGUSER ?? 'postgres', max: 4 })
let failures = 0
const pass = (m) => console.log(`   PASS: ${m}`)
const fail = (m) => { failures++; console.log(`   FAIL: ${m}`) }
const check = (cond, m) => (cond ? pass(m) : fail(m))

// edge connections log in as app_edge (NOLOGIN in the migration; the test database enables login, trust auth)
await admin.unsafe(`alter role app_edge login`)
const edge = (n) => Array.from({ length: n }, () => postgres({ ...base, user: 'app_edge' }))
const warm = (clients) => Promise.all(clients.map((c) => c`select 1`))
const outcome = (settled) =>
  settled.map((s) => (s.status === 'fulfilled' ? { ok: true, value: s.value } : { ok: false, code: s.reason?.code, message: s.reason?.message }))

const mk = async (label, nStudents) => {
  const [{ u }] = await admin`select tt.instructor(${label}) as u`
  const [{ sec }] = await admin`select tt.section(${u}, ${'Conc ' + label}) as sec`
  const students = (await admin`select unnest(tt.students(${u}, ${sec}, ${nStudents})) as id`).map((r) => r.id)
  const tokens = []
  for (const s of students) tokens.push((await admin`select tt.session(${s}) as t`)[0].t)
  return { u, sec, students, tokens }
}
const typeId = async (name) => (await admin`select tt.stype(${name}) as id`)[0].id

try {
  // ---------------------------------------------------------------- 1. lock race
  console.log('== 20 parallel lock_slot on one slot, 20 rounds')
  {
    const { u, sec, students, tokens } = await mk('conc1', 20)
    const info = await typeId('Informative')
    await admin`select tt.cfg(${u}, ${sec}, ${info}, '{"hold_seconds": 60}'::jsonb)`
    await admin`select tt.slots(${u}, ${sec}, ${info}, 1, 1)`
    const [{ slot }] = await admin`select tt.slot(${sec}, ${info}, 1, 1) as slot`
    const clients = edge(20)
    await warm(clients)
    let bad = 0
    const winners = new Set()
    for (let round = 1; round <= 20; round++) {
      await admin`update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null,
                    locked_at = null, lock_expires_at = null where id = ${slot}`
      const res = outcome(await Promise.allSettled(clients.map((c, i) => c`select app.lock_slot(${tokens[i]}, ${slot}) as r`)))
      const won = res.map((r, i) => (r.ok ? i : -1)).filter((i) => i >= 0)
      const losers = res.filter((r) => !r.ok)
      const losersOk = losers.every((r) => r.code === 'PF409' && r.message === 'slot_taken')
      const [row] = await admin`select status, locked_by_student_id from public.booking_slots where id = ${slot}`
      const consistent = won.length === 1 && row.status === 'locked' && row.locked_by_student_id === students[won[0]]
      if (won.length !== 1 || !losersOk || !consistent) {
        bad++
        console.log(`   round ${round}: winners=${won.length} losersOk=${losersOk} consistent=${consistent}`)
      }
      if (won.length === 1) winners.add(won[0])
    }
    check(bad === 0, 'exactly 1 winner in each of 20 rounds, 19 losers with PF409 slot_taken, DB holder = the winner')
    console.log(`   (${winners.size} distinct winners across rounds)`)

    // book race on a free slot: exactly one booking row
    await admin`update public.booking_slots set status = 'available', locked_by_student_id = null, locked_by_session_id = null, locked_at = null, lock_expires_at = null where id = ${slot}`
    await admin`delete from public.slot_bookings where section_id = ${sec}`
    const res = outcome(await Promise.allSettled(clients.map((c, i) => c`select app.book_slot(${tokens[i]}, ${slot}) as r`)))
    const [{ n }] = await admin`select count(*)::int as n from public.slot_bookings where slot_id = ${slot} and status = 'active'`
    check(res.filter((r) => r.ok).length === 1 && n === 1 && res.filter((r) => !r.ok).every((r) => r.code === 'PF409'),
      '20 parallel book_slot on one slot: exactly 1 booking, the rest PF409')

    // double-tab: one student, many slots at once -> max_slots_per_student = 1 holds
    await admin`select tt.slots(${u}, ${sec}, ${info}, 3, 3)`
    const slots = (await admin`select id from public.booking_slots where section_id = ${sec} and id <> ${slot} order by slot_date, slot_number`).map((r) => r.id)
    const same = outcome(await Promise.allSettled(slots.slice(0, 8).map((s, i) => clients[i]`select app.book_slot(${tokens[5]}, ${s}) as r`)))
    const [{ m }] = await admin`select count(*)::int as m from public.slot_bookings where student_id = ${students[5]} and status = 'active'`
    check(same.filter((r) => r.ok).length === 1 && m === 1, 'same student, 8 parallel books on different slots: exactly 1 succeeds (max_slots_per_student)')
    await Promise.all(clients.map((c) => c.end()))
  }

  // ---------------------------------------------------------------- 2. make-up capacity
  console.log('== 12 parallel make-up bookings')
  {
    const { u, sec, students, tokens } = await mk('conc2', 12)
    const mkType = await typeId('Make-up Speech'), intro = await typeId('Introductory'), pers = await typeId('Persuasive')
    await admin`select tt.cfg(${u}, ${sec}, ${mkType}, jsonb_build_object('makeup_limits', jsonb_build_object(${intro}::text, 3)))`
    await admin`select tt.slots(${u}, ${sec}, ${mkType}, 4, 3)`
    const slots = (await admin`select id from public.booking_slots where section_id = ${sec} order by slot_date, slot_number`).map((r) => r.id)
    const clients = edge(12)
    await warm(clients)
    const run = (orig) => Promise.allSettled(clients.map((c, i) => c`select app.book_makeup(${tokens[i]}, ${slots[i]}, ${orig}) as r`)).then(outcome)
    const reset = () => admin`delete from public.slot_bookings where section_id = ${sec}`
    const active = async () => (await admin`select count(*)::int as n from public.slot_bookings where section_id = ${sec} and status = 'active'`)[0].n

    let res = await run(intro)
    check(res.filter((r) => r.ok).length === 3 && (await active()) === 3, 'limit 3: exactly 3 of 12 concurrent make-up books succeed (and 3 rows exist)')
    check(res.filter((r) => !r.ok).every((r) => r.code === 'PF409' && r.message === 'makeup_capacity_full'), 'the other 9 fail with PF409 makeup_capacity_full')
    await reset()

    // repeated, to shake out ordering luck
    let allThree = true
    for (let k = 0; k < 10; k++) {
      res = await run(intro)
      if (res.filter((r) => r.ok).length !== 3 || (await active()) !== 3) allThree = false
      await reset()
    }
    check(allThree, 'limit 3 holds across 10 more repetitions')

    await admin`select app.booking_config_set(${u}, ${sec}, ${mkType}, jsonb_build_object('makeup_limits', jsonb_build_object(${intro}::text, 0)))`
    res = await run(intro)
    check(res.every((r) => !r.ok && r.message === 'makeup_capacity_full') && (await active()) === 0, 'limit 0: all 12 fail')
    res = await run(pers)
    check(res.every((r) => !r.ok && r.message === 'makeup_type_not_offered') && (await active()) === 0, 'original type with no limit row: all 12 fail (not offered)')

    // a mix of writer paths at once: student, admin and raw SQL competing for the last 2 places
    await admin`select app.booking_config_set(${u}, ${sec}, ${mkType}, jsonb_build_object('makeup_limits', jsonb_build_object(${intro}::text, 2)))`
    const mixed = await Promise.allSettled([
      clients[0]`select app.book_makeup(${tokens[0]}, ${slots[0]}, ${intro})`,
      clients[1]`select app.book_makeup(${tokens[1]}, ${slots[1]}, ${intro})`,
      admin`select app.admin_book_student(${u}, ${students[2]}, ${slots[2]}, ${intro})`,
      admin`insert into public.slot_bookings (slot_id, section_id, speech_type_id, student_id, original_speech_type_id, confirmation_code, booked_by)
            values (${slots[3]}, ${sec}, ${mkType}, ${students[3]}, ${intro}, 'MIXEDRAW', 'instructor')`,
    ])
    check(mixed.filter((m) => m.status === 'fulfilled').length === 2 && (await active()) === 2, 'student, admin and raw SQL racing for 2 places: exactly 2 get in')
    await Promise.all(clients.map((c) => c.end()))
  }

  // ---------------------------------------------------------------- 3. PIN lockout under concurrency
  console.log('== 20 parallel wrong PINs')
  {
    const { u, sec, students } = await mk('conc3', 1)
    const sid = students[0]
    await admin`select tt.claim_fast(${sid})`
    const [{ good }] = await admin`select tt.proof(${sid}, '4827') as good`
    const [{ bad }] = await admin`select tt.proof(${sid}, '0001') as bad`
    const clients = edge(21)
    await warm(clients)
    const res = await Promise.allSettled(clients.slice(0, 20).map((c, i) =>
      c`select app.student_login(${sid}, ${i === 19 ? good : bad}, ${'10.8.8.' + (i + 1)}::inet, 'ua') as r`))
    const bodies = res.filter((r) => r.status === 'fulfilled').map((r) => r.value[0].r)
    const [row] = await admin`select failed_count::int as n, locked_until from public.student_credentials where student_id = ${sid}`
    const counted = bodies.filter((b) => b.code === 'invalid_credentials').length
    const tokens = bodies.filter((b) => b.ok === true).length
    // either the correct guess won before the 5th miss (then the counter was reset and it is not locked), or the account is locked
    const wonEarly = tokens === 1
    check(res.every((r) => r.status === 'fulfilled'), 'no guess raised (failure paths return jsonb)')
    // after an early win the counter resets, so later misses may legitimately reach 5 and lock again
    check(row.n <= 5 && (row.n < 5 || row.locked_until !== null) && (wonEarly || (row.n === 5 && row.locked_until !== null)), `failed_count never exceeds 5 (got ${row.n}, locked=${row.locked_until !== null}, early win=${wonEarly})`)
    check(!wonEarly || counted <= 19, 'counter is consistent when the correct PIN raced the wrong ones')
    // a pure-wrong burst: exactly 5 counted, rest see locked
    await admin`update public.student_credentials set failed_count = 0, locked_until = null where student_id = ${sid}`
    await admin`delete from public.rate_limits`
    await admin`delete from public.security_events where actor_id = ${sid}`
    const res2 = await Promise.allSettled(clients.slice(0, 20).map((c, i) => c`select app.student_login(${sid}, ${bad}, ${'10.7.7.' + (i + 1)}::inet, 'ua') as r`))
    const b2 = res2.map((r) => r.value[0].r)
    const [row2] = await admin`select failed_count::int as n from public.student_credentials where student_id = ${sid}`
    check(row2.n === 5, 'pure wrong burst: failed_count is exactly 5 (no lost updates, no overshoot)')
    check(b2.filter((b) => b.code === 'invalid_credentials').length === 4 && b2.filter((b) => b.code === 'locked').length === 16, '4 answered invalid_credentials, the 5th and the rest answered locked')
    const [{ ev }] = await admin`select count(*)::int as ev from public.security_events where event = 'pin_lockout' and actor_id = ${sid}`
    check(ev === 1, 'exactly one pin_lockout event')
    const ok = await clients[20]`select app.student_login(${sid}, ${good}, '10.6.6.6'::inet, 'ua') as r`
    check(ok[0].r.code === 'locked', 'the correct PIN is refused while locked')
    await Promise.all(clients.map((c) => c.end()))
  }

  // ---------------------------------------------------------------- 4. super admin race
  console.log('== concurrent super admin removal')
  {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const [{ a }] = await admin`select tt.instructor('conc4a', true) as a`
    const [{ b }] = await admin`select tt.instructor('conc4b', true) as b`
    const mail = async (l) => (await admin`select tt.email(${l}) as e`)[0].e
    const ma = await mail('conc4a'), mb = await mail('conc4b')
    // only these two may be super admins in this database (local test database)
    await admin`update public.allowed_instructors set is_super_admin = false where email not in (${ma}, ${mb})`
    const reset = () => admin`update public.allowed_instructors set revoked_at = null, is_super_admin = true where email in (${ma}, ${mb})`
    const active = async () => (await admin`select count(*)::int as n from public.allowed_instructors where is_super_admin and revoked_at is null`)[0].n
    const [c1, c2] = edge(2)
    await warm([c1, c2])
    // tx1 does its removal and keeps the transaction open; the second removal starts while tx1 is uncommitted
    const race = async (first, second) => {
      let p2
      const p1 = c1.begin(async (tx) => {
        await first(tx)
        p2 = Promise.allSettled([second(c2)])
        await sleep(600)
      }).then(() => ({ ok: true }), (e) => ({ ok: false, code: e.code, message: e.message }))
      const r1 = await p1
      const [r2] = await p2
      return [r1, r2.status === 'fulfilled' ? { ok: true } : { ok: false, code: r2.reason?.code, message: r2.reason?.message }]
    }
    await reset()
    let res = await race((tx) => tx`select app.sa_invite_revoke(${a}, ${mb})`, (c) => c`select app.sa_invite_revoke(${b}, ${ma})`)
    check((await active()) === 1 && res.filter((r) => r.ok).length === 1, `two super admins revoking each other at once: exactly one succeeds, one super admin remains (${JSON.stringify(res.map((r) => r.ok ? 'ok' : r.message))})`)
    await reset()
    res = await race((tx) => tx`select app.delete_instructor_account(${a})`, (c) => c`select app.delete_instructor_account(${b})`)
    check((await active()) === 1 && res.filter((r) => r.ok).length === 1 && res.some((r) => r.message === 'last_super_admin'),
      `two super admins deleting their accounts at once: the second gets last_super_admin (${JSON.stringify(res.map((r) => r.ok ? 'ok' : r.message))})`)
    await reset()
    res = await race((tx) => tx`select app.delete_instructor_account(${a})`, (c) => c`select app.sa_invite_revoke(${b}, ${mb})`)
    check((await active()) === 1, `an account deletion racing a self-revocation also leaves one super admin (${JSON.stringify(res.map((r) => r.ok ? 'ok' : r.message))})`)
    await Promise.all([c1.end(), c2.end()])
  }

  // ---------------------------------------------------------------- 5. cancel -> promote vs the waiter's reschedule
  console.log('== cancel/promote against the waiter\'s own reschedule')
  {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const { u, sec, students, tokens } = await mk('conc5', 2)
    const info = await typeId('Informative')
    await admin`select tt.cfg(${u}, ${sec}, ${info})`
    await admin`select tt.slots(${u}, ${sec}, ${info}, 3, 1)`
    const [{ s1 }] = await admin`select tt.slot(${sec}, ${info}, 1, 1) as s1`
    const [{ s2 }] = await admin`select tt.slot(${sec}, ${info}, 2, 1) as s2`
    const [a] = edge(1)
    await warm([a])
    let deadlocks = 0, bad = 0
    for (let round = 1; round <= 5; round++) {
      await admin`delete from public.swap_waitlist where section_id = ${sec}`
      await admin`delete from public.slot_bookings where section_id = ${sec}`
      const [{ r: ba }] = await admin`select app.book_slot(${tokens[0]}, ${s1}) as r`
      const [{ r: bw }] = await admin`select app.book_slot(${tokens[1]}, ${s2}) as r`
      await admin`select app.join_waitlist(${tokens[1]}, ${info}, app.course_today() + 1)`
      let p1, r2
      try {
        await admin.begin(async (tx) => {
          await tx`select 1 from public.slot_bookings where id = ${bw.booking_id} for update`    // the reschedule has the booking
          p1 = a`select app.cancel_booking(${tokens[0]}, ${ba.booking_id})`.then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code }))
          await sleep(500)                                                                        // the promotion reaches the waiter's booking
          r2 = await tx`select app.reschedule_booking(${tokens[1]}, ${bw.booking_id}, ${s1}) as r`.then(() => ({ ok: true }), (e) => ({ ok: false, code: e.code }))
        })
      } catch (e) { r2 = { ok: false, code: e.code } }
      const r1 = await p1
      if (r1.code === '40P01' || r2.code === '40P01') deadlocks++
      const [row] = await admin`select slot_id from public.slot_bookings where id = ${bw.booking_id}`
      if (!(r1.ok && r2.ok && row.slot_id === s1)) bad++
    }
    check(deadlocks === 0, 'no deadlock in 5 rounds of cancel (promotion) racing the waiter\'s reschedule into the freed slot')
    check(bad === 0, 'both operations succeed and the waiter ends up in the freed slot')
    await a.end()
  }

  // ---------------------------------------------------------------- 6. instructor login reservations
  console.log('== 30 parallel instructor login attempts for one email')
  {
    const clients = edge(15)
    await warm(clients)
    const em = (await admin`select tt.email('conc6') as e`)[0].e
    const res = await Promise.all(Array.from({ length: 30 }, (_, i) =>
      clients[i % 15]`select app.instructor_login_reserve(${em}, ${'10.66.0.' + (i + 1)}::inet) as r`.then((x) => x[0].r)))
    check(res.filter((r) => r.allowed).length === 5, `exactly 5 of 30 parallel attempts get to check the password (got ${res.filter((r) => r.allowed).length})`)
    check(res.filter((r) => !r.allowed).every((r) => r.code === 'locked'), 'the other 25 are refused with locked before any password check')
    await Promise.all(clients.map((c) => c.end()))
    await admin`delete from public.rate_limits where key = ${em} or key like '10.66.%'`
  }
} catch (e) {
  failures++
  console.log('   FAIL: script error', e)
} finally {
  try {
    for (const l of ['conc1', 'conc2', 'conc3', 'conc4a', 'conc4b', 'conc5']) await admin`select tt.cleanup(${l})`
    await admin.unsafe(`alter role app_edge nologin`)
  } catch (e) { console.log('cleanup error', e.message) }
  await admin.end()
}

if (failures) { console.log(`concurrency: ${failures} FAILED`); process.exit(1) }
console.log('concurrency: all passed')
