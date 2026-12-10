/**
 * Pieces shared by the diary editor and the leader's comment editor (spec §5.2: one editor for both): the
 * formatting toolbar, what it shows for the current selection, and inserting a photo.
 */
import { ENTRY_LIMITS } from '@diary/shared';
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { NodeSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { useT } from '../../i18n/index.js';
import { formatBytes, PhotoError, preparePhoto } from '../../lib/images.js';
import { Button } from '../../components/Button.js';
import { Icon } from '../../components/Icon.js';
import type { NoticeKind } from '../../components/Notice.js';
import { FONTS, fontKeyOf, SIZES, sizeKeyOf, type FontKey, type SizeKey } from './schema.js';
import styles from './EditorScreen.module.css';

export interface ToolbarState {
  bold: boolean;
  underline: boolean;
  block: 'p' | 'h1' | 'h2' | 'h3';
  font: FontKey | 'default';
  size: SizeKey;
}

/** The toolbar's view of the current selection; for `useEditorState` selectors. */
export function readToolbarState(editor: Editor): ToolbarState {
  const style = editor.getAttributes('textStyle') as { fontFamily?: string; fontSize?: string };
  const level = ([1, 2, 3] as const).find((l) => editor.isActive('heading', { level: l }));
  return {
    bold: editor.isActive('bold'),
    underline: editor.isActive('underline'),
    block: level ? (`h${level}` as const) : 'p',
    font: fontKeyOf(style.fontFamily) ?? 'default',
    size: sizeKeyOf(style.fontSize),
  };
}

export interface EditorMessage {
  kind: NoticeKind;
  text: string;
  requestId?: string | null;
}

/**
 * A hidden file input and the steps after it: prepare the photo (ARCHITECTURE §8.3), insert it after the
 * selection, and report what was done through `onMessage`.
 */
/**
 * Puts the cursor on the line after a photo just inserted. Inserting leaves the photo selected, so the next
 * key typed would replace it, and a photo at the end had no line after it to write on: use the text that
 * follows, or start a new empty line.
 */
export function writeOnAfterPhoto(editor: Editor): void {
  const { selection, doc } = editor.state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'image') return;
  const after = selection.to;
  if (doc.nodeAt(after)?.isTextblock)
    editor
      .chain()
      .setTextSelection(after + 1)
      .run();
  else editor.chain().insertContentAt(after, { type: 'paragraph' }).run();
}

export function usePhotoInsert(editor: Editor | null, onMessage: (m: EditorMessage) => void) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function add(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !editor) return;
    setBusy(true);
    onMessage({ kind: 'info', text: t('editor.imageWorking') });
    try {
      const photo = await preparePhoto(file);
      // After the selection: right after inserting, the previous photo is selected and would be replaced.
      editor
        .chain()
        .focus()
        .insertContentAt(editor.state.selection.to, {
          type: 'image',
          attrs: { src: photo.dataUrl, alt: '' },
        })
        .run();
      writeOnAfterPhoto(editor);
      const shrunk =
        photo.result.width !== photo.original.width || photo.result.bytes < photo.original.bytes;
      onMessage({
        kind: 'info',
        text: shrunk
          ? t('editor.imageShrunk', {
              from: `${photo.original.width}×${photo.original.height} (${formatBytes(photo.original.bytes)})`,
              to: `${photo.result.width}×${photo.result.height} (${formatBytes(photo.result.bytes)})`,
            })
          : t('editor.imageStripped'),
      });
    } catch (error) {
      const tooLarge = error instanceof PhotoError && error.reason === 'tooLarge';
      onMessage({
        kind: 'warning',
        text: t(tooLarge ? 'editor.imageTooLarge' : 'editor.imageUnreadable'),
      });
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    choose: () => input.current?.click(),
    input: <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void add(e)} />,
  };
}

