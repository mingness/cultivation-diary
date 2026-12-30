/**
 * Fetches what a download holds and builds the Word file on this device (D63). Straight from the API rather than
 * through the query cache, which would keep other people's writing in memory and count it as opened.
 */
import {
  inListOrder,
  type DownloadAnnouncement,
  type DownloadEntry,
  type DownloadList,
} from '@diary/shared';
import { api, ApiError } from '../../api/client.js';
import type { I18n } from '../../i18n/index.js';
import type { Lang } from '../../i18n/messages.js';
import { formatDiaryDate, formatLongDateTime } from '../../lib/dates.js';
import { DOCX_TYPE, docxParts, type DocxPhoto, type DocxSection } from '../../lib/docx.js';
import { shouldRetry } from '../../lib/query.js';

export interface DownloadRequest {
  /** The list to fetch, e.g. `/api/downloads/mine?month=2026-12`. */
  list: string;
  /** My own diary: with changes not published yet, and without my name on every entry. */
  own: boolean;
  title: string;
  subtitle: string;
}

/** At once: quick enough for a year of entries, and gentle on the server. */
const AT_ONCE = 4;

/** Word's own codes: it knows no `zh-Hant-TW`. */
const WORD_LANG: Record<Lang, string> = {
  'zh-Hant': 'zh-TW',
  'zh-Hans': 'zh-CN',
  en: 'en-GB',
  vi: 'vi-VN',
};

async function get<T>(path: string): Promise<T> {
  for (let failures = 0; ; failures++) {
    try {
      return await api<T>('GET', path);
    } catch (error) {
      if (!shouldRetry(failures, error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** failures));
    }
  }
}

/** An embedded photo as Word can show it: JPEG and PNG as they are, WebP as JPEG. */
async function photoFrom(dataUrl: string): Promise<DocxPhoto | null> {
  const match = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    const data = Uint8Array.from(atob(match[2] ?? ''), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: `image/${match[1]}` }));
    const { width, height } = bitmap;
    if (match[1] !== 'webp') {
      bitmap.close();
      return { data, type: match[1] as 'jpeg' | 'png', width, height };
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    return blob && { data: new Uint8Array(await blob.arrayBuffer()), type: 'jpeg', width, height };
  } catch {
    // One photo that can't be decoded shouldn't cost the rest of the file.
    return null;
  }
}

/** A comment's or reply's writer as the entry's page names them: "Leader …", "TA …" or, for a deleted account, "… (Former)". */
function writer(
  comment: { authorName: string | null; authorFormer: boolean; leader: boolean; authorTa: boolean },
  { t }: I18n,
): string {
  const name = comment.authorName ?? '';
  if (comment.authorFormer) return `${name} (${t('person.former')})`.trim();
  if (comment.leader) return t('entry.leader', { name });
  return comment.authorTa ? t('entry.ta', { name }) : name;
}

function entrySection(entry: DownloadEntry, own: boolean, i18n: I18n): DocxSection {
  const { t, lang } = i18n;
  const n = entry.comments.length;
  const practices = inListOrder(entry.practices);
  return {
    title: entry.title || t('entry.untitled'),
    details: [
      [formatLongDateTime(entry.at, lang), own ? null : entry.authorName]
        .filter(Boolean)
        .join(' · '),
      entry.homework && `${t('class.typeHomework')} · ${entry.homework.title}`,
      practices.length > 0 &&
        `${t('practice.label')} · ${practices.map((p) => t(`practice.${p}`)).join(', ')}`,
      entry.voiceNotes > 0 && t('download.voiceNotes', { n: entry.voiceNotes }),
    ].filter((line) => typeof line === 'string'),
    html: entry.body,
    ...(n > 0 && {
      comments: {
        heading: t(n === 1 ? 'chip.comment' : 'chip.comments', { n }),
        items: entry.comments.map((c) => ({
          detail: `${formatLongDateTime(c.submittedAt, lang)} · ${writer({ ...c, leader: c.authorColour !== null }, i18n)}`,
          html: c.body,
        })),
      },
    }),
  };
}

/** A reply is plain text: made into the rich text the file is built from. */
const replyHtml = (text: string) =>
  `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br />')}</p>`;

function announcementSection(a: DownloadAnnouncement, i18n: I18n): DocxSection {
  const { t, lang } = i18n;
  const kind = t(a.kind === 'homework' ? 'class.typeHomework' : 'download.announcement');
  return {
    title: a.title,
    details: [
      [formatLongDateTime(a.at, lang), a.authorName, kind].filter(Boolean).join(' · '),
      ...(a.dueOn ? [t('homework.due', { date: formatDiaryDate(a.dueOn, lang) })] : []),
    ],
    html: a.body,
    ...(a.replies.length > 0 && {
      comments: {
        heading: t(a.replies.length === 1 ? 'reply.one' : 'reply.many', { n: a.replies.length }),
        items: a.replies.map((r) => ({
          detail: `${formatLongDateTime(r.createdAt, lang)} · ${writer(
            {
              authorName: r.authorName,
              authorFormer: r.authorFormer,
              leader: r.authorAdmin === 'leader',
              authorTa: r.authorAdmin === 'ta',
            },
            i18n,
          )}`,
          html: replyHtml(r.body),
        })),
      },
    }),
  };
}

/**
 * The file and how many items it holds; null when nothing matches. An item deleted or taken back since the list was
 * made is left out. Any other failure fails the whole download: a file with silent gaps is worse than none.
 */
export async function buildDownload(
  request: DownloadRequest,
  i18n: I18n,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<{ file: Blob; count: number } | null> {
  const { items } = await get<DownloadList>(request.list);
  const sections: (DocxSection | null)[] = items.map(() => null);
  let next = 0;
  let done = 0;
  onProgress(0, items.length);
  async function work(): Promise<void> {
    while (next < items.length) {
      signal.throwIfAborted();
      const at = next++;
      const item = items[at];
      if (!item) return;
      try {
        sections[at] =
          item.kind === 'entry'
            ? entrySection(
                await get(`/api/downloads/entries/${item.id}?own=${request.own}`),
                request.own,
                i18n,
              )
            : announcementSection(await get(`/api/downloads/announcements/${item.id}`), i18n);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
      }
      onProgress(++done, items.length);
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  signal.throwIfAborted();
  const found = sections.filter((s) => s !== null);
  if (found.length === 0) return null;
  const parts = await docxParts({
    title: request.title,
    subtitle: request.subtitle,
    lang: WORD_LANG[i18n.lang],
    sections: found,
    photo: photoFrom,
  });
  signal.throwIfAborted();
  return { file: new Blob(parts, { type: DOCX_TYPE }), count: found.length };
}

/** A file name every system takes. */
export function fileName(request: Pick<DownloadRequest, 'title' | 'subtitle'>): string {
  const name = `${request.title} - ${request.subtitle}`
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${[...name].slice(0, 100).join('')}.docx`;
}

/** Hands the file to the browser's downloads. */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: Safari reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
