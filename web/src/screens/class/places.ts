/**
 * My classes and Everyone, the tabs of Community (D53): which one is open, my role in each, and what each is
 * called. Everyone has no name of its own on the server; the app says it in the reader's language.
 */
import type { MyClass } from '@diary/shared';
import { useClasses, useSession } from '../../api/session.js';
import { useT } from '../../i18n/index.js';
import { readPref } from '../../lib/storage.js';

/** The tab last open on this device, so the menu goes back to it. */
export const TAB_PREF = 'class-tab';

/**
 * The tab to show: the one asked for, or else the one last open, or else the first. An archived class shows only when
 * asked for. One I'm not in (an old link,
 * or another account on this device) is passed over.
 */
export function pickTab(
  classes: readonly MyClass[],
  asked: string | null,
  remembered: string | null,
): MyClass | null {
  const open = classes.filter((c) => !c.archived);
  return (
    classes.find((c) => c.id === asked) ?? open.find((c) => c.id === remembered) ?? open[0] ?? null
  );
}

/** The tab for an address's `class` value. Every diary member has at least Everyone. */
export function useTab(asked: string | null): MyClass {
  const tab = pickTab(useClasses(), asked, readPref(TAB_PREF));
  if (!tab) throw new Error('useTab() for someone in no class');
  return tab;
}

/** Whether I run that class, as its leader or TA. */
export function runs(tab: Pick<MyClass, 'role'> | undefined): boolean {
  return tab !== undefined && tab.role !== 'student';
}

/** Whether I run the class with this ID. */
export function useRuns(classId: string | null | undefined): boolean {
  const { data } = useSession();
  return data?.status === 'ready' && runs(data.classes.find((c) => c.id === classId));
}

/** How to name classes on screen. With one class it is just "your class"; with several, each by its name. */
export function usePlaceNames() {
  const t = useT();
  const { data } = useSession();
  const classes = data?.status === 'ready' ? data.classes : [];
  const several = classes.filter((c) => !c.everyone && !c.archived).length > 1;
  const of = (id: string | null) => classes.find((c) => c.id === id);
  return {
    /** A tab's label. */
    tab: (place: Pick<MyClass, 'name' | 'everyone'>) =>
      place.everyone ? t('class.everyone') : place.name,
    /** In a sentence: "your class", "Sunday class" or "all classes". */
    phrase: (id: string | null) => {
      const place = of(id);
      if (place?.everyone) return t('place.everyone');
      return place && (several || place.archived)
        ? t('place.named', { name: place.name })
        : t('place.mine');
    },
    /**
     * Who reads something shared there: "Leaders and class", or with the class's name. As a chip, a chip that says
     * "Visible to", or a choice.
     */
    readers: (id: string | null, as: 'chip' | 'visible' | 'choice' = 'chip') => {
      const visible = as === 'visible';
      const place = of(id);
      if (place?.everyone) return t(visible ? 'chip.visibleEveryone' : 'chip.everyone');
      if (place && (several || place.archived)) {
        return t(visible ? 'chip.visibleClassNamed' : 'chip.classNamed', { name: place.name });
      }
      if (as === 'choice') return t('audience.class');
      return t(visible ? 'chip.visibleClass' : 'chip.class');
    },
  };
}