/**
 * The formatting toolbar; `compact` (comments) keeps bold, underline and photos only. Once a photo is in, "1/2"
 * beside the photo button shows the limit before it is reached (ARCHITECTURE §8.3).
 */
export function Toolbar({
  editor,
  state,
  images = 0,
  photoBusy = false,
  onPhoto,
  compact = false,
}: {
  editor: Editor;
  state: ToolbarState;
  /** Photos in the document now. */
  images?: number;
  photoBusy?: boolean;
  /** Inserts a photo; without it there is no photo button (comments hold no photos, D44). */
  onPhoto?: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const chain = () => editor.chain().focus();
  // Buttons that don't take focus on press, so the caret stays in the text and typing carries on at once.
  const keepEditorFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  return (
    <div className={styles.toolbar} role="toolbar" aria-label={t('editor.toolbar')}>
      {!compact && (
        <>
          <span className={styles.tool}>
            <select
              aria-label={t('editor.font')}
              value={state.font}
              onChange={(e) => {
                const key = e.target.value as FontKey | 'default';
                if (key === 'default') chain().unsetFontFamily().run();
                else chain().setFontFamily(FONTS[key]).run();
              }}
            >
              <option value="default">
                {t('editor.font')}：{t('editor.fontDefault')}
              </option>
              <option value="serif">{t('editor.fontSerif')}</option>
              <option value="sans">{t('editor.fontSans')}</option>
              <option value="kai">{t('editor.fontKai')}</option>
            </select>
          </span>
          <span className={styles.tool}>
            <select
              aria-label={t('editor.style')}
              value={state.block}
              onChange={(e) => {
                const value = e.target.value;
                if (value === 'p') chain().setParagraph().run();
                else
                  chain()
                    .setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 })
                    .run();
              }}
            >
              <option value="p">{t('editor.styleP')}</option>
              <option value="h1">{t('editor.styleH1')}</option>
              <option value="h2">{t('editor.styleH2')}</option>
              <option value="h3">{t('editor.styleH3')}</option>
            </select>
          </span>
          <span className={styles.tool}>
            <select
              aria-label={t('editor.size')}
              value={state.size}
              onChange={(e) => {
                const key = e.target.value as SizeKey;
                if (key === 'normal') chain().unsetFontSize().run();
                else chain().setFontSize(SIZES[key]).run();
              }}
            >
              <option value="small">{t('editor.sizeSmall')}</option>
              <option value="normal">
                {t('editor.size')}：{t('editor.sizeNormal')}
              </option>
              <option value="large">{t('editor.sizeLarge')}</option>
              <option value="xlarge">{t('editor.sizeXLarge')}</option>
            </select>
          </span>
        </>
      )}
      <Button
        small
        variant={state.bold ? 'secondary' : 'quiet'}
        aria-pressed={state.bold}
        aria-label={t('editor.bold')}
        onMouseDown={keepEditorFocus}
        onClick={() => chain().toggleBold().run()}
      >
        <b aria-hidden="true">B</b>
      </Button>
      <Button
        small
        variant={state.underline ? 'secondary' : 'quiet'}
        aria-pressed={state.underline}
        aria-label={t('editor.underline')}
        onMouseDown={keepEditorFocus}
        onClick={() => chain().toggleUnderline().run()}
      >
        <u aria-hidden="true">U</u>
      </Button>
      {onPhoto && (
        <Button
          small
          variant="quiet"
          disabled={images >= ENTRY_LIMITS.images || photoBusy}
          onClick={onPhoto}
        >
          <Icon name="image" />
          {t('editor.image')}
        </Button>
      )}
      {onPhoto && images > 0 && (
        <span className={styles.photoCount}>
          <span aria-hidden="true">
            {images}/{ENTRY_LIMITS.images}
          </span>
          <span className="visually-hidden">
            {t('editor.imageCount', { n: images, max: ENTRY_LIMITS.images })}
          </span>
        </span>
      )}
    </div>
  );
}
