/**
 * Tiếng Việt strings. Must have exactly the keys of `zh-Hant.ts` (FRONTEND.md §7).
 *
 * DRAFT, waiting for review by a Vietnamese practitioner (ARCHITECTURE.md §8.10, D34). Offered in the switch
 * ahead of that review (2026-11-14). Terms chosen for the reviewer to confirm:
 * 修行日記 Nhật ký tu tập · 大悲咒 Chú Đại Bi · a recitation biến · 報數 báo số · 批注 lời phê ·
 * course leader người hướng dẫn · student học viên · Class (open entries) Lớp · My notes Ghi chép của tôi · entry bài · 批閱 duyệt bài.
 */
import type { Messages } from './messages.js';

export const vi: Messages = {
  'app.title': 'Nhật ký tu tập',
  'app.loading': 'Đang tải…',
  'lang.label': 'Ngôn ngữ 語言',

  'nav.label': 'Chức năng chính',
  'nav.me': 'Tôi',

  'common.close': 'Đóng',
  'common.retry': 'Thử lại',
  'common.optional': 'không bắt buộc',
  'common.errorRef': 'Mã lỗi: {id}',

  'state.loadFailed': 'Không tải được',
  'state.loadFailedDetail': 'Vui lòng kiểm tra kết nối rồi thử lại.',
  'state.notFound': 'Không tìm thấy trang',
  'state.backHome': 'Về trang đầu',
  'state.crashed': 'Đã xảy ra lỗi',
  'state.crashedDetail':
    'Vui lòng tải lại trang. Nếu lỗi vẫn lặp lại, hãy báo mã lỗi cho quản trị viên.',
  'state.reload': 'Tải lại',
  'state.offline': 'Không có kết nối. Nội dung sẽ tải khi có mạng trở lại.', // D61, for the reviewer

  'auth.password': 'Mật khẩu',
  'auth.showPassword': 'Hiện mật khẩu',
  'auth.hidePassword': 'Ẩn mật khẩu',
  'auth.captchaImage': 'Hình xác minh: hãy tính phép cộng hoặc trừ trong hình',
  'auth.captchaRefresh': 'Đổi hình',
  'auth.captchaRefreshLabel': 'Hiện một hình xác minh khác',
  'auth.captchaAnswer': 'Kết quả phép tính',
  'auth.captchaLoading': 'Đang tải hình xác minh…',
  'auth.captchaFailed': 'Không tải được hình xác minh. Bấm “Đổi hình” để thử lại.',
  'auth.remember': 'Ghi nhớ thiết bị này',
  'auth.rememberHint': 'Giữ đăng nhập trên thiết bị này tối đa 90 ngày.',
  'auth.login': 'Đăng nhập',
  'auth.loggingIn': 'Đang đăng nhập…',
  'auth.toForgot': 'Quên mật khẩu?',
  'auth.backToLogin': 'Quay lại đăng nhập',
  'auth.required': 'Vui lòng điền {field}',

  'totp.title': 'Nhập mã xác thực',
  'totp.intro': 'Mở ứng dụng xác thực và nhập mã 6 chữ số đang hiện.',
  'totp.code': 'Mã 6 chữ số',
  'totp.codeInvalid': 'Vui lòng nhập đủ 6 chữ số',
  'totp.submit': 'Xác nhận',
  'totp.otherAccount': 'Đăng nhập bằng tài khoản khác',
  'enrol.title': 'Cài đặt ứng dụng xác thực',
  'enrol.intro':
    'Tài khoản quản trị đăng nhập bằng ứng dụng xác thực. Dùng một ứng dụng trên điện thoại (ví dụ Google Authenticator hoặc Microsoft Authenticator) quét mã QR bên dưới, rồi nhập mã 6 chữ số nó hiện.',
  'enrol.qr': 'Mã QR cài đặt ứng dụng xác thực',
  'enrol.manual': 'Không quét được? Hãy nhập khóa này vào ứng dụng xác thực:',
  'enrol.submit': 'Hoàn tất cài đặt',
  'enrol.done': 'Đã cài đặt ứng dụng xác thực. Mỗi lần đăng nhập bạn sẽ cần một mã từ nó.',

  // For the reviewer (2026-12-10): one Name field and one preferred contact on Me.
  'profile.name': 'Tên',
  'profile.nameHint': 'Cách lớp sẽ thấy tên.',
  'profile.city': 'Thành phố', // D56, for the reviewer
  'profile.cityHint': 'Giúp mọi người phân biệt các thành viên. Ai trong ứng dụng cũng thấy.', // D56, for the reviewer
  'contact.label': 'Cách liên lạc',
  'contact.noAlerts': 'Cảnh báo được gửi qua email, không có địa chỉ email thì sẽ không nhận được.',
  'register.email': 'Email',
  'register.phone': 'Điện thoại',
  'register.badPhone': 'Số điện thoại không đúng định dạng',
  'register.passwordHint': 'Ít nhất 8 ký tự',
  'register.badUsername': 'Tên đăng nhập không đúng định dạng',
  'register.badPassword': 'Mật khẩu cần ít nhất 8 ký tự',
  'register.badEmail': 'Địa chỉ email không đúng định dạng',
  'register.mismatch': 'Hai mật khẩu không giống nhau',

  'forgot.title': 'Quên mật khẩu',
  'forgot.intro':
    'Quản lý lớp và quản trị viên sẽ biết bạn cần giúp. Nếu nhớ ra mật khẩu, bạn vẫn dùng được.', // D51, for the reviewer
  'forgot.submit': 'Gửi',
  'forgot.done': 'Đã báo cho họ', // D51, for the reviewer
  'forgot.doneDetail':
    'Hãy xin quản lý lớp hoặc quản trị viên một mã đăng nhập. Nếu nhớ ra mật khẩu, bạn vẫn dùng được.', // D51, for the reviewer

  'account.title': 'Tôi',
  'account.appearance': 'Giao diện',
  'account.textSize': 'Cỡ chữ',
  'account.size16': 'Tiêu chuẩn',
  'account.size18': 'Lớn',
  'account.size20': 'Rất lớn',
  'account.size22': 'Lớn nhất',
  // For the reviewer (D35).
  // For the reviewer (D48): the About page.
  'about.link': 'Giới thiệu và giấy phép',
  'about.back': 'Quay lại Tôi',
  'about.title': 'Giới thiệu',
  'about.what':
    'Nhật ký tu tập là nhật ký riêng của lớp: viết mỗi ngày, chia sẻ với người hướng dẫn hoặc cả lớp, và tham gia Cộng đồng.',
  'about.licences': 'Giấy phép',
  'about.openSource':
    'Ứng dụng được xây dựng bằng phần mềm mã nguồn mở. Các phần sau yêu cầu được ghi nhận ở đây:',
  'about.lame': 'Ghi âm được mã hóa bằng bộ mã hóa LAME MP3 (LGPL-3.0). Mã nguồn:',
  'account.preview': 'Hôm nay tôi ngồi thiền một giờ, tâm rất an tĩnh.',
  'account.previewLabel': 'Xem trước',
  'account.theme': 'Chủ đề',
  'account.themeLight': 'Sáng',
  'account.themeDark': 'Tối',
  'account.themeSystem': 'Theo thiết bị',
  // For the reviewer: the four colour palettes (D54), named after things in nature.
  'account.palette': 'Màu sắc',
  'account.palette.paper': 'Giấy',
  'account.palette.lotus': 'Hoa sen',
  'account.palette.bamboo': 'Tre',
  'account.palette.lake': 'Hồ',
  'account.logout': 'Đăng xuất',

  // Screen names (D38, 2026-11-16; the diary's back to its name 2026-12-09): drafted, for the reviewer.
  'nav.diary': 'Nhật ký',
  'nav.open': 'Lớp',
  'common.back': 'Quay lại',
  'common.cancel': 'Hủy',

  'month.label': 'Tháng',
  'month.prevYear': 'Năm trước',
  'month.prev': 'Tháng trước',
  'month.next': 'Tháng sau',
  'month.nextYear': 'Năm sau',

  'diary.title': 'Nhật ký của tôi',
  'diary.write': 'Viết nhật ký', // 2026-12-27, for the reviewer (was Viết bài)
  'diary.editToday': 'Sửa nhật ký hôm nay', // for the reviewer
  'diary.today': 'Bài hôm nay', // D43, for the reviewer
  'diary.empty': 'Tháng này chưa có bài nào',
  'diary.offline':
    'Đang hiển thị các bài được giữ trên thiết bị này. Có thể chưa thấy lời phê cho đến khi có mạng.', // D61, for the reviewer
  'diary.emptyAll': 'Tháng này bạn chưa viết gì', // D42, for the reviewer
  'diary.show': 'Hiển thị', // D42, for the reviewer
  'diary.showEntries': 'Nhật ký', // D42, for the reviewer
  'diary.showAll': 'Tất cả bài tôi viết', // D42, for the reviewer
  'diary.newComment': 'Có lời phê mới!',
  'diary.newEntry': 'Có bài mới từ một thiết bị khác.',

  // D63, for the reviewer
  'download.button': 'Tải xuống',
  'download.title': 'Tải xuống dưới dạng tệp Word',
  'download.when': 'Những tháng nào',
  'download.allMonths': 'Tất cả các tháng',
  'download.ownHint':
    'Có kèm ảnh và lời phê, không kèm ghi âm. Ai mở được tệp đều đọc được nội dung.',
  'download.classHint':
    'Có kèm ảnh, lời phê và trả lời, không kèm ghi âm. Tệp chứa bài viết riêng tư của người khác: hãy giữ cẩn thận và xóa khi không cần nữa.',
  'download.preparing': 'Đang chuẩn bị…',
  'download.progress': 'Đang chuẩn bị {n}/{total}…',
  'download.nothing': 'Không có gì để tải xuống.',
  'download.done': 'Đã tải xuống {n} bài',
  'download.voiceNotes': 'Ghi âm: {n} (không có trong tệp này)',
  'download.announcement': 'Thông báo',

  'chip.pending': 'Có thay đổi chưa đăng',
  'chip.me': 'Chỉ mình tôi',
  'chip.leaders': 'Người hướng dẫn',
  'chip.class': 'Người hướng dẫn và cả lớp',
  // For the reviewer (2026-12-10): the chips in an entry's header, said as a phrase.
  'chip.visibleMe': 'Chỉ mình tôi xem được',
  'chip.visibleLeaders': 'Người hướng dẫn xem được',
  'chip.visibleClass': 'Người hướng dẫn và cả lớp xem được',
  'chip.comment': '{n} lời phê',
  'chip.comments': '{n} lời phê',
  'chip.newComment': 'Lời phê mới',

  'entry.notFound': 'Không tìm thấy bài này',
  'entry.edit': 'Sửa',
  'entry.pendingNote':
    'Đây là những thay đổi chưa đăng. Người khác vẫn thấy bản bạn đăng lần trước cho đến khi bạn bấm Đăng thay đổi.',
  'entry.empty': '(Không có nội dung)',
  'entry.untitled': '(Không có tiêu đề)',
  'content.photo': 'Ảnh', // 2026-12-09, for the reviewer
  'entry.newComment': 'Mới',
  'entry.leader': 'Người hướng dẫn {name}',
  'person.former': 'Cựu thành viên', // D47, for the reviewer
  'entry.mine': 'Của tôi',

  'translate.button': 'Dịch sang tiếng Việt',
  'translate.working': 'Đang dịch…',
  'translate.result': 'Bản dịch',
  'translate.off': 'Máy chủ này chưa bật chức năng dịch.',

  'share.unsharedByLeader':
    'Người hướng dẫn đã ngừng chia sẻ bài này. Bạn có thể chia sẻ lại với cả lớp sau khi đăng một thay đổi.',
  'share.confirmTitle': 'Chia sẻ bài này?',
  'share.confirmBody':
    'Mọi người trong {place} sẽ đọc được bài này và các lời phê đã gửi. Bạn có thể ngừng chia sẻ bất cứ lúc nào, người hướng dẫn cũng vậy.', // D53, for the reviewer
  'share.confirm': 'Chia sẻ',
  // Who can read an entry, save / publish (D37, 2026-11-16): drafted, for the reviewer.
  'audience.label': 'Ai đọc được bài này',
  'audience.me': 'Chỉ mình tôi',
  'audience.leaders': 'Người hướng dẫn',
  'audience.otherLeaders': 'Những người hướng dẫn khác',
  'audience.class': 'Người hướng dẫn và cả lớp',
  'audience.meHint': 'Chỉ bạn thấy được.',
  // TAs (D41, 2026-12-01): drafted, for the reviewer.
  'audience.leadersHint': 'Người hướng dẫn đọc được và có thể phê. Trợ giảng không xem được.',
  'audience.otherLeadersHint': 'Những người hướng dẫn khác đọc được và có thể phê.',
  'audience.classHint':
    'Người hướng dẫn, trợ giảng và các bạn cùng lớp đọc được bài này và các lời phê đã gửi.',
  'audience.meLocked': 'Bài đã có lời phê nên không thể trở lại Chỉ mình tôi.',
  'audience.sendTitle': 'Gửi cho người hướng dẫn?',
  'audience.sendTitleLeader': 'Gửi cho những người hướng dẫn khác?',
  'audience.sendBody':
    'Họ sẽ thấy bài như hiện tại và có thể phê. Những thay đổi sau này đến với họ khi bạn bấm Đăng thay đổi.',
  'audience.send': 'Gửi',
  'audience.backTitle': 'Trở lại Chỉ mình tôi?',
  'audience.backBody':
    'Người hướng dẫn và các bạn cùng lớp sẽ không thấy bài này nữa, và bài sẽ bỏ ghim. Nội dung được giữ làm bản nháp; bạn có thể gửi lại sau.',
  'audience.back': 'Trở lại Chỉ mình tôi',
  'audience.backDone': 'Giờ chỉ bạn thấy được bài này.',
  'audience.classDone': 'Đã chia sẻ với {place}.', // D53, for the reviewer
  'audience.leadersDone': 'Không còn chia sẻ với {place}.', // D53, for the reviewer
  // One entry a day and Class entries (D43, 2026-12-10): drafted, for the reviewer.
  'audience.classTaken': 'Bạn đã có một bài trong {place} cho ngày này.', // D53, for the reviewer
  'post.button': 'Đăng lên {place}', // D53, for the reviewer
  'post.unposted': 'Viết cho {place}. Chỉ bạn thấy được cho đến khi đăng.', // D53, for the reviewer
  'post.posted':
    'Đã đăng lên {place}: mọi người ở đó, kể cả người hướng dẫn, đọc được và bình luận.', // D53, for the reviewer
  'post.unshared':
    'Người quản lý lớp đã ngừng chia sẻ bài này. Hãy đăng một thay đổi để đăng lại lên {place}.', // D53, for the reviewer
  'post.confirmTitle': 'Đăng lên {place}?', // D53, for the reviewer
  'post.confirmBody':
    'Mọi người trong {place}, kể cả người hướng dẫn, sẽ đọc được và bình luận. Bạn có thể rút lại cho đến khi có người bình luận.', // D53, for the reviewer
  'post.done': 'Đã đăng lên {place}.', // D53, for the reviewer
  'post.takeBack': 'Rút lại',
  'post.takeBackTitle': 'Rút lại bài này?',
  'post.takeBackBody':
    'Người khác sẽ không còn thấy bài. Bài vẫn ở đây dưới dạng nháp, bạn có thể đăng lại.', // D53, for the reviewer
  'post.takenBack': 'Đã rút lại. Giờ chỉ bạn thấy được.',
  'post.takeBackLocked': 'Bài đã có bình luận nên không thể rút lại.',

  'editor.newTitle': 'Viết bài',
  'editor.editTitle': 'Sửa bài',
  'editor.title': 'Tiêu đề',
  'editor.date': 'Ngày',
  'editor.dateHelp': 'Tự động ghi: lúc bạn bắt đầu viết, rồi lúc bạn gửi lần đầu.', // 2026-12-26, for the reviewer
  'editor.body': 'Nội dung',
  'editor.placeholder': 'Viết về việc tu tập hôm nay…',
  'editor.toolbar': 'Định dạng',
  'editor.font': 'Phông chữ',
  'editor.fontDefault': 'Mặc định',
  'editor.fontSerif': 'Có chân (明體)',
  'editor.fontSans': 'Không chân (黑體)',
  'editor.fontKai': 'Bút lông (楷體)',
  'editor.style': 'Đoạn văn',
  'editor.styleP': 'Văn bản',
  'editor.styleH1': 'Tiêu đề 1',
  'editor.styleH2': 'Tiêu đề 2',
  'editor.styleH3': 'Tiêu đề 3',
  'editor.size': 'Cỡ',
  'editor.sizeSmall': 'Nhỏ',
  'editor.sizeNormal': 'Vừa',
  'editor.sizeLarge': 'Lớn',
  'editor.sizeXLarge': 'Rất lớn',
  'editor.bold': 'Đậm',
  'editor.underline': 'Gạch dưới',
  'editor.image': 'Ảnh',
  'editor.imageCount': '{n}/{max} ảnh', // for the reviewer
  'editor.imageWorking': 'Đang chuẩn bị ảnh…',
  'editor.imageShrunk': 'Đã thu nhỏ ảnh: {from} → {to}. Đã xóa vị trí và các dữ liệu khác của ảnh.',
  'editor.imageStripped': 'Đã xóa vị trí và các dữ liệu khác khỏi ảnh.',
  'editor.imageUnreadable': 'Không đọc được ảnh này. Vui lòng chọn ảnh JPEG hoặc PNG.',
  'editor.imageTooLarge': 'Ảnh vẫn quá lớn sau khi nén. Vui lòng chọn ảnh khác.',
  'editor.save': 'Lưu',
  'editor.saveForLater': 'Lưu, chưa đăng',
  'editor.publish': 'Đăng thay đổi',
  'editor.counter': '{n} / {max} ký tự',
  'editor.lengthCare': 'Bài viết cô đọng giúp người hướng dẫn đọc kỹ hơn.',
  'editor.tooLong':
    'Bài gửi hoặc đăng chỉ được tối đa {max} chữ; hãy rút gọn trước. Vẫn lưu được như thường.',
  'editor.history': 'Lịch sử',
  'editor.submitted': 'Đã gửi. Người hướng dẫn giờ đã đọc được bài này.',
  'editor.updated': 'Đã đăng thay đổi. Người hướng dẫn giờ thấy bản mới.',
  // Leader-aware notices (D36, 2026-11-16): drafted, for the reviewer.
  'editor.submittedLeader':
    'Đã gửi. Những người hướng dẫn khác giờ đã đọc được bài này; chia sẻ với cả lớp thì cả lớp cũng đọc được.',
  'editor.updatedLeader': 'Đã đăng thay đổi. Những người hướng dẫn khác giờ thấy bản mới.',
  'editor.updatedShared': 'Đã đăng thay đổi. Mọi người đọc được bài này giờ thấy bản mới.', // D53, for the reviewer

  // Voice notes (D35, 2026-11-15): drafted, for the reviewer.
  'voice.heading': 'Ghi âm',
  'voice.record': 'Ghi âm',
  'voice.limit': 'Mỗi bài tối đa {max} đoạn ghi âm',
  'voice.note': 'Ghi âm {n}',
  'voice.play': 'Phát',
  'voice.pause': 'Tạm dừng',
  'voice.loading': 'Đang tải…',
  'voice.pending': 'Chưa đăng',
  'voice.pendingRemove': 'Gỡ khi bạn đăng',
  'voice.remove': 'Xoá',
  'voice.removeTitle': 'Xoá đoạn ghi âm này?',
  'voice.removeBody':
    'Đoạn ghi âm chưa đăng sẽ bị xóa ngay; đoạn đã đăng sẽ được gỡ khi bạn đăng thay đổi lần tới.',
  'voice.start': 'Bắt đầu ghi âm',
  'voice.preparing': 'Đang chuẩn bị micrô…',
  'voice.stop': 'Dừng',
  'voice.recording': 'Đang ghi, còn {time}',
  'voice.recorded': 'Đoạn ghi dài {time}',
  'voice.listen': 'Nghe thử',
  'voice.keep': 'Giữ lại',
  'voice.redo': 'Ghi lại',
  'voice.discard': 'Bỏ',
  'voice.discardTitle': 'Bỏ đoạn ghi âm này?',
  'voice.keepRecording': 'Quay lại',
  'voice.uploading': 'Đang tải lên…',
  'voice.kept':
    'Đã giữ đoạn ghi âm. Ai đọc được bài này sẽ nghe được sau khi bạn gửi bài hoặc đăng thay đổi.',
  'voice.stillHere': 'Đoạn ghi âm vẫn còn đây; hãy thử lại.',
  'voice.micDenied':
    'Không dùng được micrô. Hãy cho phép trang này dùng micrô trong cài đặt trình duyệt hoặc điện thoại, rồi thử lại.',
  'voice.unsupported':
    'Trình duyệt này không ghi âm được. Hãy dùng Chrome, Safari hoặc Edge bản mới.',
  'voice.failed': 'Ghi âm không thành công. Vui lòng thử lại.',
  'voice.playFailed': 'Không phát được đoạn ghi âm này.',

  'status.saved': 'Đã lưu {time}',
  'status.submitted': 'Đã đăng {time}',
  'status.saving': 'Đang lưu…',
  'status.dirty': 'Có thay đổi chưa lưu',
  'status.offline': 'Đang ngoại tuyến, vui lòng thử lại sau',
  'status.onDevice': 'Chưa lưu, đã giữ trên thiết bị này', // D60, for the reviewer
  'status.queued': 'Đã lưu trên thiết bị này, đang chờ tải lên', // D60, for the reviewer
  'status.failed': 'Chưa lưu',

  'limit.submit': 'Hôm nay bạn đã gửi {max} bài mới, đạt giới hạn mỗi ngày.',
  'limit.update': 'Hôm nay bạn đã đăng thay đổi {max} lần, đạt giới hạn mỗi ngày.',
  // For review (added 2026-11-14 with announcements).
  'limit.announce': 'Hôm nay bạn đã đăng {max} thông báo, đạt giới hạn mỗi ngày.',
  'limit.reply': 'Hôm nay bạn đã trả lời {max} lần, đạt giới hạn mỗi ngày.',
  'limit.images': 'Mỗi bài tối đa {max} ảnh.',
  'limit.chars': 'Bài gửi đi tối đa {max} ký tự.',
  // For the reviewer (D35).
  'limit.audio': 'Hôm nay bạn đã tải lên {max} đoạn ghi âm, đạt giới hạn mỗi ngày.',
  'limit.audioNotes': 'Mỗi bài tối đa {max} đoạn ghi âm.',
  'limit.resets':
    // For the reviewer (D45): the user's own day now starts at 4 am local time.
    'Giới hạn được đặt lại lúc 4 giờ sáng. Nội dung của bạn vẫn còn trong trình soạn thảo.',
  'limit.kept': 'Nội dung của bạn vẫn còn trong trình soạn thảo.',

  'leave.title': 'Bạn có thay đổi chưa lưu',
  'leave.body': 'Lưu trước khi rời đi?',
  'leave.save': 'Lưu và rời đi',
  'leave.discard': 'Rời đi không lưu',
  'leave.stay': 'Tiếp tục viết',

  // Writing kept on the device while the server doesn't have it (D60).
  'copy.offline':
    'Không có kết nối nên chưa lưu được. Bài viết được giữ trên thiết bị này. Hãy nhấn Lưu lại khi có mạng.', // D60, for the reviewer
  'copy.restored':
    'Đã khôi phục phần bạn viết lúc {time}, hiện chỉ có trên thiết bị này. Hãy nhấn Lưu để lưu lại.', // D60, for the reviewer
  'copy.title': 'Bài viết này có hai phiên bản', // D60, for the reviewer
  'copy.body':
    'Thiết bị này có phần viết lúc {time} chưa được lưu và khác với bài đã lưu. Mở đầu là:', // D60, for the reviewer
  'copy.both': 'Giữ cả hai', // D60, for the reviewer
  'copy.device': 'Dùng bản trên thiết bị này', // D60, for the reviewer
  'copy.saved': 'Dùng bản đã lưu', // D60, for the reviewer
  'copy.logoutTitle': 'Đăng xuất và xóa phần chưa lưu?', // D60, for the reviewer
  'copy.logoutBody':
    'Thiết bị này có bài viết bạn chưa lưu vào tài khoản, và đăng xuất sẽ xóa nó. Để giữ lại, hãy mở lại và nhấn Lưu trước.', // D60, for the reviewer
  'copy.logout': 'Đăng xuất và xóa', // D60, for the reviewer
  'copy.queued':
    'Không có kết nối. Bài của bạn đã lưu trên thiết bị này và sẽ tự tải lên khi có mạng trở lại. Bạn có thể rời trang này.', // D60, for the reviewer
  'copy.leftKept': 'Đã giữ trên thiết bị này. Mở lại tại đây để viết tiếp.', // D60, for the reviewer
  'queue.saved': 'Bài nhật ký của bạn đã được tải lên.', // D60, for the reviewer
  'queue.needsYou':
    'Một bài nhật ký trên thiết bị này không tải lên được, vì đã có phiên bản mới hơn hoặc vượt giới hạn. Hãy mở để chọn nội dung muốn giữ.', // D60, for the reviewer
  'queue.open': 'Mở', // D60, for the reviewer
  'queue.waiting': 'Đang chờ tải lên', // D61, for the reviewer

  'history.title': 'Lịch sử',
  'history.empty':
    'Chưa có bản cũ nào. Mỗi lần bạn đăng thay đổi, bản trước đó được giữ ở đây (tối đa 3 bản).',
  'history.version': 'Bản {n}',

  'open.title': 'Lớp',
  'open.empty': 'Tháng này chưa có bài chia sẻ nào',
  'open.noMatch': 'Không có bài nào khớp bộ lọc',
  'open.filters': 'Lọc',
  'open.everyone': 'tất cả',
  'open.authors': 'Tác giả',
  'open.clear': 'Bỏ lọc',

  // For review (added 2026-11-14 with the 課堂 screens).
  'nav.class': 'Cộng đồng', // 2026-12-27, for the reviewer (was Lớp)
  'nav.unread': '{n} chưa đọc',
  'class.title': 'Cộng đồng', // 2026-12-27, for the reviewer
  'class.type': 'Hiển thị',
  'class.typeAll': 'Tất cả',
  'class.typeAnnouncements': 'Thông báo',
  'class.typeDiaries': 'Nhật ký chia sẻ',
  // Class merges review (D42, 2026-12-09): drafted, for the reviewer.
  'class.typeHomework': 'Bài tập',
  'class.typeLeaders': 'Gửi người hướng dẫn',
  'class.emptyHomework': 'Tháng này không có bài tập',
  'class.noMatchHomework': 'Ngày này không có bài tập',
  'class.dayHomework': '{date}, {n} bài tập',
  'class.dayNoHomework': '{date}, không có bài tập',
  'class.emptyLeaders': 'Tháng này không có bài chỉ gửi người hướng dẫn',
  'class.backToMonth': 'Quay lại tháng',
  'class.empty': 'Tháng này không có thông báo hay nhật ký chia sẻ',
  'class.emptyAnnouncements': 'Tháng này không có thông báo',
  'class.noMatch': 'Không có thông báo hay bài nào khớp bộ lọc',
  'class.noMatchAnnouncements': 'Ngày này không có thông báo',
  'class.dayAnnouncements': '{date}, {n} thông báo',
  'class.dayBoth': '{date}, {a} thông báo, {n} bài',
  'class.dayNoAnnouncements': '{date}, không có thông báo',
  'class.dayNone': '{date}, không có thông báo hay bài',
  'class.pinned': 'Đã ghim',
  'class.todo': 'Việc cần làm', // D42, for the reviewer
  'class.drafts': 'Bản nháp',
  'class.draftChip': 'Bản nháp · chưa đăng',
  'class.write': 'Viết', // D42, for the reviewer
  'class.writeTitle': 'Bạn muốn viết gì?', // D42, for the reviewer
  'class.writeAnnouncement': 'Thông báo', // D42, for the reviewer
  'class.writeAnnouncementHint': 'Tin cho mọi người ở đây.', // D53, for the reviewer
  'class.writeHomework': 'Bài tập', // D42, for the reviewer
  'class.writeHomeworkHint': 'Một đề bài để cả lớp trả lời, có thể đặt hạn nộp.', // D42, for the reviewer
  'class.writeEntry': 'Bài viết', // D42, for the reviewer
  'class.writeEntryHint': 'Bài hôm nay của bạn, viết cho mọi người ở đây.', // D53, for the reviewer
  'announcement.chip': 'Thông báo',
  'announcement.edited': 'Đã sửa {time}',
  'announcement.seen': '{read}/{of} người đã đọc',
  'announcement.delete': 'Xoá',
  'announcement.deleteTitle': 'Xoá thông báo này?',
  'announcement.deleteBody': 'Thông báo và mọi trả lời sẽ bị xoá. Không thể hoàn tác.',
  'announcement.deleted': 'Đã xoá thông báo.',
  'announcement.notFound': 'Không tìm thấy thông báo này',
  // For the reviewer (D48): questions under homework.
  'question.none': 'Đặt câu hỏi',
  'question.summary': 'Câu hỏi ({n})',
  'question.label': 'Câu hỏi của bạn',
  'question.send': 'Gửi',
  'reply.none': 'Chưa có trả lời',
  'reply.one': '{n} trả lời',
  'reply.many': '{n} trả lời',
  'reply.label': 'Trả lời',
  'reply.send': 'Trả lời',
  'reply.editLabel': 'Sửa trả lời',
  'reply.save': 'Lưu',
  'reply.delete': 'Xoá',
  'reply.deleteTitle': 'Xoá trả lời này?',
  'reply.deleteBody': 'Không thể hoàn tác.',
  'reply.tooLong': 'Mỗi trả lời tối đa {max} ký tự.',
  'announcementEditor.newTitle': 'Thông báo mới',
  'announcementEditor.editTitle': 'Sửa thông báo',
  'announcementEditor.body': 'Nội dung thông báo',
  'announcementEditor.placeholder': 'Viết điều cả lớp cần biết…',
  'announcementEditor.titleHint': 'Cần có tiêu đề để đăng.',
  'announcementEditor.pin': 'Ghim lên đầu',
  'announcementEditor.pinHint': 'Luôn hiện ở đầu trang Cộng đồng mỗi tháng.',
  'announcementEditor.publish': 'Đăng',
  'announcementEditor.published': 'Đã đăng. Cả lớp đều thấy.',
  'announcementEditor.updated': 'Đã cập nhật thông báo.',
  'announcementEditor.leaveBody':
    'Thông báo này đã đăng: để giữ thay đổi, hãy bấm Cập nhật, cả lớp sẽ thấy bản mới.',

  'nav.myDiary': 'Nhật ký của tôi',
  'nav.waiting': '{n} đang chờ',

  'review.unread': 'Chưa đọc',
  'review.unreadCount': '{n} chưa đọc',
  'review.unreadHeading': 'Chưa đọc',
  'review.unreadHint': 'Gửi hoặc cập nhật trong 90 ngày qua, và bạn chưa đọc từ lúc đó.',
  'review.unreadEmpty': 'Bạn đã đọc hết',
  'review.calendar': 'Lịch',
  'review.dayCount': '{date}, {n} bài',
  'review.dayNone': '{date}, không có bài',
  'review.pageSize': 'Số bài mỗi trang',
  'review.pages': 'Trang',
  'review.page': 'Trang {n}',
  'review.total': '{n} bài',

  'comment.title': 'Lời phê của tôi',
  'comment.edit': 'Sửa lời phê',
  'comment.write': 'Viết lời phê',
  'comment.saveDraft': 'Lưu nháp',
  'comment.body': 'Nội dung lời phê',
  'comment.placeholder': 'Viết lời phê…',
  'comment.submit': 'Gửi lời phê',
  'comment.update': 'Cập nhật lời phê',
  'comment.none': 'Chưa có lời phê.',
  'comment.draft': 'Bản nháp: chỉ bạn thấy được.',
  'comment.submittedAt': 'Đã gửi {time}: ai đọc được bài này đều thấy.',
  'comment.retract':
    'Lưu một lời phê đã gửi thành bản nháp sẽ ẩn nó khỏi mọi người cho đến khi bạn gửi lại.',
  'comment.needsContent': 'Lời phê cần có chữ mới gửi được.', // D44, for the reviewer
  'comment.saved': 'Đã lưu lời phê thành bản nháp.',
  'comment.sent': 'Đã gửi lời phê. Tác giả sẽ thấy nó được đánh dấu là mới.',
  // Everyone comments (D44, 2026-12-10): drafted, for the reviewer.
  'comment.byAuthor': 'Tác giả',
  'comment.add': 'Thêm lời phê',
  'comment.delete': 'Xóa',
  'comment.deleteTitle': 'Xóa lời phê này?',
  'comment.deleteBody': 'Không thể khôi phục.',
  'comment.deleted': 'Đã xóa lời phê.',
  'comment.unpublish': 'Gỡ',
  'comment.unpublishTitle': 'Gỡ lời phê này?',
  'comment.unpublishBody': 'Lời phê sẽ trở về người viết dưới dạng nháp. Họ có thể sửa và gửi lại.',
  'comment.unpublishDone': 'Đã gỡ lời phê.',
  'comment.unpublished': 'Đã bị người quản lý lớp gỡ. Hãy sửa trước khi gửi lại.',
  'limit.comment': 'Hôm nay bạn đã gửi {max} lời phê, đạt giới hạn mỗi ngày.',
  'limit.commentChars': 'Lời phê tối đa {max} ký tự.',

  'unshare.button': 'Ngừng chia sẻ',
  'unshare.title': 'Ngừng chia sẻ?',
  'unshare.body':
    'Các bạn cùng lớp sẽ không đọc được bài này nữa, và bài sẽ không còn được ghim. Tác giả có thể chia sẻ lại sau khi cập nhật.',
  'unshare.done': 'Đã ngừng chia sẻ.',

  'reading.end': 'Đây là bài cuối cùng.',

  'nav.attention': 'Chú ý',
  'nav.users': 'Người dùng',
  'nav.documents': 'Bài viết',

  'users.statusDeleted': 'Đã xóa', // D47, for the reviewer
  'admin.totpOn': 'Đã bật xác thực',
  'admin.actions': 'Thao tác',

  'attention.title': 'Chú ý',
  'attention.open': 'Cần xử lý',
  'attention.handled': 'Đã xử lý',
  'attention.all': 'Tất cả',
  'attention.show': 'Hiển thị',
  'attention.empty': 'Không có tài khoản nào cần chú ý',
  'attention.emailOff': 'Cảnh báo qua email: chưa cài đặt (chỉ hiện ở đây)',
  'attention.emailOn': 'Cảnh báo qua email: đang bật, {n} người nhận',
  'attention.lastSent': 'gửi lần cuối {time}',
  'attention.failing': '{n} gửi thất bại',
  'attention.handledAt': 'Đã xử lý {time}',
  'attention.email.pending': 'Email đang chờ',
  'attention.email.sent': 'Đã gửi email',
  'attention.email.failing': 'Email gửi lỗi',
  'attention.email.gave_up': 'Đã ngừng gửi email',
  'attention.viewActivity': 'Xem hoạt động',
  'attention.signOutAll': 'Đăng xuất mọi nơi',
  'attention.lock': 'Khóa tài khoản',
  'attention.markHandled': 'Đã xử lý',
  'attention.signOutTitle': 'Đăng xuất {name} khỏi mọi thiết bị?',
  'attention.signOutBody': 'Họ sẽ cần đăng nhập lại. Mật khẩu vẫn giữ nguyên.',
  'attention.lockTitle': 'Khóa tài khoản của {name}?',
  'attention.lockBody':
    'Họ bị đăng xuất và không đăng nhập được cho đến khi bạn cấp mã hoặc đặt mật khẩu mới cho họ trong mục Người dùng.', // D51, for the reviewer
  'attention.signedOut': 'Đã đăng xuất mọi nơi.',
  'attention.locked': 'Đã khóa tài khoản.',

  'summary.title': 'Tóm tắt hoạt động',
  'summary.sort': 'Sắp xếp theo',
  'summary.today': 'Hôm nay',
  'summary.week': '7 ngày qua',
  'summary.storage': 'Dung lượng',
  'summary.user': 'Người dùng',
  'summary.entries': 'Mới',
  'summary.submissions': 'Đã gửi',
  'summary.updates': 'Đã cập nhật',
  'summary.counts': 'Báo số',

  'activity.title': 'Hoạt động',
  'activity.titleFor': 'Hoạt động của {name}',
  'activity.hint': 'Chỉ có thời gian và sự kiện, không bao giờ có nội dung đã viết. Lưu 90 ngày.',
  'activity.kind': 'Sự kiện',
  'activity.allKinds': 'Mọi sự kiện',
  'activity.time': 'Thời gian',
  'activity.detail': 'Chi tiết',
  'activity.empty': 'Không có hoạt động',
  'activity.kind.login': 'Đăng nhập',
  'activity.limit': 'Giới hạn: {what}',
  'activity.usage': '{what}: {n} lần',

  'users.title': 'Người dùng',
  'users.new': 'Người dùng mới',
  'users.search': 'Tìm tên, tên đăng nhập hoặc email', // D52, for the reviewer
  'users.searchHint': '? thay cho một ký tự, * thay cho bất kỳ',
  'users.role': 'Vai trò',
  'users.allRoles': 'Mọi vai trò',
  'users.everyone': 'Tất cả',
  'users.name': 'Họ tên',
  'users.status': 'Trạng thái',
  'users.storage': 'Dung lượng',
  'users.created': 'Ngày tạo',
  'users.empty': 'Không có người dùng phù hợp',
  'users.select': 'Chọn {name}',
  'users.selected': 'Đã chọn {n}',
  'users.deleteSelected': 'Xóa các học viên đã chọn',
  'users.deleteSelectedTitle': 'Xóa {n} học viên?',
  'users.deleteBody':
    'Tài khoản của họ sẽ bị đóng vĩnh viễn. Mọi nội dung đã viết vẫn được giữ, kèm tên và nhãn Cựu thành viên.', // D47, for the reviewer
  'users.deleted': 'Đã xóa {n} người dùng.',
  'users.skipped': 'Bỏ qua {n}: không phải học viên, hoặc không thể xóa.',
  'users.setPassword': 'Đặt mật khẩu',
  'users.edit': 'Sửa',
  'users.delete': 'Xóa',
  'users.deleteTitle': 'Xóa {name}?',

  'userForm.newTitle': 'Người dùng mới',
  'userForm.editTitle': 'Sửa người dùng',
  'userForm.username': 'Tên đăng nhập',
  // D52, for the reviewer
  'userForm.usernameHint':
    'Để trống thì hệ thống sẽ tự tạo. Hiện tại họ dùng tên này để đăng nhập. Không thể đổi về sau.',
  'userForm.usernameFixed': 'Không thể đổi tên đăng nhập.',
  'userForm.photo': 'Ảnh',
  'userForm.choosePhoto': 'Chọn ảnh',
  'userForm.removePhoto': 'Xóa ảnh',
  'userForm.photoHint': 'Ảnh được chỉnh thành 300 × 300.',
  'userForm.password': 'Mật khẩu',
  'userForm.generate': 'Tạo tự động (chỉ hiện một lần)',
  'userForm.typed': 'Tự nhập',
  'userForm.save': 'Lưu',
  'userForm.create': 'Tạo người dùng',
  'userForm.saved': 'Đã lưu.',
  'userForm.created': 'Đã tạo người dùng.',
  'userForm.roleChangeNote': 'Đổi vai trò sẽ đăng xuất người dùng này khỏi mọi thiết bị.',
  'userForm.security': 'Bảo mật tài khoản',
  'userForm.newPassword': 'Đặt mật khẩu mới',
  'userForm.passwordNote':
    'Mật khẩu mới đăng xuất người dùng khỏi mọi thiết bị, và mở khóa tài khoản nếu đang bị khóa.', // D51, for the reviewer
  'userForm.removeTotp': 'Gỡ ứng dụng xác thực',
  'userForm.removeTotpTitle': 'Gỡ ứng dụng xác thực của {name}?',
  'userForm.removeTotpBody': 'Họ sẽ cài đặt ứng dụng mới vào lần đăng nhập tới.',
  'userForm.totpRemoved': 'Đã gỡ ứng dụng xác thực.',
  'userForm.danger': 'Xóa tài khoản',
  'userForm.deleteBody':
    'Tài khoản sẽ bị đóng vĩnh viễn, không thể đăng nhập lại. Mọi nội dung đã viết vẫn được giữ, kèm tên và nhãn Cựu thành viên.', // D47, for the reviewer
  'userForm.deletedOne': 'Đã xóa người dùng.',
  'userForm.lastLogin': 'Đăng nhập lần cuối {time}',
  'userForm.neverLoggedIn': 'Chưa từng đăng nhập',

  'password.title': 'Mật khẩu mới',
  'password.once':
    'Hãy ghi lại hoặc sao chép mật khẩu này ngay và đưa cho người dùng. Sau khi đóng sẽ không hiện lại.',
  'password.copy': 'Sao chép',
  'password.copied': 'Đã sao chép',
  'password.done': 'Tôi đã ghi lại',
  'password.set': 'Đã đặt mật khẩu mới.',

  'docs.title': 'Bài viết',
  'docs.hint':
    'Chỉ có tiêu đề, ngày, tác giả và trạng thái: không bao giờ có nội dung hay lời phê.',
  'docs.username': 'Tên hoặc tên đăng nhập của tác giả', // D52, for the reviewer
  'docs.date': 'Ngày',
  'docs.search': 'Tìm',
  'docs.titleCol': 'Tiêu đề',
  'docs.owner': 'Tác giả',
  'docs.state': 'Trạng thái',
  'docs.empty': 'Không có bài phù hợp',
  'docs.deleteTitle': 'Xóa “{title}”?',
  'docs.deleteBody':
    'Bài viết, lịch sử, các đoạn ghi âm và các lời phê của bài sẽ bị xóa ngay, vĩnh viễn. Không thể hoàn tác.',
  'docs.deleted': 'Đã xóa bài.',
  // For review (added 2026-11-14 with the 課堂 screens).
  'docs.announcements': 'Thông báo',
  'docs.noAnnouncements': 'Chưa có thông báo',
  'docs.published': 'Ngày đăng',
  'docs.replies': 'Trả lời',
  'docs.statePublished': 'Đã đăng',
  'docs.announcementPages': 'Trang thông báo',

  // For the reviewer (D40): 持誦 Trì tụng, the tab for whatever the leader sets.
  'nav.count': 'Trì tụng',

  // For the reviewer (D40).
  'count.subtitleGoal': 'Cùng nhau trì tụng, hướng đến {goal} biến.',
  'count.subtitleNoGoal': 'Cùng nhau trì tụng.',
  'count.change': 'Thay đổi',
  'count.autoStopped':
    'Nội dung trì tụng đã thay đổi nên tự động báo số đã tắt. Hãy bật lại nếu bạn muốn dùng cho {name}.',
  // What can be recited (shared/src/count.ts RECITATIONS); one per key, append-only.
  'recitation.great_compassion_mantra': 'Chú Đại Bi',
  'recitation.amitabha': 'Niệm Phật A Di Đà',
  'recitation.guanyin': 'Niệm Bồ Tát Quán Thế Âm',
  'recitation.medicine_buddha_mantra': 'Chú Dược Sư',
  'recitation.heart_sutra': 'Bát Nhã Tâm Kinh',
  'recite.heading': 'Thay đổi nội dung trì tụng',
  'recite.name': 'Trì tụng gì',
  'recite.goal': 'Mục tiêu',
  'recite.goalHint': 'Để trống nếu không đặt mục tiêu.',
  'recite.goalInvalid': 'Nhập số nguyên từ 1 đến {max}, hoặc để trống.',
  'recite.restart': 'Bắt đầu đếm lại từ 0',
  'recite.restartHint': 'Từ hôm nay. Các số đã báo trước đây vẫn được giữ lại.',
  'recite.autoNote': 'Tự động báo số của mọi người sẽ tắt, vì số đã lưu là cho {old}.',
  'recite.save': 'Lưu',
  'recite.saved': 'Đã thay đổi.',
  'recite.unchanged': 'Không có gì thay đổi.',
  'count.total': 'Tổng đã hoàn thành',
  'count.goal': 'Mục tiêu',
  'count.percent': 'Đã hoàn thành {p}%',
  'count.progress': 'Tiến độ chung',
  'count.today': 'Báo số hôm nay: {sum} ({n} người)',
  'count.mine': 'Số biến của tôi',
  'count.number': 'Số biến',
  'count.date': 'Ngày tụng',
  'count.todayChip': 'Hôm nay',
  'count.submit': 'Gửi',
  'count.submitted': 'Đã báo {n} biến.',
  'count.replaces': 'Bạn đã báo {n} cho ngày này; gửi sẽ thay thế số đó.',
  'count.limit': 'Bạn đã báo số {max} lần cho ngày này, đạt giới hạn.',
  'count.auto': 'Tự động báo số',
  'count.autoHint':
    'Mỗi ngày lúc 2:00 giờ Bắc Kinh, số gần nhất của bạn sẽ được báo tự động (trừ khi hôm đó bạn đã báo).',
  'count.autoOn': 'Đã bật tự động báo số.',
  'count.autoOff': 'Đã tắt tự động báo số.',
  'count.latest': 'Báo số gần đây',
  'count.name': 'Họ tên',
  'count.todayCount': 'Hôm nay',
  'count.totalCol': 'Tổng',
  'count.first': 'Lần đầu',
  'count.latestAt': 'Gần nhất',
  'count.autoMark': 'Tự động',
  'count.row': 'Tổng {total} · lần đầu {first} · gần nhất {at}',
  'count.manage': 'Quản lý báo số',

  'countAdmin.title': 'Quản lý báo số',
  'countAdmin.runs': 'Các lần báo số tự động',
  'countAdmin.attention':
    'Lần báo số tự động lúc {time} giờ Bắc Kinh chưa hoàn tất. Hãy xem các lần chạy bên dưới, hoặc chạy ngay.',
  'countAdmin.runNow': 'Chạy ngay',
  'countAdmin.ran': 'Đã chạy báo số tự động.',
  'countAdmin.skipped': 'Đang có một lần chạy khác, nên lần này được bỏ qua.',
  'countAdmin.failed': 'Báo số tự động thất bại; hãy xem các lần chạy.',
  'countAdmin.started': 'Bắt đầu',
  'countAdmin.result': 'Kết quả',
  'countAdmin.noRuns': 'Chưa có lần chạy nào',
  'countAdmin.users': 'Mọi người dùng',
  'countAdmin.saved': 'Số tự động',
  'countAdmin.entries': 'Lần báo',
  'countAdmin.autoFor': 'Tự động báo số cho {name}',
  'countAdmin.deleteEntries': 'Xóa số biến',
  'countAdmin.deleteTitle': 'Xóa số biến của {name}?',
  'countAdmin.deleteBody':
    'Để trống cả hai ngày để xóa toàn bộ số biến của người dùng này. Không thể hoàn tác.',
  'countAdmin.from': 'Từ',
  'countAdmin.to': 'Đến',
  'countAdmin.deleted': 'Đã xóa {n} lần báo số.',

  'account.profile': 'Thông tin cá nhân',
  'account.saveProfile': 'Lưu',
  'account.profileSaved': 'Đã lưu thông tin cá nhân.',
  'account.storage': 'Dung lượng: đã dùng {size}',
  'account.password': 'Đổi mật khẩu',
  'account.currentPassword': 'Mật khẩu hiện tại',
  'account.newPassword': 'Mật khẩu mới',
  'account.confirmPassword': 'Nhập lại mật khẩu mới',
  'account.changePassword': 'Đổi mật khẩu',
  'account.passwordChanged': 'Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.',
  'account.devices': 'Thiết bị đang đăng nhập',
  'account.thisDevice': 'Thiết bị này',
  'account.remembered': 'Đã ghi nhớ',
  'account.lastUsed': 'Dùng lần cuối {time}',
  'account.keepDiary': 'Giữ nhật ký của tôi trên thiết bị này', // D61, for the reviewer
  'account.keepDiaryHint':
    'Giúp bạn mở ứng dụng và đọc bài của mình khi không có kết nối. Hãy tắt trên thiết bị dùng chung: ai mở khóa được thiết bị đều có thể đọc.', // D61, for the reviewer
  'account.signOutDevice': 'Đăng xuất',
  'account.signOutDeviceLabel': 'Đăng xuất {device}',
  'account.signedOutDevice': 'Đã đăng xuất thiết bị đó.',
  'account.authenticator': 'Ứng dụng xác thực',
  'attention.rule.totp_changed': 'Đã đổi ứng dụng xác thực',
  'activity.kind.totp_changed': 'Đã đổi ứng dụng xác thực',
  'account.totpChange': 'Đổi ứng dụng xác thực',
  'account.totpChangeIntro':
    'Dùng khi có điện thoại mới hoặc đổi ứng dụng xác thực. Nhập mật khẩu và một mã từ ứng dụng hiện tại. Ứng dụng cũ vẫn dùng được cho đến khi bạn hoàn tất.',
  'account.totpOldCode': 'Mã 6 chữ số từ ứng dụng hiện tại',
  'account.totpNext': 'Tiếp',
  'account.totpScan': 'Dùng ứng dụng xác thực mới quét mã QR này, rồi nhập mã nó hiện.',
  'account.totpNewCode': 'Mã 6 chữ số từ ứng dụng mới',
  'account.totpConfirm': 'Hoàn tất',
  'account.totpChanged':
    'Đã đổi ứng dụng xác thực và đăng xuất các thiết bị khác. Các quản trị viên khác sẽ thấy việc này trong mục Chú ý.',
  'account.totpReset': 'Nếu mất ứng dụng xác thực, hãy nhờ một quản trị viên khác gỡ nó.',
  'account.totpOn': 'Đã bật ứng dụng xác thực: khi đăng nhập sẽ cần mã của nó.',

  'admin.role.NORMAL_USER': 'Học viên',
  'admin.role.TA': 'Trợ giảng', // D41, for the reviewer
  'admin.role.COURSE_LEADER': 'Người hướng dẫn',
  'admin.role.SYS_ADMIN': 'Quản trị viên',
  'attention.rule.limit_reached': 'Đạt giới hạn mỗi ngày',
  'attention.rule.elevated_activity': 'Hoạt động nhiều bất thường',
  'attention.rule.login_failures': 'Nhiều lần đăng nhập thất bại',
  'attention.rule.new_devices': 'Nhiều thiết bị mới trong một ngày',
  'activity.kind.entry_created': 'Bắt đầu bài',
  'activity.kind.entry_submitted': 'Gửi bài',
  'activity.kind.entry_updated': 'Cập nhật bài',
  'activity.kind.count_entry': 'Báo số',
  'activity.kind.limit_reached': 'Đạt giới hạn',
  'activity.kind.elevated_activity': 'Hoạt động nhiều',
  'activity.kind.login_failed': 'Đăng nhập thất bại',
  'activity.kind.new_device': 'Thiết bị mới',
  'activity.kind.password_changed': 'Đổi mật khẩu',
  'activity.what.create': 'bài mới',
  'activity.what.submit': 'lần gửi đầu',
  'activity.what.update': 'lần cập nhật',
  'activity.what.images': 'ảnh',
  'activity.what.chars': 'độ dài',
  'activity.what.count': 'lần báo số',
  'activity.what.comment': 'lời phê',
  // For review (added 2026-11-14 with announcements).
  'activity.kind.announcement_published': 'Đăng thông báo',
  'activity.kind.announcement_reply': 'Trả lời thông báo',
  'activity.kind.comment_unpublished': 'Gỡ lời phê', // D44, for the reviewer
  'activity.what.announce': 'thông báo',
  'activity.what.reply': 'lần trả lời',
  'activity.reason.password': 'sai mật khẩu',
  'activity.reason.locked': 'tài khoản bị khóa',
  'activity.reason.throttled': 'thử quá nhiều lần',
  'activity.reason.totp': 'sai mã',
  'activity.by.self': 'do người dùng',
  'activity.by.admin': 'do quản trị viên',
  'count.notice.non_digits_removed': 'Chỉ được nhập chữ số; các ký tự khác đã bị xóa.',
  'count.notice.clamped_to_max': 'Mỗi ngày tối đa {max}, nên đã đổi thành {max}.',
  'count.notice.clamped_to_min': 'Ít nhất là {min}, nên đã đổi thành {min}.',
  'countAdmin.status.running': 'Đang chạy',
  'countAdmin.status.ok': 'Xong',
  'countAdmin.status.failed': 'Thất bại',

  'pwa.offline': 'Bạn đang ngoại tuyến. Bạn vẫn có thể viết; những phần khác cần kết nối.', // D61, for the reviewer
  'pwa.update': 'Đã có phiên bản mới.',
  'pwa.reload': 'Tải lại',
  'install.title': 'Thêm vào màn hình chính',
  // For the reviewer (new 2026-11-16).
  'install.open': 'Cách thêm vào màn hình chính',
  'install.why':
    'Khi đã ở trên màn hình chính, Nhật ký tu tập mở ra như một ứng dụng và giữ bạn đăng nhập.',
  'install.button': 'Cài đặt',
  'install.standalone': 'Bạn đang dùng ứng dụng đã cài.',
  'install.ios1': 'Chạm nút Chia sẻ của Safari (hình vuông có mũi tên hướng lên).',
  'install.ios2': 'Kéo xuống và chọn “Thêm vào MH chính”.',
  'install.ios3': 'Chạm “Thêm” ở góc trên bên phải.',
  // For the reviewer (new 2026-11-16).
  'install.android1': 'Chạm menu của trình duyệt (⋮ hoặc ⋯, ở đầu hoặc cuối màn hình).',
  'install.android2': 'Chọn “Thêm vào màn hình chính” hoặc “Cài đặt ứng dụng”.',
  'install.wechat':
    'Không thể cài đặt trong WeChat. Chạm “⋯” ở góc trên bên phải, chọn “Mở bằng trình duyệt”, rồi thêm vào màn hình chính từ đó.',
  // For the reviewer (new 2026-11-16).
  'install.browsers':
    'Trên iPhone hoặc iPad, hãy dùng Safari. Trên điện thoại và máy tính khác, chúng tôi khuyên dùng trình duyệt Chrome, Firefox hoặc Edge. Trình duyệt có sẵn trong WeChat không thể thêm vào màn hình chính.',
  'install.banner': 'Thêm Nhật ký tu tập vào màn hình chính để mở dễ hơn.',
  'install.how': 'Chỉ cho tôi',
  'install.dismiss': 'Không, cảm ơn',

  // TAs and homework (D41, 2026-12-02): drafted, for the reviewer.
  'entry.ta': 'Trợ giảng {name}',
  'audience.homeworkAdmins': 'Người hướng dẫn và trợ giảng',
  // For the reviewer (D48): responses take no comments now, so "và có thể phê" was dropped.
  'audience.homeworkAdminsHint': 'Người hướng dẫn và trợ giảng đọc được.',
  'audience.homeworkClass': 'Người hướng dẫn, trợ giảng và cả lớp',
  'audience.sendTitleHomework': 'Gửi cho người hướng dẫn và trợ giảng?',
  'editor.submittedHomework':
    'Đã lưu. Người hướng dẫn và trợ giảng giờ đã đọc được bài trả lời của bạn.', // 2026-12-10, for the reviewer
  'editor.updatedHomework': 'Đã đăng thay đổi. Người hướng dẫn và trợ giảng giờ thấy bản mới.',
  'announcementEditor.homework': 'Đây là bài tập',
  'announcementEditor.homeworkHint':
    'Học viên trả lời bằng một bài viết; người hướng dẫn và trợ giảng sẽ đọc.',
  'announcementEditor.homeworkFixed': 'Không đổi được sau khi đăng.',
  'announcementEditor.dueOn': 'Hạn nộp',
  'announcementEditor.dueOnHint':
    'Sau ngày này bài không còn được ghim trong Cộng đồng. Học viên vẫn có thể trả lời.',
  'homework.chip': 'Bài tập',
  'homework.due': 'Hạn: {date}',
  'homework.respond': 'Trả lời',
  'homework.continue': 'Viết tiếp',
  // 2026-12-10, for the reviewer
  'homework.mineTitle': 'Bài trả lời của tôi',
  'homework.mine.me': 'Bài trả lời của tôi · Chỉ mình tôi',
  'homework.mine.admins': 'Bài trả lời của tôi · Người hướng dẫn và trợ giảng',
  'homework.mine.class': 'Bài trả lời của tôi · Người hướng dẫn, trợ giảng và cả lớp',
  'homework.savedMe': 'Đã lưu. Chỉ mình bạn xem được bài trả lời.',
  'homework.savedForLater': 'Đã lưu. Người đọc vẫn thấy bản bạn đăng lần trước.',
  'homework.showAll': 'Xem hết',
  'homework.showLess': 'Thu gọn',
  'homework.shared': 'Bài trả lời được chia sẻ: {n}',
  'homework.sharedTitle': 'Bài trả lời được chia sẻ',
  'homework.noShared': 'Chưa có bài trả lời nào được chia sẻ',
  'homework.answering': 'Bài tập: {title}',
  'homework.notFound': 'Không tìm thấy bài tập này.',
  'homework.hide': 'Ẩn', // D42, for the reviewer
  'homework.hideLabel': 'Ẩn {title}', // D42, for the reviewer
  'homework.hidden': 'Đã ẩn. Bài đã về chỗ cũ trong Cộng đồng.', // D42, for the reviewer
  'homework.reviewed': 'Đã xem',
  'homework.state.notSent': 'Chưa trả lời', // 2026-12-10, for the reviewer
  'homework.state.sent': 'Đã trả lời', // 2026-12-10, for the reviewer
  'homework.whoTitle': 'Ai đã trả lời',
  'homework.sentCount': 'Đã trả lời {n}/{of}', // 2026-12-10, for the reviewer
  'homework.reviewedBy': '{names} đã đọc',
  'homework.responsesTitle': 'Bài trả lời',
  'homework.noResponses': 'Chưa có bài trả lời nào', // 2026-12-10, for the reviewer
  'error.not_found': 'Không tìm thấy.',
  'error.validation_failed': 'Một số thông tin chưa đúng. Vui lòng kiểm tra rồi thử lại.',
  'error.payload_too_large': 'Nội dung quá lớn để gửi.',
  'error.not_ready': 'Máy chủ chưa sẵn sàng. Vui lòng thử lại sau ít phút.',
  'error.internal_error': 'Máy chủ gặp lỗi. Vui lòng thử lại sau.',
  'error.unauthorized': 'Bạn đã bị đăng xuất. Vui lòng đăng nhập lại.',
  'error.forbidden': 'Bạn không được phép làm việc này.',
  'error.invalid_transition': 'Không thể làm việc này ở trạng thái hiện tại.',
  'error.not_submitted': 'Cần gửi bài trước đã.',
  'error.unshared_by_leader':
    'Người hướng dẫn đã ngừng chia sẻ bài này. Hãy đăng một thay đổi để chia sẻ lại.',
  'error.has_comments': 'Bài này đã có lời phê nên không thể trở lại Chỉ mình tôi.',
  'error.homework_answered': 'Bạn đã trả lời bài tập này rồi, nên bài đã được mở.',
  'error.day_has_entry': 'Bạn đã có bài hôm nay, nên bài đã được mở.', // D43, for the reviewer
  'error.day_has_shared_entry': 'Bạn đã có một bài ở đó cho ngày đó.', // D53, for the reviewer
  'error.entry_changed': 'Bài này đã được lưu từ thiết bị khác kể từ khi bạn mở nó.', // D60, for the reviewer
  'error.comment_unpublished': 'Người quản lý lớp đã gỡ lời phê này. Hãy sửa trước khi gửi lại.', // D44, for the reviewer
  'error.invalid_credentials': 'Sai tên đăng nhập, mật khẩu hoặc mã, hoặc tài khoản đang bị khóa.', // D51, for the reviewer
  'error.captcha_failed': 'Câu trả lời xác minh sai hoặc đã hết hạn. Đây là hình mới.',
  'error.username_taken': 'Tên đăng nhập này đã có người dùng.',
  'error.email_taken': 'Địa chỉ email này đã được dùng.',
  'error.totp_required': 'Vui lòng nhập mã xác thực trước.',
  'error.totp_invalid': 'Mã sai hoặc đã dùng rồi. Vui lòng chờ mã tiếp theo.',
  'error.csrf_failed': 'Kết nối đã hết hạn. Vui lòng tải lại trang.',
  'error.rate_limited': 'Thử quá nhiều lần. Vui lòng thử lại sau.',
  'error.last_admin': 'Luôn phải có ít nhất hai quản trị viên. Hãy thêm một người trước.',
  'error.wrong_password': 'Mật khẩu hiện tại không đúng.',
  'error.self_action': 'Bạn không thể làm việc này với tài khoản của chính mình.',
  'error.limit_reached': 'Đã đạt giới hạn sử dụng.',
  'error.too_large': 'Nội dung hoặc ảnh quá lớn.',
  'error.translation_unavailable': 'Máy chủ này chưa bật chức năng dịch.',
  'error.translation_failed': 'Dịch vụ dịch gặp lỗi. Vui lòng thử lại sau.',
  'error.translation_timeout': 'Dịch vụ dịch không phản hồi. Vui lòng thử lại sau.',
  'error.network_error': 'Không kết nối được máy chủ. Vui lòng kiểm tra kết nối.',

  // Several classes and Everyone (D53, 2026-12-27): drafted, for the reviewer.
  'class.tabs': 'Các lớp',
  'class.everyone': 'Mọi người',
  'place.mine': 'lớp của bạn',
  'place.named': 'lớp {name}',
  'place.everyone': 'tất cả các lớp',
  'chip.classNamed': 'Người hướng dẫn và lớp {name}',
  'chip.visibleClassNamed': 'Người hướng dẫn và lớp {name} xem được',
  'chip.everyone': 'Mọi người',
  'chip.visibleEveryone': 'Mọi người xem được',
  'audience.everyoneHint': 'Mọi người ở tất cả các lớp đọc được bài này và các lời phê đã gửi.',
  'announcementEditor.for': 'Gửi đến {place}.',
  'members.count': 'Thành viên ({n})',
  'members.none': 'Lớp này chưa có ai.',
  'members.addAnyone': 'Thêm người',
  'members.usernameHint': 'Đúng tên đăng nhập của họ. Họ phải có tài khoản rồi.',
  'members.add': 'Thêm',
  'members.added': '{name} đã ở trong lớp.',
  'members.noUser': 'Không có tài khoản nào với tên đăng nhập này.',
  'members.roleOf': 'Vai trò của {name}',
  'members.roleSaved': 'Đã lưu vai trò.',
  'members.remove': 'Xóa khỏi lớp',
  'members.removeTitle': 'Xóa {name} khỏi lớp này?',
  'members.removeBody':
    'Họ vẫn giữ tài khoản và bài viết. Bài đã chia sẻ với lớp vẫn ở lại; người hướng dẫn của lớp sẽ không còn thấy bài chỉ gửi cho người hướng dẫn.',
  'members.removed': '{name} không còn ở trong lớp.',
  'classes.title': 'Lớp',
  'classes.about':
    'Tạo lớp ở đây, rồi mở từng lớp để chọn người hướng dẫn và trợ giảng. Họ mời học viên vào bằng liên kết. “Mọi người” gồm tất cả thành viên nên không có trong danh sách.',
  'classes.name': 'Lớp',
  'classes.newName': 'Tên lớp mới',
  'classes.create': 'Tạo lớp',
  'classes.created': 'Đã tạo lớp. Mở lớp để thêm người hướng dẫn.',
  'classes.none': 'Chưa có lớp nào.',
  'classes.rename': 'Đổi tên',
  'classes.renamed': 'Đã đổi tên lớp.',
  'classes.leaders': 'Người hướng dẫn',
  'classes.tas': 'Trợ giảng',
  'classes.students': 'Học viên',
  'userForm.rolePerClass': 'Vai trò thuộc về từng lớp. Hãy đổi ở trang của lớp:',
  'userForm.noClass': 'Chưa vào lớp nào',
  'userForm.classMissing': 'Hãy chọn lớp mà họ hướng dẫn hoặc trợ giảng.',
  'error.class_name_taken': 'Đã có lớp khác dùng tên này.',
  'error.already_member':
    'Người này đã là người hướng dẫn hoặc trợ giảng của lớp. Chỉ quản trị viên mới đổi được.',
  'class.archive': 'Lưu trữ',
  'class.archiveTitle': 'Các lớp đã lưu trữ',
  'class.archiveEmpty': 'Không có lớp nào đã lưu trữ.',
  'class.archivedNote':
    'Lớp {name} đã được lưu trữ. Bạn vẫn đọc và bình luận được, nhưng không đăng bài mới ở đây.',
  'classes.archived': 'Đã lưu trữ',
  'classes.finish': 'Lưu trữ hoặc xóa',
  'classes.finishHint':
    'Lưu trữ lớp đã kết thúc. Chỉ xóa lớp tạo nhầm: lớp đã có bài viết thì không xóa được.',
  'classes.archive': 'Lưu trữ lớp',
  'classes.archiveTitle': 'Lưu trữ lớp {name}?',
  'classes.archiveBody':
    'Lớp sẽ chuyển từ thẻ của các thành viên sang mục Lưu trữ. Họ vẫn đọc được nhưng không đăng bài mới, và người hướng dẫn của lớp không nhận nhật ký mới nữa. Bạn có thể khôi phục.',
  'classes.archivedDone': 'Đã lưu trữ lớp.',
  'classes.restore': 'Khôi phục',
  'classes.restored': 'Đã khôi phục lớp.',
  'classes.delete': 'Xóa lớp',
  'classes.deleteTitle': 'Xóa lớp {name}?',
  'classes.deleteBody':
    'Không thể hoàn tác. Thành viên vẫn giữ tài khoản nhưng mất vai trò trong lớp này.',
  'classes.deleted': 'Đã xóa lớp.',
  'error.class_archived': 'Lớp này đã được lưu trữ nên không đăng bài mới được.',
  'error.class_not_empty': 'Lớp này đã có bài viết nên không xóa được. Hãy lưu trữ lớp.',
  'nav.manage': 'Quản lý', // D50/D51, for the reviewer
  'manage.sections': 'Các mục quản lý', // D50/D51, for the reviewer
  'manage.secondAdmin':
    'Bạn là quản trị viên duy nhất. Hãy thêm một người nữa, để có người giúp bạn đăng nhập lại nếu mất mật khẩu hoặc ứng dụng xác thực.', // D50/D51, for the reviewer
  'userForm.sysAdminHint':
    'Quản lý tài khoản và lớp, ngoài vai trò ở trên. Quyền này không cho xem nhật ký của ai.', // D50/D51, for the reviewer
  'userForm.sysAdminOn':
    'Khi lưu, họ bị đăng xuất khỏi mọi thiết bị và nhận mật khẩu mới, chỉ hiện một lần. Họ sẽ thiết lập ứng dụng xác thực ở lần đăng nhập tới.', // D50/D51, for the reviewer
  'password.stronger':
    'Mật khẩu của bạn chưa đủ mạnh cho quản trị viên. Hãy chọn mật khẩu mạnh hơn.', // D50/D51, for the reviewer
  'password.later': 'Để sau', // D50/D51, for the reviewer
  'password.sysAdminHint': 'Ít nhất 14 ký tự. Vài từ không liên quan đến nhau là tốt.', // D50/D51, for the reviewer
  'password.problem.short': 'Mật khẩu của quản trị viên cần ít nhất 14 ký tự', // D50/D51, for the reviewer
  'password.problem.simple': 'Quá đơn giản: tránh ký tự lặp lại hoặc liền nhau', // D50/D51, for the reviewer
  'password.problem.common': 'Mật khẩu này gồm những từ quá phổ biến', // D50/D51, for the reviewer
  'password.problem.personal': 'Đừng dùng tên, tên đăng nhập hoặc email', // D50/D51, for the reviewer
  'error.weak_password': 'Mật khẩu này chưa đủ mạnh cho quản trị viên.', // D50/D51, for the reviewer
  'activity.kind.role_changed': 'Đã đổi vai trò', // D50/D51, for the reviewer
  'activity.role.none': 'rời lớp', // D50/D51, for the reviewer
  'activity.role.sys_admin': 'bật quyền quản trị viên', // D50/D51, for the reviewer
  'activity.role.not_sys_admin': 'tắt quyền quản trị viên', // D50/D51, for the reviewer
  'activity.byUser': 'bởi {name}', // D50/D51, for the reviewer
  'auth.emailOrUsername': 'Email hoặc tên đăng nhập', // D51, for the reviewer
  'auth.continue': 'Tiếp tục', // D51, for the reviewer
  'auth.enterPassword': 'Nhập mật khẩu hoặc mã', // D51, for the reviewer
  'auth.usePassword': 'Dùng mật khẩu', // D51, for the reviewer
  'auth.otherEmail': 'Dùng email khác', // D51, for the reviewer
  'auth.otherWay': 'Quay lại bước đầu', // D51, for the reviewer
  'code.sent': 'Nhập mã 6 chữ số gửi tới {email}. Mã chỉ dùng một lần, trong vòng 10 phút.', // D51, for the reviewer
  'code.again': 'Gửi mã khác', // D51, for the reviewer
  'code.againIn': 'Gửi mã khác ({n} giây)', // D51, for the reviewer
  'details.title': 'Hoàn tất thông tin của bạn', // D51, for the reviewer
  'details.intro': 'Vui lòng điền phần còn thiếu trước khi tiếp tục.', // D51, for the reviewer
  'confirmEmail.title': 'Xác nhận email của bạn', // D51, for the reviewer
  'confirmEmail.intro':
    'Chúng tôi sẽ gửi mã 6 chữ số tới {email}. Sau khi xác nhận, bạn có thể đăng nhập bằng email này.', // D51, for the reviewer
  'confirmEmail.send': 'Gửi mã cho tôi', // D51, for the reviewer
  'confirmEmail.submit': 'Xác nhận', // D51, for the reviewer
  'confirmEmail.change': 'Đổi email', // D51, for the reviewer
  'confirmEmail.done': 'Đã xác nhận email.', // D51, for the reviewer
  'confirmEmail.notYet': '{email} chưa được xác nhận.', // D51, for the reviewer
  'confirmEmail.changing': '{email} chưa được xác nhận. Cho đến lúc đó, {current} vẫn dùng được.', // D51, for the reviewer
  'users.unconfirmed': 'Email chưa xác nhận', // D51, for the reviewer
  'users.noEmail': 'Không có email', // D51, for the reviewer
  'attention.rule.sys_admin_recovered': 'Đăng nhập của quản trị viên được đặt lại', // D51, for the reviewer
  'activity.kind.email_confirmed': 'Đã xác nhận email', // D51, for the reviewer
  'activity.reason.code': 'sai mã gửi qua email', // D51, for the reviewer
  'activity.emailChanged': 'thay cho email trước', // D51, for the reviewer
  'error.code_invalid': 'Mã không đúng hoặc đã hết hạn.', // D51, for the reviewer
  'error.email_unavailable': 'Máy chủ này không gửi được email, vui lòng dùng mật khẩu.', // D51, for the reviewer
  'auth.passwordOrCode': 'Mật khẩu hoặc mã', // D51, for the reviewer
  'issue.button': 'Cấp mã', // D51, for the reviewer
  'issue.title': 'Cấp mã đăng nhập cho {name}?', // D51, for the reviewer
  'issue.body':
    'Mã giúp họ đăng nhập không cần mật khẩu, một lần, trong vòng {days} ngày, và thay cho mã trước đó. Hãy chắc chắn bạn đang liên lạc đúng người: ai có mã đều mở được nhật ký của họ. Họ sẽ thấy mã do bạn cấp.', // D51, for the reviewer
  'issue.unlocks': 'Mã cũng mở khóa tài khoản, và mật khẩu cũ không dùng được nữa.', // D51, for the reviewer
  'issue.ready': 'Mã cho {name}', // D51, for the reviewer
  'issue.once': 'Hãy sao chép tin nhắn này và gửi cho họ. Sau khi đóng sẽ không hiện lại.', // D51, for the reviewer
  'issue.message':
    '{app}\n{url}\nTên đăng nhập: {username}\nMã: {code}\nNhập mã vào ô mật khẩu. Mã dùng được một lần, đến {until}.', // D51, for the reviewer
  'issue.copy': 'Sao chép tin nhắn', // D51, for the reviewer
  'issue.copyFailed': 'Không sao chép được. Hãy chọn đoạn chữ và tự sao chép.', // D51, for the reviewer
  'issue.done': 'Tôi đã gửi', // D51, for the reviewer
  'issued.title': 'Mã đăng nhập đã cấp cho bạn', // D51, for the reviewer
  'issued.made': '{name} đã cấp một mã đăng nhập cho tài khoản của bạn lúc {when}.', // D51, for the reviewer
  'issued.used': 'Mã đã được dùng trên {device}, {when}.', // D51, for the reviewer
  'issued.unused': 'Chưa dùng.', // D51, for the reviewer
  'issued.notYou': 'Nếu bạn không yêu cầu, hãy báo cho quản trị viên.', // D51, for the reviewer
  'issued.addEmail': 'Thêm email trong mục Tôi để lần sau tự đăng nhập.', // D51, for the reviewer
  'issued.ok': 'Đã hiểu', // D51, for the reviewer
  'members.helpRequested': 'Quên mật khẩu', // D51, for the reviewer
  'users.help': 'Cần giúp ({n})', // D51, for the reviewer
  'users.locked': 'Đã khóa', // D51, for the reviewer
  'activity.kind.code_issued': 'Đã cấp mã đăng nhập', // D51, for the reviewer
  'members.title': 'Thành viên', // D55, for the reviewer
  'members.newest': 'Người mới nhất ở trên cùng.', // D55, for the reviewer
  'members.joined': 'Vào lớp {when}', // D55, for the reviewer
  'members.joinedByLink': 'Vào lớp bằng liên kết {when}', // D55, for the reviewer
  'members.removeLinkOpen':
    'Liên kết mời vẫn đang mở nên họ có thể vào lại. Nếu không muốn vậy, hãy đóng liên kết trước.', // D55, for the reviewer
  'invite.title': 'Liên kết mời', // D55, for the reviewer
  'invite.about':
    'Tạo liên kết để mọi người vào lớp này với vai trò học viên. Liên kết dùng được 7 ngày hoặc đến khi bạn đóng.', // D55, for the reviewer
  'invite.places': 'Số người có thể vào', // D55, for the reviewer
  'invite.placesHint': 'Nhiều hơn dự kiến vài người, phòng khi nhầm lẫn.', // D55, for the reviewer
  'invite.placesInvalid': 'Nhập một số từ 1 đến {max}', // D55, for the reviewer
  'invite.make': 'Tạo liên kết', // D55, for the reviewer
  'invite.scan':
    'Quét bằng camera điện thoại để vào lớp. Ai có mã này đều vào được, nên chỉ chia sẻ với lớp của bạn.', // D55, for the reviewer
  'invite.qr': 'Mã QR của liên kết mời', // D55, for the reviewer
  'invite.joined': '{n}/{places} người đã vào', // D55, for the reviewer
  'invite.full': 'Liên kết đã đủ người. Nếu còn thiếu ai, hãy tăng số người bên dưới.', // D55, for the reviewer
  'invite.until': 'Dùng được đến {when}', // D55, for the reviewer
  'invite.save': 'Lưu thành ảnh', // D55, for the reviewer
  'invite.copy': 'Sao chép liên kết', // D55, for the reviewer
  'invite.copied': 'Đã sao chép liên kết.', // D55, for the reviewer
  'invite.copyFailed': 'Không sao chép được liên kết. Hãy lưu ảnh thay thế.', // D55, for the reviewer
  'invite.close': 'Đóng liên kết', // D55, for the reviewer
  'invite.closeTitle': 'Đóng liên kết này?', // D55, for the reviewer
  'invite.closeBody':
    'Không ai vào bằng liên kết này được nữa, kể cả người đang làm dở. Người đã vào vẫn ở lại. Bạn có thể tạo liên kết mới.', // D55, for the reviewer
  'invite.closed': 'Đã đóng liên kết.', // D55, for the reviewer
  'invite.change': 'Đổi số người', // D55, for the reviewer
  'invite.changed': 'Đã đổi số người.', // D55, for the reviewer
  'invite.noEmail':
    'Máy chủ này không gửi được email nên chỉ người đã đăng nhập mới vào lớp bằng liên kết được.', // D55, for the reviewer
  'join.title': 'Vào lớp {class}', // D55, for the reviewer
  'join.as': 'Bạn đang đăng nhập là {name}.', // D55, for the reviewer
  'join.join': 'Vào lớp', // D55, for the reviewer
  'join.notMe': 'Tôi là người khác', // D55, for the reviewer
  'join.emailHint':
    'Chúng tôi sẽ gửi mã tới đây. Nếu bạn đã có tài khoản, hãy dùng email của tài khoản đó.', // D55, for the reviewer
  'join.password': 'Tôi đăng nhập bằng mật khẩu', // D55, for the reviewer
  'join.details': 'Email đã được xác nhận. Hãy cho lớp biết bạn là ai.', // D55, for the reviewer
  'join.tooLate': 'Đã quá thời gian, vui lòng bắt đầu lại với email của bạn.', // D55, for the reviewer
  'join.again': 'Bắt đầu lại', // D55, for the reviewer
  'join.already': 'Bạn đã ở trong lớp {class}', // D55, for the reviewer
  'join.done': 'Bạn đã vào lớp {class}', // D55, for the reviewer
  'join.open': 'Mở lớp', // D55, for the reviewer
  'join.openApp': 'Mở ứng dụng', // D55, for the reviewer
  'join.signInAgain':
    'Ứng dụng trên màn hình chính có thể yêu cầu bạn đăng nhập thêm một lần. Hãy dùng cùng email.', // D55, for the reviewer
  'join.closedTitle': 'Liên kết này không còn dùng được', // D55, for the reviewer
  'join.closed':
    'Liên kết đã đóng hoặc hết hạn. Hãy xin người hướng dẫn hoặc trợ giảng của lớp một liên kết mới.', // D55, for the reviewer
  'join.full':
    'Liên kết đã đủ người. Hãy báo người hướng dẫn hoặc trợ giảng của lớp để họ thêm chỗ.', // D55, for the reviewer
  'join.noEmail':
    'Máy chủ hiện không gửi được email. Hãy báo người hướng dẫn hoặc trợ giảng của lớp.', // D55, for the reviewer
  'join.wechatTitle': 'Hãy mở bằng trình duyệt', // D55, for the reviewer
  'join.wechat':
    'Chạm “⋯” ở góc trên bên phải, chọn “Mở bằng trình duyệt”, rồi vào lớp từ đó. Đăng nhập trong WeChat sẽ không có hiệu lực ở trình duyệt.', // D55, for the reviewer
  'join.wechatStay': 'Vẫn tiếp tục ở đây', // D55, for the reviewer
  'error.invite_closed': 'Liên kết mời này đã đóng hoặc hết hạn.', // D55, for the reviewer
  'error.invite_full': 'Liên kết mời này đã đủ người.', // D55, for the reviewer

  // Practices (D59). The names below are the wording given with the request; don't reword them.
  'practice.label': 'Pháp tu', // D59, for the reviewer
  'practice.ask': 'Bài này nói đến những pháp tu nào?', // D59, for the reviewer
  'practice.more': '+ {n} pháp tu nữa', // D59, for the reviewer
  'practice.worship_buddhas': 'Lễ kính chư Phật',
  'practice.praise_tathagatas': 'Xưng tán Như Lai',
  'practice.make_offerings': 'Quảng tu cúng dường',
  'practice.repent_obstacles': 'Sám hối nghiệp chướng',
  'practice.rejoice_in_merit': 'Tùy hỷ công đức',
  'practice.request_dharma_wheel': 'Thỉnh chuyển Pháp luân',
  'practice.beseech_buddhas_remain': 'Thỉnh Phật trụ thế',
  'practice.follow_buddhas': 'Thường tùy Phật học',
  'practice.conform_with_beings': 'Hằng thuận chúng sanh',
  'practice.transfer_merit': 'Phổ giai hồi hướng',
  'practice.bodhi_mind': 'Tâm Bồ-đề',
};
