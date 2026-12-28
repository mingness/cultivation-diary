/**
 * Words for the admin screens' codes: roles, flags and activity details (metadata only). Written out as maps
 * rather than built from the code, so the type check proves every code has words, and no string is unused.
 */
import type { ActivityKind, AlertRule, Role } from '@diary/shared';
import type { MessageKey } from '../../i18n/index.js';

const ROLE: Record<Role, MessageKey> = {
  NORMAL_USER: 'admin.role.NORMAL_USER',
  TA: 'admin.role.TA',
  COURSE_LEADER: 'admin.role.COURSE_LEADER',
  SYS_ADMIN: 'admin.role.SYS_ADMIN',
};

const RULE: Record<AlertRule, MessageKey> = {
  limit_reached: 'attention.rule.limit_reached',
  elevated_activity: 'attention.rule.elevated_activity',
  login_failures: 'attention.rule.login_failures',
  new_devices: 'attention.rule.new_devices',
  totp_changed: 'attention.rule.totp_changed',
  sys_admin_recovered: 'attention.rule.sys_admin_recovered',
};

const KIND: Record<ActivityKind, MessageKey> = {
  entry_created: 'activity.kind.entry_created',
  entry_submitted: 'activity.kind.entry_submitted',
  entry_updated: 'activity.kind.entry_updated',
  count_entry: 'activity.kind.count_entry',
  limit_reached: 'activity.kind.limit_reached',
  elevated_activity: 'activity.kind.elevated_activity',
  login: 'activity.kind.login',
  login_failed: 'activity.kind.login_failed',
  new_device: 'activity.kind.new_device',
  password_changed: 'activity.kind.password_changed',
  totp_changed: 'activity.kind.totp_changed',
  role_changed: 'activity.kind.role_changed',
  email_confirmed: 'activity.kind.email_confirmed',
  code_issued: 'activity.kind.code_issued',
  announcement_published: 'activity.kind.announcement_published',
  announcement_reply: 'activity.kind.announcement_reply',
  comment_unpublished: 'activity.kind.comment_unpublished',
};

/** What a limit or warning level counts: the limits (shared/src/limits.ts) and the usage kinds. */
const WHAT: Record<string, MessageKey> = {
  create: 'activity.what.create',
  submit: 'activity.what.submit',
  update: 'activity.what.update',
  images: 'activity.what.images',
  chars: 'activity.what.chars',
  count: 'activity.what.count',
  comment: 'activity.what.comment',
  announce: 'activity.what.announce',
  reply: 'activity.what.reply',
};

const REASON: Record<string, MessageKey> = {
  password: 'activity.reason.password',
  locked: 'activity.reason.locked',
  throttled: 'activity.reason.throttled',
  totp: 'activity.reason.totp',
  code: 'activity.reason.code',
};

const BY: Record<string, MessageKey> = { self: 'activity.by.self', admin: 'activity.by.admin' };

/** What `role_changed` gave: a role in the class it names, or the SYS_ADMIN switch. */
const GIVEN: Record<string, MessageKey> = {
  student: 'admin.role.NORMAL_USER',
  ta: 'admin.role.TA',
  leader: 'admin.role.COURSE_LEADER',
  none: 'activity.role.none',
  sys_admin: 'activity.role.sys_admin',
  not_sys_admin: 'activity.role.not_sys_admin',
};

export const roleKey = (role: Role): MessageKey => ROLE[role];
export const ruleKey = (rule: AlertRule): MessageKey => RULE[rule];
export const kindKey = (kind: ActivityKind): MessageKey => KIND[kind];

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * An event's small facts in words: "上限：首次提交", "密碼錯誤", the device name. Anything unexpected is
 * shown as written rather than hidden.
 */
export function describeDetail(
  detail: Readonly<Record<string, string | number | boolean>> | null,
  t: T,
): string {
  if (!detail) return '';
  const what = (value: unknown) => {
    const key = WHAT[String(value)];
    return key ? t(key) : String(value);
  };
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail)) {
    const reason = key === 'reason' ? REASON[String(value)] : undefined;
    const by = key === 'by' ? BY[String(value)] : undefined;
    if (key === 'limit') parts.push(t('activity.limit', { what: what(value) }));
    else if (key === 'usage') {
      parts.push(t('activity.usage', { what: what(value), n: Number(detail.count) }));
    } else if (key === 'count' && 'usage' in detail) continue;
    else if (reason) parts.push(t(reason));
    else if (by) parts.push(t(by));
    else if (key === 'role') {
      const given = GIVEN[String(value)];
      parts.push(given ? t(given) : String(value));
    } else if (key === 'class') parts.push(String(value));
    else if (key === 'byUser') parts.push(t('activity.byUser', { name: String(value) }));
    else if (key === 'changed') parts.push(...(value ? [t('activity.emailChanged')] : []));
    else if (key === 'device') parts.push(String(value));
    else parts.push(`${key}: ${String(value)}`);
  }
  return parts.join(' · ');
}
