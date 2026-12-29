/** Practices (spec §5.2, D59): what a Diary entry touches on, chosen by its writer from one list for everyone. */
import { z } from 'zod';

/**
 * Samantabhadra's ten vows, then the Bodhi mind, in the order they are shown. Each language's name is in the web
 * app's string tables (`practice.<key>`), so the type check fails if one is missing. Append-only: a key in the
 * database must stay here, or entries lose it. How to add one: docs/DEVELOPING.md.
 */
export const PRACTICES = [
  'worship_buddhas',
  'praise_tathagatas',
  'make_offerings',
  'repent_obstacles',
  'rejoice_in_merit',
  'request_dharma_wheel',
  'beseech_buddhas_remain',
  'follow_buddhas',
  'conform_with_beings',
  'transfer_merit',
  'bodhi_mind',
] as const;
export const Practice = z.enum(PRACTICES);
export type Practice = z.infer<typeof Practice>;

/** The same choices once each, in the list's order, so the order of tapping never counts as a change. */
export function inListOrder(chosen: readonly Practice[]): Practice[] {
  return PRACTICES.filter((p) => chosen.includes(p));
}

/** Whether two choices are the same, whatever their order. */
export function samePractices(a: readonly Practice[], b: readonly Practice[]): boolean {
  return inListOrder(a).join() === inListOrder(b).join();
}
