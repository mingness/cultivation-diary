/**
 * Builds a Word file from entries (D63). The rich text is the sanitiser's allowlist and nothing more
 * (server/src/domain/diary/sanitize.ts): paragraphs, three headings, bold, underline, fonts, sizes, line breaks and
 * photos. A tag added there needs a line here; one this doesn't know is left out and its text kept.
 */
import { fontKeyOf, type FontKey } from '../screens/diary/schema.js';
import { zipParts, type ZipFile } from './zip.js';

/** A photo ready for Word, which can't be relied on to show WebP. */
export interface DocxPhoto {
  data: Uint8Array<ArrayBuffer>;
  type: 'jpeg' | 'png';
  width: number;
  height: number;
}

export interface DocxSection {
  title: string;
  /** Small grey lines under the title: when, who, practices. */
  details: readonly string[];
  /** Sanitised rich text. */
  html: string;
  /** What others wrote under it, below a heading of its own. */
  comments?: { heading: string; items: readonly { detail: string; html: string }[] };
}

export interface DocxInput {
  title: string;
  /** Under the title: which filters it holds. */
  subtitle: string;
  /** BCP 47, so Word checks spelling and picks characters for the right language. */
  lang: string;
  sections: readonly DocxSection[];
  /** Decodes an embedded photo; null leaves it out. */
  photo: (dataUrl: string) => Promise<DocxPhoto | null>;
}

/** Text safe in XML: control characters aren't allowed in it at all, even escaped. */
const xml = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };
const decode = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()] ?? all;
    const point = dec ? Number(dec) : parseInt(String(hex), 16);
    return point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });

/** Fonts that come with Word on Windows and Mac; elsewhere it picks the nearest. */
const WORD_FONTS: Record<FontKey, { latin: string; chinese: string }> = {
  serif: { latin: 'Times New Roman', chinese: 'PMingLiU' },
  sans: { latin: 'Arial', chinese: 'Microsoft JhengHei' },
  kai: { latin: 'Times New Roman', chinese: 'DFKai-SB' },
};
const fontXml = (key: FontKey) => {
  const { latin, chinese } = WORD_FONTS[key];
  return `<w:rFonts w:ascii="${latin}" w:hAnsi="${latin}" w:cs="${latin}" w:eastAsia="${chinese}"/>`;
};

/** Normal text, in Word's half points. */
const BASE = 24;

/** A stored `font-size` in half points; null if it isn't one the sanitiser allows. */
function halfPoints(size: string | undefined): number | null {
  const match = /^([\d.]+)(px|pt|em|rem|%)$/.exec(size?.trim() ?? '');
  if (!match) return null;
  const n = Number(match[1]);
  const scale = { px: 1.5, pt: 2, em: BASE, rem: BASE, '%': BASE / 100 }[match[2] as 'px'];
  return Math.max(2, Math.round(n * scale));
}

interface Look {
  tag: string;
  bold?: boolean;
  underline?: boolean;
  font?: FontKey | null;
  size?: number | null;
}

function lookOf(tag: string, attributes: string): Look {
  if (tag === 'b' || tag === 'strong') return { tag, bold: true };
  if (tag === 'u') return { tag, underline: true };
  const style = decode(/style="([^"]*)"/.exec(attributes)?.[1] ?? '');
  return {
    tag,
    font: fontKeyOf(/font-family:\s*([^;]+)/.exec(style)?.[1]),
    size: halfPoints(/font-size:\s*([^;]+)/.exec(style)?.[1]),
  };
}

/** The order of the elements is Word's, which refuses some files without it. */
function runXml(content: string, looks: readonly Look[]): string {
  const font = looks.findLast((l) => l.font)?.font;
  const size = looks.findLast((l) => l.size)?.size;
  const props = [
    font ? fontXml(font) : '',
    looks.some((l) => l.bold) ? '<w:b/>' : '',
    size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : '',
    looks.some((l) => l.underline) ? '<w:u w:val="single"/>' : '',
  ].join('');
  return `<w:r>${props && `<w:rPr>${props}</w:rPr>`}${content}</w:r>`;
}

const textXml = (text: string) => `<w:t xml:space="preserve">${xml(text)}</w:t>`;

const paragraph = (runs: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${runs}</w:p>`;
const line = (text: string, style: string) => paragraph(runXml(textXml(text), []), style);

/** English Metric Units: 914,400 to the inch. A photo fits the text's width and about half a page. */
const EMU_PER_PIXEL = 9525;
const MAX_WIDTH = 5_486_400;
const MAX_HEIGHT = 4_572_000;

class Photos {
  readonly files: { name: string; photo: DocxPhoto }[] = [];

  add(photo: DocxPhoto): string {
    const n = this.files.length + 1;
    this.files.push({ name: `photo${n}.${photo.type}`, photo });
    const [width, height] = [photo.width * EMU_PER_PIXEL, photo.height * EMU_PER_PIXEL];
    const fit = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height);
    const size = `cx="${Math.round(width * fit)}" cy="${Math.round(height * fit)}"`;
    const named = `id="${n}" name="Photo ${n}"`;
    return (
      `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr ${named}/>` +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
      `<pic:nvPicPr><pic:cNvPr ${named}/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="photo${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm>` +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'
    );
  }
}

