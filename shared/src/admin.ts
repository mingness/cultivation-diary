/**
 * SYS_ADMIN user management (spec §6.5, §6.6, §4.3). SYS_ADMIN sees and edits account data and profiles, never
 * diary content.
 */
import { z } from 'zod';
import { Email, Password, Profile, ProfileChange, Username } from './auth.js';
import { HighestRole, Role } from './roles.js';

/** `reset_pending`: locked by a SYS_ADMIN. `deleted`: kept, but closed for good (D47); listed only when the filter asks for it. */
export const AdminUserStatus = z.enum(['active', 'reset_pending', 'deleted']);

export const AdminUser = z.object({
  id: z.uuid(),
  username: z.string(),
  /** As `SessionUser.role`: SYS_ADMIN for anyone with the switch. */
  role: Role,
  highestRole: HighestRole,
  isSysAdmin: z.boolean(),
  status: AdminUserStatus,
  /** They pressed Forgot password and haven't signed in since. */
  helpRequested: z.boolean(),
  totpEnabled: z.boolean(),
  email: z.string().nullable(),
  emailConfirmed: z.boolean(),
  /** Their Name, or the username when none is set. */
  displayName: z.string(),
  profile: Profile,
  /** Total size of the user's stored data (spec §5.5: shown for information; no quota). */
  storageBytes: z.number().int(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
});
export type AdminUser = z.infer<typeof AdminUser>;

export const AdminUserListQuery = z.object({
  /** Finds a name, username or email: `?` matches one character, `*` any run; without them, anywhere. */
  q: z.string().trim().max(64).optional(),
  role: Role.optional(),
  /** `unconfirmed`: open accounts with no confirmed email, who can't be emailed a code (D51). `help`: `helpRequested`. */
  status: z.enum([...AdminUserStatus.options, 'unconfirmed', 'help']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});

export const AdminUserList = z.object({
  users: z.array(AdminUser),
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
});

export const UserIdParams = z.object({ id: z.uuid() });

/** Either a password chosen by the admin, or `generate: true` for one shown once: 8 characters, 16 for a SYS_ADMIN. */
export const NewPassword = z.union([
  z.object({ password: Password }),
  z.object({ generate: z.literal(true) }),
]);

export const CreateUserRequest = z.object({
  /** Left out, the server makes a random one (D52), which the response shows. */
  username: Username.optional(),
  /** SYS_ADMIN is what apps from before slice 49 send for the switch. */
  role: Role.default('NORMAL_USER'),
  isSysAdmin: z.boolean().optional(),
  /** The class they join with that role (D53); needed for a leader or TA once there are several. */
  classId: z.uuid().optional(),
  email: Email.nullable().default(null),
  /** A new account needs a Name (D52), so its username never stands in for one. */
  profile: Profile.extend({ name: Profile.shape.name.unwrap().min(1) }),
  credentials: NewPassword,
});

export const UpdateUserRequest = z
  .object({
    /**
     * The class role. Without `isSysAdmin`, as apps from before slice 49 send it, it is the account's one role:
     * SYS_ADMIN turns the switch on, and any other turns it off.
     */
    role: Role.optional(),
    /** Turning it on gives the account a new password, returned once. */
    isSysAdmin: z.boolean().optional(),
    email: Email.nullable().optional(),
    profile: ProfileChange.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const UserWithPassword = z.object({
  user: AdminUser,
  /** Present only when the server generated the password; shown to the admin once and never stored. */
  generatedPassword: z.string().optional(),
});

export const UpdatedUser = AdminUser.extend({ generatedPassword: z.string().optional() });
export type UpdatedUser = z.infer<typeof UpdatedUser>;

export const PasswordSet = z.object({
  ok: z.literal(true),
  generatedPassword: z.string().optional(),
});

export const BatchDeleteRequest = z.object({ ids: z.array(z.uuid()).min(1).max(200) });
export const BatchDeleteResponse = z.object({
  deleted: z.array(z.uuid()),
  /** Not deleted: not found, a leader, TA or SYS_ADMIN, or the admin themself. */
  skipped: z.array(z.uuid()),
});
