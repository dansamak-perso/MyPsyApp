// Weekly-series scenarios (Valerie's real-life cases), with a FROZEN clock.
// Today = Wednesday 2026-12-09, 18:00 (local). Each scenario boots a fresh app.
import { boot, reporter, dayFrom } from './harness.mjs';
const t = reporter();
const NOW = '2026-12-09T18:00:00';
const D = (o) => dayFrom(NOW, o); // D(0) = today (Wed), D(-1) = Tue, D(5) = Mon next week
const P = { id: 'p1', name: 'דנה כהן', sessionRate: 300, payerType: 'private' };
let n = 0;
const ap = (date, extra = {}) => ({ id: 'a' + ++n, patientId: 'p1', date, startTime: '10:00', duration: 50, status: 'scheduled', paid: false, notes: '', ...extra });
const done = (date) => ap(date, { status: 'completed', paid: true, notes: 'ok' });
const start = (appointments, patients = [P]) => boot({ now: NOW, local: { schemaVersion: 2, patients, appointments, payments: [] } });
const mine = (app) => app.store().appointments.filter((a) => a.patientId === 'p1' && a.status !== 'cancelled');
const weekKey = (iso) => dayFrom(iso + 'T12:00:00', -new Date(iso + 'T12:00:00').getDay()); // Sunday of that week
const hasDoubleWeek = (list) => { const s = new Set(); return list.some((a) => (s.has(weekKey(a.date)) ? true : (s.add(weekKey(a.date)), false))); };

async function openPatientEdit(app) {
  await app.click(app.findAll('button', /מטופלים$/)[0], 'patients');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open patient');
  await app.click(app.findAll('button', /עריכה$/)[0], 'edit');
}
async function changeSeries(app, slotLabel, newDow, newTime) {
  await openPatientEdit(app);
  const label = app.findAll('.modal div', new RegExp('^' + slotLabel + '$')).pop();
  const slot = label?.parentElement?.parentElement?.parentElement; // the slot box (label > info > row > box)
  await app.click(slot && [...slot.querySelectorAll('button')].find((b) => /שינוי/.test(b.textContent)), 'slot edit ' + slotLabel);
  const box = () => app.findAll('.modal div', new RegExp('^' + slotLabel + '$')).pop().parentElement.parentElement.parentElement;
  await app.setVal(box().querySelector('select'), String(newDow));
  await app.setVal(box().querySelector('input[type="time"]'), newTime);
  await app.click(app.findAll('.modal button', /עדכון מהיום ואילך/)[0], 'apply');
}

// ---------- S1: last session of a series -> renewal must still be offered
{
  const app = await start([done(D(-16)), done(D(-9)), done(D(-2)), ap(D(5))]); // Mondays, only next Monday left
  const h3 = app.findAll('h3', /תזכורות/)[0];
  t.check('S1 series with ONE session left still triggers the renewal reminder', /\(\d+\)/.test(h3?.textContent || ''));
  await openPatientEdit(app);
  t.check('S1 patient card still shows the weekly slot (to edit/renew it)', /יום שני · 10:00/.test(app.txt()));
}

// ---------- S2: change the series on the day of a session that already happened (not yet confirmed)
{
  const app = await start([ap(D(0)), ap(D(7)), ap(D(14)), ap(D(21))]); // Wednesdays; today's 10:00 is in the past
  await changeSeries(app, 'יום רביעי · 10:00', 4, '10:00'); // -> Thursday
  const list = mine(app);
  t.check("S2 today's session (already held) is NOT moved by a series change", list.some((a) => a.date === D(0)));
  t.check('S2 no extra session squeezed into this week (tomorrow)', !list.some((a) => a.date === D(1)));
  t.check('S2 future weeks moved to Thursday, same end date', [D(8), D(15), D(22)].every((d) => list.some((a) => a.date === d && a.startTime === '10:00')));
  t.check('S2 never two sessions in the same week', !hasDoubleWeek(list));
}