/** Sanitised rich text as Word paragraphs. Its headings go one level down, under the entry's own title. */
async function bodyXml(html: string, photos: Photos, photo: DocxInput['photo']): Promise<string[]> {
  const out: string[] = [];
  let runs = '';
  let style: string | undefined;
  const looks: Look[] = [];
  const flush = (always: boolean) => {
    if (runs || always) out.push(paragraph(runs, style));
    runs = '';
  };
  for (const [, closing, name, attributes = '', text] of html.matchAll(
    /<(\/?)([a-z][a-z0-9]*)((?:[^>"]|"[^"]*")*)>|([^<]+)/gi,
  )) {
    if (text !== undefined) {
      if (text.trim() || runs) runs += runXml(textXml(decode(text)), looks);
      continue;
    }
    const tag = name?.toLowerCase() ?? '';
    if (/^(p|h[1-3])$/.test(tag)) {
      // An empty paragraph is a blank line its writer left.
      flush(Boolean(closing));
      style = closing || tag === 'p' ? undefined : `Heading${Number(tag[1]) + 1}`;
    } else if (tag === 'br') {
      runs += runXml('<w:br/>', looks);
    } else if (tag === 'img') {
      const src = /src="([^"]*)"/.exec(attributes)?.[1];
      const found = src ? await photo(src) : null;
      if (found) {
        flush(false);
        out.push(paragraph(runXml(photos.add(found), [])));
      }
    } else if (closing) {
      const at = looks.findLastIndex((l) => l.tag === tag);
      if (at >= 0) looks.splice(at, 1);
    } else {
      looks.push(lookOf(tag, attributes));
    }
  }
  flush(false);
  return out;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
export const DOCX_TYPE = `${WORD_TYPE.replace('.wordprocessingml', '')}.wordprocessingml.document`;

function stylesXml(lang: string): string {
  const heading = (level: number, size: number, before: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/>` +
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  const small = (id: string, after: number) =>
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/>` +
    `<w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:after="${after}"/></w:pPr>` +
    '<w:rPr><w:color w:val="595959"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>';
  return (
    `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${fontXml('serif')}` +
    `<w:sz w:val="${BASE}"/><w:szCs w:val="${BASE}"/><w:lang w:val="${lang}" w:eastAsia="${lang}"/>` +
    '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/>' +
    '</w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/><w:szCs w:val="44"/></w:rPr></w:style>' +
    heading(1, 32, 480) +
    heading(2, 30, 200) +
    heading(3, 27, 200) +
    heading(4, 25, 200) +
    small('Details', 60) +
    '</w:styles>'
  );
}

/** The Word file's parts, for a Blob of type `DOCX_TYPE`. */
export async function docxParts(input: DocxInput): Promise<Uint8Array<ArrayBuffer>[]> {
  const photos = new Photos();
  const content = [line(input.title, 'Title'), line(input.subtitle, 'Details')];
  for (const section of input.sections) {
    content.push(line(section.title, 'Heading1'));
    for (const detail of section.details) content.push(line(detail, 'Details'));
    content.push(...(await bodyXml(section.html, photos, input.photo)));
    if (section.comments) {
      content.push(line(section.comments.heading, 'Heading2'));
      for (const { detail, html } of section.comments.items) {
        content.push(line(detail, 'Details'), ...(await bodyXml(html, photos, input.photo)));
      }
    }
  }
  const relation = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;
  const relations = (inner: string) =>
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${inner}</Relationships>`;
  const text = (name: string, value: string): ZipFile => ({
    name,
    data: new TextEncoder().encode(value),
  });
  return zipParts([
    text(
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="${PACKAGE}/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>' +
        `<Override PartName="/word/document.xml" ContentType="${WORD_TYPE}.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="${WORD_TYPE}.styles+xml"/></Types>`,
    ),
    text('_rels/.rels', relations(relation('doc', 'officeDocument', 'word/document.xml'))),
    text(
      'word/document.xml',
      `${HEAD}<w:document ${W} xmlns:r="${OFFICE}" xmlns:wp="${DRAWING}/wordprocessingDrawing" ` +
        `xmlns:a="${DRAWING}/main" xmlns:pic="${DRAWING}/picture"><w:body>${content.join('')}` +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" ' +
        'w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
    ),
    text('word/styles.xml', stylesXml(input.lang)),
    text(
      'word/_rels/document.xml.rels',
      relations(
        relation('styles', 'styles', 'styles.xml') +
          photos.files
            .map((f, i) => relation(`photo${i + 1}`, 'image', `media/${f.name}`))
            .join(''),
      ),
    ),
    ...photos.files.map((f) => ({ name: `word/media/${f.name}`, data: f.photo.data })),
  ]);
}
