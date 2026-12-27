/**
 * The seed's history (development only): about 21 months of the class before the current month, so month
 * lists, years, To do, unread markers and homework threads look the way they will after a few terms. Four
 * terms with breaks between them; people join at different times (their `created_at`), one student stops
 * writing, and leaders come and go.
 *
 * Generated from fixed text pools (seed-history-content.ts) with a fixed random seed, so every run tells the same
 * story. Like the rest of the seed it goes through the real services, so everything is encrypted and checked as
 * real data is. It never writes in the current month, which the hand-written states and the e2e tests own, and
 * it skips any day a hand-written entry already holds (one entry a day, D43).
 *
 * Old content is marked as already seen: announcements read, comments seen by their entry's author, entries read
 * by the class admins (the read audit), as a class that had been reading along would have it. What it leaves
 * open is what a real class leaves open: unanswered homework nobody hid, and drafts.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { addDays, dayOf, dayStart, FALLBACK_TIME_ZONE } from '@diary/shared';
import type { AppContext } from '../context.js';
import { comments, readAudit, users } from '../db/schema.js';
import { createAnnouncement } from './diary/announcements/announcements.js';
import { markRead } from './diary/announcements/common.js';
import { createReply } from './diary/announcements/replies.js';
import { addOwnComment, saveMyComment } from './diary/comments.js';
import { createDocument, submitDocument } from './diary/documents.js';
import { readEntry } from './diary/entries.js';
import { unpinHomework } from './homework.js';
import { changeAccess } from './sharing.js';
import type { SeededUser } from './seed.js';
import {
  ADMIN_COMMENTS,
  CLASSMATE_COMMENTS,
  GENERIC_QUESTIONS,
  GENERIC_RESPONSES,
  HOMEWORK_TOPICS,
  NOTICES,
  OWN_COMMENTS,
  THANKS,
  THEMES,
  type Lang,
} from './seed-history-content.js';

const HOUR = 3_600_000;
const ZONE = FALLBACK_TIME_ZONE;

/** Terms as [first week, week after the last], counted in weeks before the current month; the last is on now. */
const TERMS: readonly (readonly [number, number])[] = [
  [94, 78],
  [67, 51],
  [40, 24],
  [13, 0],
];

/** When each account joined, in weeks before the current month. Accounts not listed joined today. */
const JOINED: Readonly<Record<string, number>> = {
  'admin.main': 100,
  'admin.backup': 100,
  'leader.voice': 96,
  'leader.departed': 96,
  'student.exleader': 94,
  'student.full': 94,
  'student.shared': 94,
  'student.locked': 94,
  'leader.reviewer': 67,
  'student.daily': 67,
  'leader.english': 40,
  'ta.helper': 40,
  'student.commented': 40,
  'student.vietnamese': 13,
};

type Audience = 'me' | 'leaders' | 'class';

interface Writer {
  /** Languages they write in, with weights. */
  readonly mix: Partial<Record<Lang, number>>;
  /** Entries a week, in term and in the breaks. */
  readonly perWeek: readonly [number, number];
  /** Weights for Only me / Leaders / Class. */
  readonly audience: readonly [number, number, number];
  /** Chance of answering a homework prompt, for the class's students and a TA. */
  readonly homework?: number;
  /** Chance an answer is shared with the class rather than sent to the class admins. */
  readonly shares?: number;
  /** Stopped writing this many weeks before the current month. */
  readonly left?: number;
}

const WRITERS: Readonly<Record<string, Writer>> = {
  'student.full': {
    mix: { en: 0.9, zh: 0.1 },
    perWeek: [2.5, 1],
    audience: [0.3, 0.4, 0.3],
    homework: 0.85,
    shares: 0.2,
  },
  'student.shared': {
    mix: { zh: 0.7, en: 0.3 },
    perWeek: [2, 0.5],
    audience: [0.1, 0.3, 0.6],
    homework: 0.75,
    shares: 0.5,
  },
  'student.locked': {
    mix: { zh: 1 },
    perWeek: [1, 0.3],
    audience: [0.2, 0.8, 0],
    homework: 0.5,
    shares: 0,
    left: 50,
  },
  'student.daily': {
    mix: { zh: 0.6, en: 0.4 },
    perWeek: [3, 2],
    audience: [0.2, 0.5, 0.3],
    homework: 0.8,
    shares: 0.2,
  },
  'student.commented': {
    mix: { en: 1 },
    perWeek: [1.5, 0.5],
    audience: [0.3, 0.6, 0.1],
    homework: 0.6,
    shares: 0.1,
  },
  'student.vietnamese': {
    mix: { vi: 0.8, en: 0.2 },
    perWeek: [2, 2],
    audience: [0.1, 0.5, 0.4],
    homework: 0.9,
    shares: 0.4,
  },
  'ta.helper': {
    mix: { zh: 0.5, en: 0.5 },
    perWeek: [1, 0.5],
    audience: [0.2, 0.4, 0.4],
    homework: 0.1,
    shares: 1,
  },
  'student.exleader': { mix: { zh: 1 }, perWeek: [0.5, 0.2], audience: [0.3, 0, 0.7] },
  'leader.voice': { mix: { en: 1 }, perWeek: [0.4, 0.2], audience: [0.3, 0, 0.7] },
  'leader.english': { mix: { en: 1 }, perWeek: [0.5, 0.2], audience: [0.3, 0, 0.7] },
};