// ---------- S3: one week was moved by hand, then the series day changes
{
  const app = await start([ap(D(5)), ap(D(12), { date: D(13), startTime: '16:00' }), ap(D(19)), ap(D(26))]); // Mondays, week 2 moved to Tue 16:00
  await changeSeries(app, 'יום שני · 10:00', 4, '10:00'); // Monday -> Thursday
  const list = mine(app);
  t.check('S3 hand-moved session (Tue 16:00) is kept', list.some((a) => a.date === D(13) && a.startTime === '16:00'));
  t.check('S3 no double booking in the hand-moved week', !hasDoubleWeek(list));
  t.check('S3 series keeps its end date (last Thursday = ' + D(29) + ')', list.some((a) => a.date === D(29)));
}

// ---------- S4: did not come yesterday, came today instead
{
  const app = await start([ap(D(-1)), ap(D(6))]); // Tuesdays
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('button', /עברה לתאריך אחר/)[0], 'move');
  await app.click(app.findAll('.modal button', /^היום$/)[0], 'chip today');
  await app.click(app.findAll('.modal button', /כן, הגיע/)[0], 'came');
  const list = mine(app);
  t.check('S4 session now on today, completed', list.some((a) => a.date === D(0) && a.status === 'completed'));
  t.check('S4 nothing left on yesterday', !list.some((a) => a.date === D(-1)));
  t.check("S4 next week's session untouched", list.some((a) => a.date === D(6) && a.status === 'scheduled' && a.startTime === '10:00'));
  t.check('S4 flow continues with the summary of that session', /סיכום פגישה חסר/.test(app.txt()));
}

// ---------- S4b: did not come yesterday, came the day before
{
  const app = await start([ap(D(-1)), ap(D(6))]);
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('button', /עברה לתאריך אחר/)[0], 'move');
  await app.setVal(app.window.document.querySelector('.modal input[type="date"]'), D(-2));
  await app.click(app.findAll('.modal button', /כן, הגיע/)[0], 'came');
  const list = mine(app);
  t.check('S4b session on the day before, completed', list.some((a) => a.date === D(-2) && a.status === 'completed'));
  t.check("S4b next week's session untouched", list.some((a) => a.date === D(6) && a.status === 'scheduled'));
}

// ---------- S5: no-show keeps the series and is not billed
{
  const app = await start([ap(D(-1)), ap(D(6))]);
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('button', /^✖ לא הגיע/)[0], 'noshow');
  const s = app.store().appointments;
  t.check('S5 no-show recorded', s.some((a) => a.date === D(-1) && a.status === 'noshow'));
  t.check('S5 next week untouched', s.some((a) => a.date === D(6) && a.status === 'scheduled'));
}

// ---------- S6: end treatment -> no more sessions or reminders, even if she says "no" to the 2nd question
{
  const app = await start([done(D(-7)), ap(D(7)), ap(D(14))]);
  app.ui.answers.push(true, false); // "end treatment?" yes, "remove future sessions?" no
  await app.click(app.findAll('button', /מטופלים$/)[0], 'patients');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open');
  await app.click(app.findAll('button', /סיום טיפול/)[0], 'archive');
  const future = app.store().appointments.filter((a) => a.patientId === 'p1' && a.date > D(0) && a.status === 'scheduled');
  t.check('S6 archived patient has no future sessions left in the calendar', future.length === 0);
}

// ---------- S7: confirm attendance -> the summary is asked right away (no false "clean day")
{
  const app = await start([ap(D(-1)), ap(D(6))]);
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('button', /^✔ הגיע/)[0], 'came');
  t.check('S7 after "came", flow asks for the session summary', /סיכום פגישה חסר/.test(app.txt()));
  t.check('S7 flow does not claim a clean day while a summary waits', !/יום נקי/.test(app.txt()));
}

// ---------- S8: delete a series on the day of a session that already happened
{
  const app = await start([ap(D(0)), ap(D(7)), ap(D(14))]); // Wednesdays, today's 10:00 already past
  await openPatientEdit(app);
  const label = app.findAll('.modal div', /^יום רביעי · 10:00$/).pop();
  await app.click([...label.parentElement.parentElement.parentElement.querySelectorAll('button')].find((b) => /מחיקה/.test(b.textContent)), 'delete series');
  const list = mine(app);
  t.check("S8 deleting the series keeps today's (already held) session", list.some((a) => a.date === D(0)));
  t.check('S8 future sessions removed', !list.some((a) => a.date > D(0)));
}

