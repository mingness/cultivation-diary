/**
 * Classes and the Everyone group (D53, docs/ARCHITECTURE.md §8.20): the tabs of Community. A SYS_ADMIN creates
 * classes and assigns their leaders and TAs; a class's own admins add its students.
 */
import { z } from 'zod';
import { EntryAuthor } from './diary.js';

/**
 * The Everyone group's fixed ID (migration 0024 inserts it). It holds every diary member without member rows, so
 * nobody can be left out or has to be added.
 */
export const EVERYONE_CLASS_ID = '00000000-0000-4000-8000-000000000001';

/** Someone's role in one class. In Everyone it follows from their roles elsewhere. */
export const ClassRole = z.enum(['student', 'ta', 'leader']);
export type ClassRole = z.infer<typeof ClassRole>;

export const ClassName = z.string().trim().min(1).max(40);

/** A Community tab, as its member sees it. The app names Everyone itself, in the reader's language. */
export const MyClass = z.object({
  id: z.uuid(),
  name: z.string(),
  everyone: z.boolean(),
  /** Finished: read from the Archive, and nothing new is posted there. */
  archived: z.boolean(),
  role: ClassRole,
});
export type MyClass = z.infer<typeof MyClass>;

export const ClassIdParams = z.object({ id: z.uuid() });
export const ClassMemberParams = z.object({ id: z.uuid(), userId: z.uuid() });

/** SYS_ADMIN's list: every class but Everyone, with how many it has of each role. */
export const AdminClass = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
  leaders: z.number().int(),
  tas: z.number().int(),
  students: z.number().int(),
});
export type AdminClass = z.infer<typeof AdminClass>;
export const AdminClassList = z.object({ classes: z.array(AdminClass) });
export const SaveClassRequest = z.object({ name: ClassName });
export const ArchiveClassRequest = z.object({ archived: z.boolean() });

export const ClassMember = z.object({
  person: EntryAuthor,
  /** '' when not given (D56). */
  city: z.string(),
  role: ClassRole,
  joinedAt: z.iso.datetime(),
  /** They used an invite link (D55). */
  byLink: z.boolean(),
  /** The caller may make them a sign-in code (spec §4.3). */
  canIssueCode: z.boolean(),
  /** They pressed Forgot password and haven't signed in since; only told of those the caller can help. */
  helpRequested: z.boolean(),
});
export type ClassMember = z.infer<typeof ClassMember>;
/** A class's members, for its admins and SYS_ADMINs: leaders, TAs, then students, by name. */
export const ClassMemberList = z.object({
  id: z.uuid(),
  name: z.string(),
  archived: z.boolean(),
  members: z.array(ClassMember),
});
/**
 * Adds an account by its exact username, or changes a member's role. Class
 * admins may only add students; leaders and TAs are a SYS_ADMIN's to assign.
 */
export const AddClassMemberRequest = z.object({
  username: z.string().trim().min(1).max(64),
  role: ClassRole.default('student'),
});

/** Which tab a list is for. Left out, it is the caller's only class; with several, it must be given. */
export const InClass = z.object({ classId: z.uuid().optional() });
