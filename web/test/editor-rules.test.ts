import { describe, expect, it } from 'vitest';
import { newsBetween } from '../src/screens/diary/MyDiaryScreen.js';
import {
  autosaveIn,
  counterTone,
  editorButtons,
  offersLeaders,
  plannedSize,
} from '../src/screens/diary/rules.js';
import { FONTS, fontKeyOf, sizeKeyOf } from '../src/screens/diary/schema.js';

const base = {
  dirty: false,
  autosaved: false,
  busy: false,
  submittedOnce: false,
  pendingDraft: false,
  chars: 10,
};

describe('editorButtons (spec §5.2, D37)', () => {
  it('before sending, offers only 儲存, on with a change', () => {
    expect(editorButtons(base)).toEqual({
      save: false,
      saveLabel: 'save',
      publish: null,
      publishBlockedBy: null,
      canSend: true,
    });
    expect(editorButtons({ ...base, dirty: true })).toMatchObject({ save: true, publish: null });
  });

  it('keeps 儲存 on after an automatic save, until it is pressed', () => {
    expect(editorButtons({ ...base, autosaved: true })).toMatchObject({ save: true });
  });

  it('once sent, saves for later and publishes what readers haven’t seen, and nothing else', () => {
    const sent = { ...base, submittedOnce: true };
    expect(editorButtons(sent)).toMatchObject({
      saveLabel: 'saveForLater',
      save: false,
      publish: false,
    });
    expect(editorButtons({ ...sent, dirty: true })).toMatchObject({ save: true, publish: true });
    // After 儲存，暫不發佈 the saved changes still wait to be published.
    expect(editorButtons({ ...sent, pendingDraft: true })).toMatchObject({
      save: false,
      publish: true,
    });
  });

  it('over 5,000 characters blocks sending and 發佈修改 but still saves', () => {
    expect(editorButtons({ ...base, dirty: true, chars: 5001 })).toMatchObject({
      save: true,
      canSend: false,
    });
    expect(editorButtons({ ...base, submittedOnce: true, dirty: true, chars: 5001 })).toMatchObject(
      {
        save: true,
        publish: false,
        publishBlockedBy: 'tooLong',
      },
    );
    expect(editorButtons({ ...base, dirty: true, chars: 5000 }).canSend).toBe(true);
  });

  it('turns everything off while a save is in flight', () => {
    expect(editorButtons({ ...base, submittedOnce: true, dirty: true, busy: true })).toMatchObject({
      save: false,
      publish: false,
      canSend: false,
    });
  });
});

describe('counterTone (FRONTEND.md §4.3)', () => {
  it('appears from 4,000, turns amber near 5,000 and stays amber over it', () => {
    expect(counterTone(3999)).toBe('hidden');
    expect(counterTone(4000)).toBe('quiet');
    expect(counterTone(4749)).toBe('quiet');
    expect(counterTone(4750)).toBe('near');
    expect(counterTone(5001)).toBe('over');
  });
});

describe('plannedSize (ARCHITECTURE §8.3)', () => {
  it('fits the long edge within 1600 px and leaves smaller photos their size', () => {
    expect(plannedSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(plannedSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(plannedSize(1200, 800)).toEqual({ width: 1200, height: 800 });
  });
});

describe('fonts and sizes read back from stored HTML', () => {
  it('recognise a font however the browser re-quoted it', () => {
    expect(fontKeyOf(FONTS.kai)).toBe('kai');
    expect(fontKeyOf("'Songti TC', 'Noto Serif TC', PMingLiU, serif")).toBe('serif');
    expect(fontKeyOf('Arial')).toBeNull();
    expect(fontKeyOf(undefined)).toBeNull();
  });

  it('fall back to normal for sizes the toolbar doesn’t offer', () => {
    expect(sizeKeyOf('1.25em')).toBe('large');
    expect(sizeKeyOf('13px')).toBe('normal');
  });
});

describe('newsBetween (spec §6.2 toasts)', () => {
  const row = (id: string, hasUnseenComment = false) => ({ id, hasUnseenComment });

  it('notices a new entry and a newly unseen comment, not one already known', () => {
    expect(newsBetween([row('a')], [row('a'), row('b')])).toEqual({
      newEntry: true,
      newComment: false,
    });
    expect(newsBetween([row('a')], [row('a', true)])).toEqual({
      newEntry: false,
      newComment: true,
    });
    expect(newsBetween([row('a', true)], [row('a', true)])).toEqual({
      newEntry: false,
      newComment: false,
    });
  });
});

describe('offersLeaders (D53)', () => {
  const none = { hasLeaders: false, homework: false, shown: 'me', hasComments: false } as const;
  it.each([
    ['nobody would read it', none, false],
    ['shared, and only me is still open', { ...none, shown: 'class' }, false],
    [
      'shared with comments: the only way to stop sharing',
      { ...none, shown: 'class', hasComments: true },
      true,
    ],
    ['already sent to them', { ...none, shown: 'leaders' }, true],
    ['a homework response', { ...none, homework: true }, true],
    ['with a leader', { ...none, hasLeaders: true }, true],
  ] as const)('%s', (_when, entry, expected) => {
    expect(offersLeaders(entry)).toBe(expected);
  });
});

describe('autosaveIn (D60)', () => {
  it('waits for a pause, but never puts a save off for ever', () => {
    expect(autosaveIn(0, false)).toBe(5000);
    expect(autosaveIn(28_000, false)).toBe(2000);
    expect(autosaveIn(40_000, false)).toBe(0);
  });

  it('sends photos less often', () => {
    expect(autosaveIn(0, true)).toBe(20_000);
    expect(autosaveIn(110_000, true)).toBe(10_000);
  });
});