// ---------- S9: renewal from the reminder continues weekly after the last session
{
  const app = await start([done(D(-16)), done(D(-9)), done(D(-2)), ap(D(5))]);
  const flowBtn = app.findAll('button', /בואי נסדר את היום/)[0];
  if (flowBtn) await app.click(flowBtn, 'flow');
  const renew = app.findAll('button', /חידוש 12 שבועות/)[0];
  t.check('S9 renewal offered in the flow', !!renew);
  if (renew) await app.click(renew, 'renew');
  const list = mine(app).filter((a) => a.date > D(5));
  t.check('S9 12 new weekly sessions after the last one', list.length === 12 && list[0].date === D(12) && !hasDoubleWeek(mine(app)));
}

// ---------- S10: back to active treatment -> offer to restore the weekly slot
{
  const app = await start([done(D(-7)), ap(D(5)), ap(D(12))]); // Mondays
  await app.click(app.findAll('button', /מטופלים$/)[0], 'patients');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open');
  await app.click(app.findAll('button', /סיום טיפול/)[0], 'archive');
  await app.click(app.findAll('button', /ארכיון \(/)[0], 'archive tab');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open archived');
  await app.click(app.findAll('button', /החזרה לטיפול פעיל/)[0], 'reactivate'); // confirm() answers yes by default
  const fut = mine(app).filter((a) => a.date > D(0) && a.status === 'scheduled');
  t.check('S10 reactivation restores the Monday 10:00 sessions', fut.length >= 2 && fut.every((a) => new Date(a.date + 'T12:00:00').getDay() === 1 && a.startTime === '10:00'));
}

// ---------- S11: pause = one tap: calendar cleared, no renewal reminder, history kept
{
  const app = await start([done(D(-9)), done(D(-2)), ap(D(5)), ap(D(12)), ap(D(19))]); // Mondays
  await app.click(app.findAll('button', /מטופלים$/)[0], 'patients');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open');
  const pauseBtn = app.findAll('button', /הפסקה בטיפול/)[0];
  t.check('S11 pause button on the patient card', !!pauseBtn);
  if (pauseBtn) await app.click(pauseBtn, 'pause');
  const list = mine(app);
  t.check('S11 no future session left after pause', !list.some((a) => a.date > D(0)));
  t.check('S11 past sessions kept', list.filter((a) => a.date < D(0)).length === 2);
  t.check('S11 patient marked paused, still in the active list', app.store().patients[0].paused === true && !app.store().patients[0].archived);
  t.check('S11 paused banner shown', /בהפסקה/.test(app.txt()));
  await app.click(app.findAll('button', /דשבורד|בית|לוח בקרה|ראשי/)[0] || app.window.document.querySelector('.nav-btn'), 'home');
  const h3 = app.findAll('h3', /תזכורות/)[0];
  t.check('S11 no renewal reminder for a paused patient', !!h3 && !/\(\d+\)/.test(h3.textContent));
}

// ---------- S12: resume = proposed date (editable) + new weekly slot
{
  const app = await start([done(D(-9)), done(D(-2)), ap(D(5)), ap(D(12))]); // Mondays 10:00
  await app.click(app.findAll('button', /מטופלים$/)[0], 'patients');
  await app.click(app.findAll('h3', /דנה כהן/)[0]?.closest('.card'), 'open');
  const pauseBtn = app.findAll('button', /הפסקה בטיפול/)[0];
  if (pauseBtn) await app.click(pauseBtn, 'pause');
  const resumeBtn = app.findAll('button', /חזרה לטיפול$/)[0];
  t.check('S12 resume button on a paused patient', !!resumeBtn);
  if (resumeBtn) {
    await app.click(resumeBtn, 'resume');
    const date = app.window.document.querySelector('input[type="date"]');
    t.check('S12 date proposed = next Monday (former slot)', date && date.value === D(5));
    await app.setVal(date, D(12));
    const sel = app.window.document.querySelector('select');
    await app.setVal(sel, '2'); // Tuesday
    await app.setVal(app.window.document.querySelector('input[type="time"]'), '11:00');
    await app.click(app.findAll('button', /חידוש הטיפול/)[0], 'go');
  }
  const fut = mine(app).filter((a) => a.date > D(0));
  t.check('S12 12 weekly Tuesday 11:00 sessions from the chosen date', fut.length === 12 && fut.every((a) => a.startTime === '11:00' && new Date(a.date + 'T12:00:00').getDay() === 2) && fut.sort((a, b) => a.date.localeCompare(b.date))[0].date === D(13));
  t.check('S12 patient no longer paused', app.store().patients[0].paused === false);
}

// ---------- S13: move a weekly session from the CALENDAR: "only this week" vs "all coming weeks"
async function openFromCalendar(app) {
  await app.click(app.findAll('button', /יומן$/)[0], 'calendar');
  await app.click(app.findAll('button', /שבוע הבא/)[0], 'next week');
  const ev = [...app.window.document.querySelectorAll('div')].find((d) => d.style.position === 'absolute' && /דנה כהן/.test(d.textContent));
  await app.click(ev, 'event');
}
{
  const app = await start([ap(D(5)), ap(D(12)), ap(D(19))]); // Mondays 10:00
  await openFromCalendar(app);
  await app.setVal(app.window.document.querySelector('.modal input[type="time"]'), '11:00');
  const only = app.findAll('.modal button', /^רק השבוע$/)[0];
  t.check('S13 moving a weekly session asks "only this week / all weeks"', !!only && app.findAll('.modal button', /כל השבועות מעכשיו/).length === 1);
  if (only) await app.click(only, 'only this week');
  const list = mine(app);
  t.check('S13 "only this week": this one at 11:00, the others unchanged', list.some((a) => a.date === D(5) && a.startTime === '11:00') && list.filter((a) => a.startTime === '10:00').length === 2);
}
{
  const app = await start([ap(D(5)), ap(D(12)), ap(D(19))]);
  await openFromCalendar(app);
  await app.setVal(app.window.document.querySelector('.modal input[type="date"]'), D(6)); // Monday -> Tuesday
  await app.setVal(app.window.document.querySelector('.modal input[type="time"]'), '11:00');
  const all = app.findAll('.modal button', /כל השבועות מעכשיו/)[0];
  if (all) await app.click(all, 'all weeks');
  const list = mine(app);
  t.check('S13 "all weeks": every coming session moves to Tuesday 11:00', [D(6), D(13), D(20)].every((d) => list.some((a) => a.date === d && a.startTime === '11:00')) && list.length === 3);
}
{
  const app = await start([ap(D(5))]); // a one-off session: no question
  await openFromCalendar(app);
  await app.setVal(app.window.document.querySelector('.modal input[type="time"]'), '11:00');
  t.check('S13 one-off session: plain save, no question', !app.findAll('.modal button', /רק השבוע/).length && app.findAll('.modal button', /^שמירה$/).length === 1);
}

// ---------- S14: active patient with nothing booked -> flagged, fixed in one gesture
{
  const app = await start([done(D(-15)), done(D(-8))]); // Tuesdays 10:00, nothing ahead
  const h3 = app.findAll('h3', /תזכורות/)[0];
  t.check('S14 active patient without a session ahead is flagged', /\(1\)/.test(h3?.textContent || '') && /אין פגישה ביומן/.test(app.txt()));
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('button', /לקבוע פגישה שבועית/)[0], 'book');
  const date = app.window.document.querySelector('.modal input[type="date"]');
  t.check('S14 proposes the usual slot (next Tuesday 10:00)', date?.value === D(6) && app.window.document.querySelector('.modal input[type="time"]')?.value === '10:00');
  await app.click(app.findAll('.modal button', /קביעת הפגישות/)[0], 'go');
  const fut = mine(app).filter((a) => a.date > D(0));
  t.check('S14 12 weekly sessions booked', fut.length === 12 && fut.every((a) => new Date(a.date + 'T12:00:00').getDay() === 2));
}
{
  const app = await start([done(D(-15)), done(D(-8))]);
  await app.click(app.findAll('button', /בואי נסדר את היום/)[0], 'flow');
  await app.click(app.findAll('.modal button', /בהפסקה בטיפול/)[0], 'pause from flow');
  t.check('S14 "on pause" from the reminder pauses the patient', app.store().patients[0].paused === true);
}
{
  const paused = { ...P, paused: true };
  const app = await start([done(D(-8))], [paused]);
  t.check('S14 a paused patient is not flagged', !/אין פגישה ביומן/.test(app.txt()));
  const app2 = await start([done(D(-8)), ap(D(-1))]); // a past session still waits for confirmation
  t.check('S14 not flagged while a session waits for confirmation', !/אין פגישה ביומן/.test(app2.txt()));
}

t.done();
