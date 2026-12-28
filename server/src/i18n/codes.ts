/**
 * Emails to one person about signing in (D51), in the language their app is using. The code comes first in the
 * subject, so a phone's notification is enough to read it. The Vietnamese and Simplified Chinese are for their reviewers.
 */
import { EMAIL_CODE_MINUTES, type EmailLang } from '@diary/shared';

interface CodeStrings {
  codeSubject: (code: string) => string;
  codeText: (code: string) => string;
  changedSubject: string;
  changedText: string;
}

const STRINGS: Record<EmailLang, CodeStrings> = {
  'zh-Hant': {
    codeSubject: (code) => `${code} 是你的修行日記驗證碼`,
    codeText: (code) =>
      `你的驗證碼：${code}\n\n${EMAIL_CODE_MINUTES} 分鐘內有效，只能使用一次。\n請不要把它告訴任何人。如果你沒有要求驗證碼，可以不理會這封電郵。\n`,
    changedSubject: '你的修行日記登入電郵已更改',
    changedText:
      '你的帳戶已改用另一個電郵登入，這個電郵不能再用。\n如非你本人更改，請立即聯絡管理員。\n',
  },
  'zh-Hans': {
    codeSubject: (code) => `${code} 是你的修行日记验证码`,
    codeText: (code) =>
      `你的验证码：${code}\n\n${EMAIL_CODE_MINUTES} 分钟内有效，只能使用一次。\n请不要把它告诉任何人。如果你没有要求验证码，可以忽略这封邮件。\n`,
    changedSubject: '你的修行日记登录邮箱已更改',
    changedText:
      '你的账户已改用另一个邮箱登录，这个邮箱不能再用。\n如果不是你本人更改的，请立即联系管理员。\n',
  },
  en: {
    codeSubject: (code) => `${code} is your Cultivation Diary code`,
    codeText: (code) =>
      `Your code: ${code}\n\nIt works once, within ${EMAIL_CODE_MINUTES} minutes.\nDon’t share it with anyone. If you didn’t ask for a code, you can ignore this email.\n`,
    changedSubject: 'Your Cultivation Diary sign-in email has changed',
    changedText:
      'Your account now signs in with a different email address, and this one no longer works.\nIf you didn’t change it, please tell an administrator straight away.\n',
  },
  vi: {
    codeSubject: (code) => `${code} là mã Nhật ký tu tập của bạn`,
    codeText: (code) =>
      `Mã của bạn: ${code}\n\nMã chỉ dùng được một lần, trong vòng ${EMAIL_CODE_MINUTES} phút.\nĐừng chia sẻ mã với ai. Nếu bạn không yêu cầu mã, hãy bỏ qua email này.\n`,
    changedSubject: 'Email đăng nhập Nhật ký tu tập của bạn đã thay đổi',
    changedText:
      'Tài khoản của bạn hiện đăng nhập bằng một email khác, và email này không còn dùng được.\nNếu bạn không thay đổi, hãy báo ngay cho quản trị viên.\n',
  },
};

export function codeEmail(lang: EmailLang, code: string): { subject: string; text: string } {
  const s = STRINGS[lang];
  return { subject: s.codeSubject(code), text: s.codeText(code) };
}

export function emailChangedEmail(lang: EmailLang): { subject: string; text: string } {
  const s = STRINGS[lang];
  return { subject: s.changedSubject, text: s.changedText };
}
