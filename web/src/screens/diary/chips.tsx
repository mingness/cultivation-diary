/** The audience chips used on entry cards and the entry view (FRONTEND.md §4.2). */
import type { Access } from '@diary/shared';
import type { MyDocumentRow } from '../../api/diary.js';
import { Chip } from '../../components/Chip.js';
import { useT } from '../../i18n/index.js';

/**
 * Who can read an entry (D37): 只有我 until it is sent, then the leaders, or the leaders and the class; plus
 * 有未發佈的修改 while the owner has saved changes readers haven't seen. `labelled` says it in a phrase ("Visible
 * to: only me"), for the entry's own header, where nothing else says what the chip means.
 */
export function AudienceChips({
  state,
  access,
  labelled = false,
}: {
  state: MyDocumentRow['state'];
  access: Access;
  labelled?: boolean;
}) {
  const t = useT();
  if (state === 'draft') {
    return <Chip tone="amber">{t(labelled ? 'chip.visibleMe' : 'chip.me')}</Chip>;
  }
  return (
    <>
      {access === 'private' ? (
        <Chip>{t(labelled ? 'chip.visibleLeaders' : 'chip.leaders')}</Chip>
      ) : (
        <Chip tone="green">{t(labelled ? 'chip.visibleClass' : 'chip.class')}</Chip>
      )}
      {state === 'submitted_with_draft' && <Chip tone="primary">{t('chip.pending')}</Chip>}
    </>
  );
}