/** Class admins over the history (student.exleader led until the seed demotes them), and the language they comment in. */
const ADMINS: Readonly<Record<string, { lang: 'en' | 'zh'; ta?: true }>> = {
  'leader.voice': { lang: 'en' },
  'leader.departed': { lang: 'en' },
  'student.exleader': { lang: 'zh' },
  'leader.reviewer': { lang: 'zh' },
  'leader.english': { lang: 'en' },
  'ta.helper': { lang: 'zh', ta: true },
};

const p = (...lines: readonly string[]) => lines.map((l) => `<p>${l}</p>`).join('');

/** A small fixed-seed generator (mulberry32), so the history is the same on every run. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export interface HistoryCounts {
  readonly entries: number;
  readonly prompts: number;
  readonly responses: number;
  readonly notices: number;
}

/**
 * Writes the history. `occupied` holds `username|date` for the days hand-written entries already use.
 * Call after the users exist and before anyone is demoted or deleted.
 */
export async function seedHistory(
  ctx: AppContext,
  userNamed: (username: string) => SeededUser,
  occupied: ReadonlySet<string>,
): Promise<HistoryCounts> {
  const rand = generator(20_250_301);
  const chance = (odds: number) => rand() < odds;
  const between = (low: number, high: number) => low + Math.floor(rand() * (high - low + 1));
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(rand() * items.length)];
    if (item === undefined) throw new Error('seed history: empty pool');
    return item;
  };
  const weighted = <K extends string>(weights: readonly (readonly [K, number])[]): K => {
    let r = rand() * weights.reduce((sum, [, w]) => sum + w, 0);
    for (const [key, w] of weights) if ((r -= w) < 0) return key;
    return pick(weights)[0];
  };
  const langOf = (username: string): Lang =>
    weighted(Object.entries(WRITERS[username]?.mix ?? { en: 1 }) as [Lang, number][]);

  const now = ctx.clock().getTime();
  const monthStart = `${dayOf(new Date(now), ZONE).slice(0, 8)}01`;
  // Nothing at or after the current month's start (its first day begins at 04:00).
  const cutoff = dayStart(monthStart, ZONE).getTime() - HOUR;
  const weekDate = (weeks: number) => addDays(monthStart, -7 * weeks);
  /** `hour` o'clock on `date`, 5 to 27 (past midnight is still that day until 04:00). */
  const at = (date: string, hour: number) => dayStart(date, ZONE).getTime() + (hour - 4) * HOUR;
  const dateOf = (time: number) => dayOf(new Date(time), ZONE);
  const ctxAt = (time: number): AppContext => ({ ...ctx, clock: () => new Date(time) });
  const joinedOn = (username: string) => weekDate(JOINED[username] ?? 0);
  const inTerm = (date: string) =>
    TERMS.some(([from, to]) => date >= weekDate(from) && date < weekDate(to));
  const activeAdmins = (date: string, options: { tas: boolean }) =>
    Object.keys(ADMINS).filter(
      (name) => joinedOn(name) <= date && (options.tas || !ADMINS[name]?.ta),
    );
  const students = Object.keys(WRITERS).filter((name) => WRITERS[name]?.homework !== undefined);
  const activeStudents = (date: string) =>
    students.filter((name) => {
      const w = WRITERS[name];
      return (
        !ADMINS[name] &&
        joinedOn(name) <= date &&
        (w?.left === undefined || date < weekDate(w.left))
      );
    });

  // People joined when the story says, so unread and "since you joined" mean what they would.
  for (const [username, weeks] of Object.entries(JOINED)) {
    await ctx.db
      .update(users)
      .set({ createdAt: new Date(at(weekDate(weeks), 9)) })
      .where(eq(users.id, userNamed(username).id));
  }

  /** Submitted entries and responses, for the read audit: who wrote it, when, and whether the class reads it. */
  const sent: { id: string; owner: string; at: number; shared: boolean }[] = [];
  const announcementsWritten: { id: string; published: number; last: number }[] = [];
  const counts = { entries: 0, prompts: 0, responses: 0, notices: 0 };

  /** Comments by others on a sent entry, and sometimes the author's own after them. */
  async function commentsOn(
    id: string,
    owner: string,
    from: number,
    shared: boolean,
    odds: { leader: number; classmate: number },
  ): Promise<void> {
    const date = dateOf(from);
    const writers = new Set<string>();
    const leaders = activeAdmins(date, { tas: false }).filter((n) => n !== owner);
    if (leaders.length > 0 && chance(odds.leader)) writers.add(pick(leaders));
    if (leaders.length > 1 && chance(odds.leader / 5)) writers.add(pick(leaders));
    if (shared) {
      if (joinedOn('ta.helper') <= date && owner !== 'ta.helper' && chance(0.15)) {
        writers.add('ta.helper');
      }
      const classmates = activeStudents(date).filter((n) => n !== owner);
      if (classmates.length > 0 && chance(odds.classmate)) writers.add(pick(classmates));
      if (classmates.length > 0 && chance(odds.classmate / 3)) writers.add(pick(classmates));
    }
    let last = 0;
    let time = from;
    for (const writer of writers) {
      time += between(3, 40) * HOUR;
      if (time >= cutoff) break;
      const admin = ADMINS[writer];
      const body = admin
        ? pick(ADMIN_COMMENTS[admin.lang])
        : pick(CLASSMATE_COMMENTS[langOf(writer)]);
      await saveMyComment(ctxAt(time), userNamed(writer), id, {
        body: p(body),
        state: 'submitted',
      });
      last = time;
    }
    if (last > 0 && chance(0.25)) {
      const reply = last + between(2, 30) * HOUR;
      if (reply < cutoff) {
        await addOwnComment(ctxAt(reply), userNamed(owner), id, {
          body: p(pick(OWN_COMMENTS[langOf(owner)])),
          state: 'submitted',
        });
      }
    }
  }

  // Diary and Class entries, day by day for each writer.
  for (const [username, writer] of Object.entries(WRITERS)) {
    const owner = userNamed(username);
    const leads = Boolean(ADMINS[username]) && !ADMINS[username]?.ta;
    const last = writer.left === undefined ? monthStart : weekDate(writer.left);
    for (let date = joinedOn(username); date < last; date = addDays(date, 1)) {
      const rate = inTerm(date) ? writer.perWeek[0] : writer.perWeek[1];
      if (!chance(rate / 7) || occupied.has(`${username}|${date}`)) continue;
      const lang = langOf(username);
      const theme = pick(THEMES[lang]);
      const lines = [...theme.lines].sort(() => rand() - 0.5).slice(0, between(2, 3));
      const title = pick(theme.titles);
      const audience = weighted<Audience>([
        ['me', writer.audience[0]],
        ['leaders', writer.audience[1]],
        ['class', writer.audience[2]],
      ]);
      // Students sometimes write straight in Class (D43); leaders share from their Diary.
      const origin = audience === 'class' && !leads && chance(0.25) ? 'class' : 'diary';
      const written = at(date, between(6, 23));
      const { document } = await createDocument(ctxAt(written), owner.id, {
        title,
        body: p(...lines),
        origin,
      });
      counts.entries += 1;
      if (audience === 'me') continue;
      const submitted = written + 10 * 60_000;
      await submitDocument(ctxAt(submitted), owner.id, document.id, { title, body: p(...lines) });
      if (audience === 'class' && origin === 'diary') {
        await changeAccess(ctxAt(submitted), owner, document.id, {
          kind: 'share',
          scope: 'course',
        });
      }
      let lastSent = submitted;
      // Now and then an update (更新) the next day, so history versions are spread through the years.
      const extra = theme.lines.find((l) => !lines.includes(l));
      if (extra && chance(0.06) && submitted + 26 * HOUR < cutoff) {
        lastSent = submitted + between(14, 26) * HOUR;
        await submitDocument(ctxAt(lastSent), owner.id, document.id, {
          title,
          body: p(...lines, extra),
        });
      }
      sent.push({ id: document.id, owner: username, at: lastSent, shared: audience === 'class' });
      await commentsOn(document.id, username, lastSent, audience === 'class', {
        leader: audience === 'leaders' ? 0.6 : 0.4,
        classmate: 0.3,
      });
    }
  }

  /** Posts a published announcement and returns its id. */
  async function announce(
    author: string,
    time: number,
    content: {
      title: string;
      body: readonly string[];
      kind: 'notice' | 'homework';
      dueOn: string | null;
    },
  ): Promise<string> {
    const { announcement } = await createAnnouncement(ctxAt(time), userNamed(author), {
      title: content.title,
      body: p(...content.body),
      state: 'published',
      // A notice pinned in the past would still be pinned now; homework stays pinned only until it's due.
      pinned: content.kind === 'homework' && content.dueOn !== null && chance(0.7),
      kind: content.kind,
      dueOn: content.dueOn,
    });
    announcementsWritten.push({ id: announcement.id, published: time, last: time });
    return announcement.id;
  }

  /** A reply under an announcement, if it falls before the current month. */
  async function reply(id: string, author: string, time: number, text: string): Promise<boolean> {
    if (time >= cutoff) return false;
    await createReply(ctxAt(time), userNamed(author), id, text);
    const written = announcementsWritten.find((a) => a.id === id);
    if (written) written.last = Math.max(written.last, time);
    return true;
  }

  /** A question from a student and a class admin's answer a few hours later. */
  async function question(
    id: string,
    author: string,
    asker: string,
    asked: number,
    [q, a]: readonly [string, string],
  ): Promise<void> {
    if (!(await reply(id, asker, asked, q))) return;
    const date = dateOf(asked);
    const others = activeAdmins(date, { tas: true }).filter((n) => n !== author);
    const answerer = others.length > 0 && chance(0.3) ? pick(others) : author;
    await reply(id, answerer, asked + between(1, 10) * HOUR, a);
  }

  const formatDate = (date: string, lang: 'en' | 'zh') => {
    const [, m, d] = date.split('-').map(Number) as [number, number, number];
    if (lang === 'zh') return `${m}月${d}日`;
    const month = new Date(Date.UTC(2000, m - 1, 1)).toLocaleString('en', {
      month: 'long',
      timeZone: 'UTC',
    });
    return `${d} ${month}`;
  };

  let topicIndex = 0;
  for (const [from, to] of TERMS) {
    const start = weekDate(from);
    const weeks = from - to;
    const current = to === 0;
    const admins = activeAdmins(start, { tas: true });

    // Notices: the current term's welcome is the hand-written schedule, and it hasn't ended yet.
    for (const notice of NOTICES) {
      if (current && (notice.key === 'welcome' || notice.key === 'thanks')) continue;
      const week = notice.key === 'thanks' ? weeks - 1 : notice.week;
      const date = addDays(start, 7 * week - (notice.key === 'welcome' ? 2 : 0));
      const time = at(date, between(9, 21));
      if (time >= cutoff) continue;
      const author = pick(admins);
      const lang = ADMINS[author]?.lang ?? 'en';
      const when = formatDate(addDays(date, 5), lang);
      const fill = (s: string) => s.replaceAll('{date}', when);
      const text = notice[lang];
      const id = await announce(author, time, {
        title: fill(text.title),
        body: text.body.map(fill),
        kind: 'notice',
        dueOn: null,
      });
      counts.notices += 1;
      const readers = activeStudents(date);
      if (notice.question && readers.length > 0 && chance(0.6)) {
        const asker = pick(readers);
        const pair = notice.question[langOf(asker) === 'zh' ? 'zh' : 'en'];
        await question(id, author, asker, time + between(2, 30) * HOUR, pair);
      }
      for (const student of readers) {
        if (!chance(notice.key === 'thanks' ? 0.5 : 0.2)) continue;
        await reply(id, student, time + between(1, 72) * HOUR, pick(THANKS[langOf(student)]));
      }
    }

    // Homework every second week.
    for (let week = 1; week < weeks; week += 2) {
      const date = addDays(start, 7 * week + 1);
      const time = at(date, between(8, 20));
      // Leave the last fortnight before this month to the hand-written prompts.
      if (time >= cutoff - 14 * 24 * HOUR) break;
      const topic = HOMEWORK_TOPICS[topicIndex++ % HOMEWORK_TOPICS.length];
      if (!topic) throw new Error('seed history: no homework topics');
      const author = pick(admins);
      const dueOn = chance(0.8) ? addDays(date, 7) : null;
      const id = await announce(author, time, {
        title: topic.title,
        body: topic.body,
        kind: 'homework',
        dueOn,
      });
      counts.prompts += 1;
      const used = new Set<string>();
      const textIn = (lang: Lang): string => {
        const own = lang === 'en' ? topic.en : [topic[lang]];
        const fresh = own.find((t) => !used.has(t)) ?? pick(GENERIC_RESPONSES[lang]);
        used.add(fresh);
        return fresh;
      };

      const answering = [
        ...activeStudents(date),
        ...(joinedOn('ta.helper') <= date ? ['ta.helper'] : []),
      ];
      for (const student of answering.filter((n) => n !== author)) {
        const writer = WRITERS[student];
        if (!writer) continue;
        const late = chance(0.15);
        const answered = at(addDays(date, late ? between(8, 16) : between(0, 6)), between(7, 22));
        if (!chance(writer.homework ?? 0) || answered >= cutoff) {
          // Some leave it in To do; others hide it once they know they won't write it.
          const hidden = at(addDays(date, 10), 20);
          if (student !== 'ta.helper' && chance(0.35) && hidden < cutoff) {
            await unpinHomework(ctxAt(hidden), userNamed(student).id, id);
          }
          continue;
        }
        const owner = userNamed(student);
        const text = textIn(langOf(student));
        const { document } = await createDocument(ctxAt(answered), owner.id, {
          title: topic.title,
          body: p(text),
          homeworkId: id,
        });
        counts.responses += 1;
        // A response started and never sent: it stays in To do with its draft.
        if (chance(0.04)) continue;
        const sentAt = answered + 15 * 60_000;
        await submitDocument(ctxAt(sentAt), owner.id, document.id, {
          title: topic.title,
          body: p(text),
        });
        const shared = chance(writer.shares ?? 0);
        if (shared) {
          await changeAccess(ctxAt(sentAt), owner, document.id, { kind: 'share', scope: 'course' });
        }
        const reviewers = activeAdmins(dateOf(sentAt), { tas: true }).filter((n) => n !== student);
        const reviewed = sentAt + between(6, 96) * HOUR;
        // Not yet reviewed: no class admin has opened it, so it stays unread for them.
        if (reviewers.length === 0 || !chance(0.9) || reviewed >= cutoff) continue;
        // Opening it is what reviews it (D41); responses take no comments (D48).
        sent.push({ id: document.id, owner: student, at: sentAt, shared });
        const admin = userNamed(pick(reviewers));
        await readEntry(ctxAt(reviewed), { ...admin, username: admin.username }, document.id);
        if (chance(0.05)) {
          const revised = reviewed + between(20, 60) * HOUR;
          if (revised < cutoff) {
            await submitDocument(ctxAt(revised), owner.id, document.id, {
              title: topic.title,
              body: p(text, pick(GENERIC_RESPONSES[langOf(student)])),
            });
          }
        }
      }

      const readers = activeStudents(date).filter((n) => n !== author);
      if (topic.question && readers.length > 0 && chance(0.7)) {
        await question(id, author, pick(readers), time + between(2, 48) * HOUR, topic.question);
      }
      if (readers.length > 0 && chance(0.35)) {
        const asker = pick(readers);
        await question(
          id,
          author,
          asker,
          time + between(3, 60) * HOUR,
          pick(GENERIC_QUESTIONS[langOf(asker)]),
        );
      }
    }
  }

  // What a class reading along would have seen by now.
  const everyone = Object.keys(JOINED).filter((n) => !n.startsWith('admin.'));
  for (const a of announcementsWritten) {
    const date = dateOf(a.published);
    for (const username of everyone.filter((n) => joinedOn(n) <= date)) {
      const read = Math.min(a.last + between(1, 48) * HOUR, cutoff);
      await markRead(ctx.db, a.id, userNamed(username).id, new Date(read));
    }
  }
  const audits = sent.flatMap((doc) => {
    const date = dateOf(doc.at);
    return activeAdmins(date, { tas: doc.shared })
      .filter((n) => n !== doc.owner)
      .flatMap((leader) => {
        const read = doc.at + between(2, 72) * HOUR;
        if (read >= cutoff) return [];
        const user = userNamed(leader);
        return [
          {
            id: randomUUID(),
            leaderId: user.id,
            leaderUsername: user.username,
            documentId: doc.id,
            readAt: new Date(read),
          },
        ];
      });
  });
  for (let i = 0; i < audits.length; i += 500) {
    await ctx.db.insert(readAudit).values(audits.slice(i, i + 500));
  }
  const ids = sent.map((d) => d.id);
  for (let i = 0; i < ids.length; i += 500) {
    await ctx.db
      .update(comments)
      .set({
        seenByOwnerAt: sql`least(${comments.submittedAt} + interval '20 hours', ${new Date(cutoff)})`,
      })
      .where(
        and(
          inArray(comments.documentId, ids.slice(i, i + 500)),
          isNull(comments.seenByOwnerAt),
          eq(comments.state, 'submitted'),
        ),
      );
  }
  return counts;
}
