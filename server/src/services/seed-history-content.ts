/**
 * Text for the seed's history (seed-history.ts): diary themes, comments, homework topics with responses and
 * questions, and the notices a term brings. English first, with Chinese and Vietnamese mixed in, so translation
 * has work in every direction. Development data only.
 */

export type Lang = 'en' | 'zh' | 'vi';

/** A diary theme: one title is picked, then two or three of its lines. */
export interface Theme {
  readonly titles: readonly string[];
  readonly lines: readonly string[];
}

export const THEMES: Readonly<Record<Lang, readonly Theme[]>> = {
  en: [
    {
      titles: ['Morning practice', 'Sitting before work', 'An early start'],
      lines: [
        'Woke before the alarm and sat for half an hour.',
        'The house was still dark and quiet; the mind settled faster than usual.',
        'Recited 108 times before breakfast, slowly, counting on the beads.',
        'Sleepy at first, but the last ten minutes were clear.',
        'Lit a stick of incense and bowed three times before sitting.',
      ],
    },
    {
      titles: ['Evening recitation', 'Before bed', 'Ending the day'],
      lines: [
        'Recited for twenty minutes after the dishes were done.',
        'Tired after work, so I recited lying down rather than skip it.',
        'Looked back over the day: two moments of impatience, one of kindness.',
        'My voice was hoarse, so I recited silently.',
        'The neighbours were loud tonight; I let the noise be part of the practice.',
      ],
    },
    {
      titles: ['A wandering mind', 'Distracted today', 'Thoughts everywhere'],
      lines: [
        'Planned tomorrow’s meeting three times in one sitting.',
        'Every time I noticed, I came back to the name. That is the practice, I suppose.',
        'Gave up after fifteen minutes and walked instead, which helped.',
        'The phone buzzed and I checked it. Next time it goes in another room.',
        'A song stuck in my head the whole time. I smiled at it eventually.',
      ],
    },
    {
      titles: ['With my family', 'A visit home', 'Family dinner'],
      lines: [
        'My sister asked what I do when I sit. I didn’t explain it well.',
        'Cooked for my parents and listened more than I talked.',
        'My son sat with me for five minutes, then went to play.',
        'An old argument came up at dinner; I noticed my face getting hot and kept quiet.',
        'Called my grandmother. She recited with me over the phone.',
      ],
    },
    {
      titles: ['A hard day at work', 'Deadlines', 'Work and practice'],
      lines: [
        'Recited quietly on the train to stop rehearsing the argument with my manager.',
        'Took three breaths before answering an angry email. It went better than it would have.',
        'Too busy to sit, so I tried to keep the name in mind between tasks.',
        'Stayed late again. Practice was five minutes before sleep, but I kept it.',
        'A colleague was unkind; I wished them well and meant it, mostly.',
      ],
    },
    {
      titles: ['Walking practice', 'In the park', 'A slow walk'],
      lines: [
        'Walked slowly by the river and recited with each step.',
        'The trees are turning; I stopped for a long time under one of them.',
        'Rain on the umbrella, the name in my mind, nowhere to be.',
        'Walked to the market instead of driving and kept the beads in my pocket.',
        'An old man was feeding birds. We nodded to each other.',
      ],
    },
    {
      titles: ['Unwell', 'A cold', 'Resting'],
      lines: [
        'In bed with a fever. Recited a little when awake.',
        'Couldn’t sit, so I listened to a recording of the chanting.',
        'Being sick makes me impatient. Watching that impatience was today’s practice.',
        'Feeling better; sat for ten minutes, gently.',
      ],
    },
    {
      titles: ['Reading the sutra', 'Study', 'A line from the reading'],
      lines: [
        'Read the Heart Sutra slowly, one line per breath.',
        'One phrase stayed with me all day: “no hindrance in the mind.”',
        'Read a commentary on the Amitabha Sutra; most of it went over my head.',
        'Copied a page of the sutra by hand. My handwriting is terrible but it was calming.',
        'Read the passage for Saturday twice and wrote down a question.',
      ],
    },
    {
      titles: ['Group practice', 'Saturday session', 'Practising together'],
      lines: [
        'Saturday’s group practice online. Good to see familiar faces.',
        'The leader’s talk on patience was exactly what I needed this week.',
        'Reciting with others is easier; my own voice disappears into everyone’s.',
        'My connection dropped twice, but I kept reciting with the screen frozen.',
        'Stayed after the session to talk with two classmates.',
      ],
    },
    {
      titles: ['Grateful', 'Small things', 'Thankful today'],
      lines: [
        'Grateful for a quiet hour and a cup of tea.',
        'A stranger held the door and smiled. Small things.',
        'Thankful for this class and for everyone who writes here.',
        'My knee has stopped hurting when I sit. I hadn’t noticed until today.',
      ],
    },
    {
      titles: ['Patience', 'Anger', 'Catching myself'],
      lines: [
        'Snapped at my partner over nothing, then apologised. Recited afterwards.',
        'Stuck in traffic for an hour; recited instead of honking.',
        'Noticed anger as heat in the chest before the words came. Progress.',
        'Waited in a long queue and tried not to look at my phone.',
      ],
    },
    {
      titles: ['Travelling', 'On the road', 'Away from home'],
      lines: [
        'Hotel room, no shrine, just the beads and a chair by the window.',
        'Recited on the plane until I fell asleep.',
        'Visited a small temple in the old town and bowed for the class.',
        'Different time zone; practised at strange hours but practised.',
      ],
    },
    {
      titles: ['Starting again', 'Back after a break', 'After a gap'],
      lines: [
        'Missed almost a week. No guilt, just starting again today.',
        'Five minutes only, as the leader suggested. It was enough to begin.',
        'Hard to come back after the holiday, but the cushion was still there.',
        'I keep stopping and starting. Maybe that is normal.',
      ],
    },
    {
      titles: ['Day of practice', 'A long day of sitting', 'Retreat day'],
      lines: [
        'Seven hours of sitting, walking and reciting with the class.',
        'The afternoon was hard; my legs ached and my mind kept leaving.',
        'Silent lunch. I tasted the rice properly for once.',
        'By the last session there was a calm I hadn’t felt in months.',
      ],
    },
    {
      titles: ['Helping out', 'Doing something for others', 'Volunteering'],
      lines: [
        'Helped at the food bank this morning; recited while packing boxes.',
        'Drove a neighbour to the hospital and recited in the waiting room.',
        'Gave my seat on the bus to a pregnant woman. She looked surprised.',
        'Taught my niece to fold paper lotuses for the shrine.',
      ],
    },
  ],
  zh: [
    {
      titles: ['早課', '清晨念佛'],
      lines: [
        '五點半起床，念佛四十分鐘。',
        '天還沒亮，心比平常安靜。',
        '拜了三拜才坐下，覺得比較收攝。',
        '一開始很睏，最後十分鐘念得很清楚。',
      ],
    },
    {
      titles: ['晚上念佛', '睡前功課'],
      lines: [
        '下班很累，還是念了二十分鐘。',
        '回顧今天：兩次不耐煩，一次有耐心。',
        '喉嚨不舒服，就默念。',
        '鄰居很吵，就把聲音也當成功課。',
      ],
    },
    {
      titles: ['妄念紛飛', '心很散'],
      lines: [
        '一坐下就開始想明天的工作。',
        '每次發現跑掉了，就回到佛號上。',
        '坐不住，改成經行，好一點。',
        '手機響了忍不住去看，下次放到別的房間。',
      ],
    },
    {
      titles: ['家人', '回家吃飯'],
      lines: [
        '陪父母吃飯，多聽少說。',
        '妹妹問我打坐在做什麼，我說不太清楚。',
        '奶奶在電話裡跟我一起念佛。',
        '飯桌上又提起舊事，我感覺臉發熱，就沒有說話。',
      ],
    },
    {
      titles: ['工作壓力', '忙碌的一天'],
      lines: [
        '在地鐵上默念佛號，不再反覆想跟主管的爭執。',
        '回覆那封生氣的郵件前，先深呼吸三次。',
        '太忙沒時間坐，就在工作之間提起佛號。',
        '又加班到很晚，睡前念了五分鐘，也算沒斷。',
      ],
    },
    {
      titles: ['共修', '週六共修'],
      lines: [
        '週六線上共修，看到熟悉的同學很歡喜。',
        '導師講忍辱，正好是我這週需要的。',
        '跟大家一起念比較容易，自己的聲音融在大家的聲音裡。',
        '網路斷了兩次，畫面停住，我還是繼續念。',
      ],
    },
    {
      titles: ['讀經', '抄經'],
      lines: [
        '慢慢讀《心經》，一呼吸一句。',
        '「心無罣礙」這句話整天都在心裡。',
        '抄了一頁經，字不好看，但心很靜。',
        '把週六要讀的段落讀了兩遍，記下一個問題。',
      ],
    },
    {
      titles: ['感恩', '小事'],
      lines: [
        '感恩有一個安靜的小時和一杯茶。',
        '陌生人幫我開門，笑了一下。',
        '感恩這個班，感恩每一位在這裡寫的同學。',
        '打坐時膝蓋不痛了，今天才發現。',
      ],
    },
  ],
  vi: [
    {
      titles: ['Niệm Phật buổi sáng', 'Thức dậy sớm'],
      lines: [
        'Con dậy lúc năm giờ, niệm Phật nửa tiếng trước khi đi làm.',
        'Trời còn tối, nhà yên tĩnh, tâm lắng xuống nhanh hơn.',
        'Lạy Phật ba lạy rồi mới ngồi.',
        'Lúc đầu buồn ngủ, nhưng mười phút cuối rất tỉnh.',
      ],
    },
    {
      titles: ['Gia đình', 'Bữa cơm tối'],
      lines: [
        'Nấu cơm cho bố mẹ, con nghe nhiều hơn nói.',
        'Con gái ngồi niệm Phật với con được năm phút.',
        'Bà ngoại niệm Phật với con qua điện thoại.',
        'Chuyện cũ lại được nhắc đến, con thấy nóng mặt nhưng giữ im lặng.',
      ],
    },
    {
      titles: ['Công việc', 'Một ngày bận rộn'],
      lines: [
        'Niệm Phật thầm trên xe buýt để khỏi nghĩ mãi về cuộc họp.',
        'Hít thở ba lần trước khi trả lời một email khó chịu.',
        'Bận quá không ngồi được, con giữ câu niệm Phật trong lúc làm việc.',
        'Về muộn, trước khi ngủ niệm được năm phút.',
      ],
    },
    {
      titles: ['Đi chùa', 'Ngày rằm'],
      lines: [
        'Hôm nay đi chùa cùng mẹ, tụng kinh buổi sáng.',
        'Chùa đông người nhưng lòng con thấy yên.',
        'Con dâng hoa và cầu nguyện cho cả lớp.',
        'Ăn cơm chay ở chùa, ăn chậm và biết ơn.',
      ],
    },
    {
      titles: ['Tâm loạn', 'Khó tập trung'],
      lines: [
        'Ngồi xuống là nghĩ đến việc ngày mai.',
        'Mỗi lần nhận ra, con lại trở về với câu niệm Phật.',
        'Không ngồi được nên con đi kinh hành, thấy đỡ hơn.',
        'Điện thoại rung và con đã xem. Lần sau con để ở phòng khác.',
      ],
    },
    {
      titles: ['Biết ơn', 'Những điều nhỏ'],
      lines: [
        'Biết ơn một giờ yên tĩnh và một tách trà.',
        'Biết ơn lớp học và các bạn đã chia sẻ ở đây.',
        'Một người lạ mỉm cười với con trên đường.',
        'Đầu gối không còn đau khi ngồi nữa.',
      ],
    },
  ],
};

/** A class admin's comment on an entry or a homework response. Leaders write English or Chinese. */
export const ADMIN_COMMENTS: Readonly<Record<'en' | 'zh', readonly string[]>> = {
  en: [
    'Thank you for writing this so honestly.',
    'Coming back each time you notice is the whole practice. Well done.',
    'Five minutes kept is better than an hour planned.',
    'Notice the impatience without arguing with it. It passes.',
    'Good. Keep the practice small and steady.',
    'This is what the practice is for: the ordinary days.',
    'Rest is part of practice too. Look after yourself.',
    'A lovely observation. Could you bring it to Saturday’s session?',
    'Try reciting a little slower; let each sound finish.',
    'That moment of keeping quiet at dinner is real progress.',
    'Don’t worry about the gap. Starting again is the skill.',
    'Thank you. Reading this made my day.',
    'Walking practice is a good remedy for a restless mind.',
    'See if you can notice the breath before answering next time.',
    'You don’t need to explain it well. Your sister will see it in you.',
    'Keep the beads in your pocket; they are a good reminder.',
  ],
  zh: [
    '寫得很真誠，謝謝分享。',
    '發現跑掉就回來，這就是功課。',
    '五分鐘做到，勝過計畫一小時。',
    '看見不耐煩就好，不必跟它爭。',
    '很好，細水長流。',
    '休息也是修行，照顧好自己。',
    '可以試著念慢一點，讓每個字念清楚。',
    '飯桌上能不說話，是很大的進步。',
    '斷了不要緊，重新開始就是功夫。',
    '隨喜。週六可以分享這個體會。',
  ],
};

/** A classmate's comment on a shared entry (D44). */
export const CLASSMATE_COMMENTS: Readonly<Record<Lang, readonly string[]>> = {
  en: [
    'This is so familiar. Thank you for sharing.',
    'I had the same thing this week!',
    'Wishing your family well.',
    'The bit about the beads in the pocket is a good idea, I’ll try it.',
    'Glad you are feeling better.',
    'Thank you, this encouraged me to sit tonight.',
    'I recited for you this evening.',
    'Lovely. It sounds like a peaceful day.',
  ],
  zh: [
    '好有同感，謝謝分享。',
    '我這週也是這樣！',
    '祝福你的家人。',
    '看了很受鼓勵，今晚也要好好念佛。',
    '隨喜讚歎。',
    '早日康復。',
  ],
  vi: [
    'Cảm ơn bạn đã chia sẻ, mình cũng vậy.',
    'Tùy hỷ công đức của bạn.',
    'Chúc gia đình bạn bình an.',
    'Đọc xong mình thấy có thêm động lực.',
  ],
};

/** The author's own comment on their entry or response, after someone has commented (D44). */
export const OWN_COMMENTS: Readonly<Record<Lang, readonly string[]>> = {
  en: [
    'Thank you, I will try that.',
    'Thanks, everyone. It was good to read these.',
    'Update: tried it again today and it was easier.',
    'Thank you. I’ll bring it on Saturday.',
    'Good point. I hadn’t thought of it that way.',
  ],
  zh: ['謝謝，我會試試看。', '謝謝大家的鼓勵。', '今天再試了一次，比較順。', '好的，週六分享。'],
  vi: [
    'Con cảm ơn, con sẽ thử ạ.',
    'Cảm ơn mọi người đã động viên.',
    'Hôm nay con thử lại và thấy dễ hơn.',
  ],
};

/**
 * A homework prompt: its title, its description (short, not an entry), two English responses and one each in
 * Chinese and Vietnamese, and sometimes a question about it with the answer from a class admin.
 */
export interface HomeworkTopic {
  readonly title: string;
  readonly body: readonly string[];
  readonly en: readonly [string, string];
  readonly zh: string;
  readonly vi: string;
  readonly question?: readonly [string, string];
}

export const HOMEWORK_TOPICS: readonly HomeworkTopic[] = [
  {
    title: 'Why did you join this class?',
    body: ['In a few sentences: what brought you here, and what do you hope for?'],
    en: [
      'A friend brought me. I hoped to sleep better; now I hope to be kinder.',
      'I wanted some structure. Practising alone, I kept stopping.',
    ],
    zh: '朋友介紹來的。希望自己脾氣能好一點。',
    vi: 'Con muốn có bạn đồng tu, vì tu một mình con hay bỏ dở.',
  },
  {
    title: 'Your practice space',
    body: [
      'Describe where you practise. What helps, and what gets in the way?',
      'A photo is welcome but not needed.',
    ],
    en: [
      'A corner of the bedroom with a small shelf. The cat is the main obstacle.',
      'The kitchen table, early, before anyone is up. The fridge hums.',
    ],
    zh: '客廳一角，放了一尊小佛像。最大的干擾是手機。',
    vi: 'Một góc nhỏ trong phòng ngủ, có bàn thờ Phật nhỏ. Con hay bị tiếng xe ồn.',
    question: ['Does it have to be a separate room?', 'Not at all. A chair or a corner is fine.'],
  },
  {
    title: 'One week of counting',
    body: ['Count your recitations every day this week. At the end, write what you noticed.'],
    en: [
      'Some days 108, some days 20. Counting made me honest about the busy days.',
      'Counting made me rush at first. By Thursday I stopped watching the number.',
    ],
    zh: '每天大概三百聲。數著數著，心比較不散。',
    vi: 'Mỗi ngày con niệm khoảng 108 lần. Đếm giúp con không bỏ ngày nào.',
    question: ['Do silent recitations count?', 'Yes, silent or aloud, both count.'],
  },
  {
    title: 'A moment of patience',
    body: ['Write about one moment this fortnight when you were patient, or wished you had been.'],
    en: [
      'Waiting for my mother at the doctor’s, I wanted to check my phone and didn’t.',
      'I wasn’t patient with my son about homework. Next time I will breathe first.',
    ],
    zh: '排隊排了很久，忍住沒有抱怨。',
    vi: 'Con đã kiên nhẫn chờ khi đồng nghiệp làm chậm, thay vì bực bội.',
  },
  {
    title: 'Reading: the Heart Sutra',
    body: ['Read the Heart Sutra once a day this week.', 'Which line stays with you, and why?'],
    en: [
      '“No hindrance in the mind.” I have so many hindrances it made me laugh.',
      '“Form is emptiness.” I don’t understand it, but I keep coming back to it.',
    ],
    zh: '「心無罣礙，無罣礙故，無有恐怖。」最近很焦慮，這句讓我安心。',
    vi: '“Tâm không quái ngại.” Con muốn sống nhẹ nhàng như vậy.',
    question: [
      'Which translation should we use?',
      'Any you have. We read the Chinese text together on Saturday.',
    ],
  },
  {
    title: 'Something you are grateful for',
    body: ['Name one thing you are grateful for this week and say why it matters.'],
    en: [
      'My knee. It has carried me through forty years and it is still willing to sit.',
      'The leaders who read our entries every week. Thank you.',
    ],
    zh: '感恩母親身體健康，可以常回家看她。',
    vi: 'Con biết ơn mẹ đã dạy con niệm Phật từ nhỏ.',
  },
  {
    title: 'Practice on a busy day',
    body: ['What do you do on days when there is no time to sit?'],
    en: [
      'I recite between meetings, three breaths at a time.',
      'I keep the beads in my pocket and touch them at red lights.',
    ],
    zh: '在通勤的地鐵上默念。',
    vi: 'Con niệm Phật khi nấu cơm và rửa bát.',
  },
  {
    title: 'End of term reflection',
    body: [
      'Looking back on this term: what changed, and what would you like to keep?',
      'Half a page at most.',
    ],
    en: [
      'I sit almost every day now. I would like to keep the Saturday sessions.',
      'I am less hard on myself when I miss a day. That is new.',
    ],
    zh: '這學期最大的改變是早上會先念佛再看手機。',
    vi: 'Học kỳ này con niệm Phật đều đặn hơn và ít nóng giận hơn.',
    question: ['Can we write about the whole year?', 'Yes, if that’s what comes to mind.'],
  },
  {
    title: 'Walking meditation',
    body: ['Try ten minutes of slow walking with recitation, three times this fortnight.'],
    en: [
      'My hallway is six steps long. I walked it a hundred times and felt silly, then calm.',
      'Walked in the park at lunch. People stared a little; I didn’t mind.',
    ],
    zh: '在公園慢慢走，一步一聲佛號，心很定。',
    vi: 'Con đi kinh hành trong sân nhà, mười phút mỗi tối.',
    question: ['Can I do it indoors?', 'Yes, a corridor or a room is fine.'],
  },
  {
    title: 'A difficult person',
    body: [
      'Think of someone you find difficult. Wish them well once a day this week.',
      'What happened?',
    ],
    en: [
      'My neighbour. By Friday I could wish it without gritting my teeth.',
      'A colleague. Nothing changed in them; something softened in me.',
    ],
    zh: '對一位常批評我的親戚，每天祝福她。第三天開始沒那麼生氣了。',
    vi: 'Con nghĩ về một người hàng xóm khó tính và cầu chúc cho họ mỗi ngày.',
  },
  {
    title: 'Food and practice',
    body: ['Eat one meal a day this week in silence. What did you notice?'],
    en: [
      'I eat very fast. Slowing down, the food tasted of something for once.',
      'Silence at the family table was awkward, so I ate breakfast alone in silence.',
    ],
    zh: '一個人安靜吃早餐，才發現平常吃飯都在看手機。',
    vi: 'Ăn trong im lặng, con thấy biết ơn từng hạt cơm.',
  },
  {
    title: 'Sleep and waking',
    body: ['How does your sleep affect your practice? Try going to bed half an hour earlier.'],
    en: [
      'Going to bed earlier made the morning sitting much clearer.',
      'I tried and failed. Night owl. I moved my practice to the evening instead.',
    ],
    zh: '早睡半小時，早課就不打瞌睡了。',
    vi: 'Ngủ sớm hơn, buổi sáng con niệm Phật tỉnh táo hơn.',
    question: ['What if I work night shifts?', 'Then make your “morning” whenever you wake.'],
  },
  {
    title: 'Listening',
    body: ['Spend one conversation this week only listening. Write about it.'],
    en: [
      'My father talked for an hour about his garden. I learned more than in years.',
      'It was very hard not to give advice to my friend.',
    ],
    zh: '聽先生講工作的事，沒有打斷他，他很驚訝。',
    vi: 'Con chỉ lắng nghe em gái nói, không khuyên gì, em rất vui.',
  },
  {
    title: 'Your recitation voice',
    body: ['Record yourself reciting for one minute and listen back. What do you hear?'],
    en: [
      'I sound rushed. I slowed down the next day.',
      'My voice wobbles at the start and steadies after a minute.',
    ],
    zh: '聽自己的聲音才發現念得太快。',
    vi: 'Con nghe giọng mình niệm hơi vội, con sẽ niệm chậm lại.',
    question: [
      'Do we need to send the recording?',
      'No, just write what you noticed. The recording is for you.',
    ],
  },
  {
    title: 'A small act of kindness',
    body: ['Do one small kind thing for someone without telling them. Describe it briefly.'],
    en: [
      'Cleaned the shared kitchen at work before anyone came in.',
      'Left a note for the postman thanking him.',
    ],
    zh: '幫鄰居把垃圾拿下樓。',
    vi: 'Con mua bữa sáng cho bác bảo vệ ở cơ quan.',
  },
  {
    title: 'Three months on',
    body: ['Compare your practice now with when the term started.'],
    en: [
      'Then: sporadic. Now: most days, short. I prefer now.',
      'I still miss days, but I don’t give up after a miss any more.',
    ],
    zh: '剛開始一坐就想站起來，現在可以坐二十分鐘。',
    vi: 'So với đầu kỳ, con ngồi được lâu hơn và tâm ít loạn hơn.',
  },
  {
    title: 'Impermanence in daily life',
    body: ['Notice one thing each day that changes. Write down three of them.'],
    en: [
      'The light at six o’clock. The cherry tree. My mood after lunch.',
      'My daughter’s shoe size. The price of rice. The pain in my back, which came and went.',
    ],
    zh: '早上的天色、母親的白髮、自己的心情。',
    vi: 'Lá cây ngoài cửa sổ, sức khỏe của bà, tâm trạng của con.',
  },
  {
    title: 'Practising with others',
    body: ['How is practising with the class different from practising alone?'],
    en: [
      'With others I don’t give up halfway. Alone I am more honest.',
      'The Saturday sessions carry me through the week.',
    ],
    zh: '跟大家一起念，比較不會偷懶。',
    vi: 'Tu cùng mọi người con thấy có thêm sức mạnh.',
  },
  {
    title: 'A question you carry',
    body: ['Write down one question about practice that you keep coming back to.'],
    en: [
      'If everything is impermanent, why practise for the future?',
      'How do I practise when I am angry, not afterwards?',
    ],
    zh: '念佛時妄念很多，是不是代表沒有用？',
    vi: 'Làm sao để giữ chánh niệm khi đang rất bận?',
    question: [
      'Will the leaders answer our questions?',
      'We’ll take a few each Saturday, and comment on the rest.',
    ],
  },
  {
    title: 'Your morning routine',
    body: ['Describe the first half hour after you wake up. What would you change?'],
    en: [
      'Phone, news, coffee. I would like it to be bow, sit, then coffee.',
      'Wake, feed the baby, sit while the baby naps. It works most days.',
    ],
    zh: '起床先拜佛再洗臉，最近想加上十分鐘靜坐。',
    vi: 'Con dậy, rửa mặt, thắp hương và niệm Phật mười phút.',
  },
  {
    title: 'When you missed practice',
    body: ['Think of a day you skipped practice recently. What got in the way?'],
    en: [
      'I told myself I was too tired. I wasn’t; I was bored.',
      'A late dinner with friends. Worth it, honestly.',
    ],
    zh: '出差太累，回飯店就睡著了。',
    vi: 'Con ốm hai ngày nên không niệm Phật được.',
  },
  {
    title: 'The name of the Buddha',
    body: ['What does reciting the name mean to you now, compared with when you started?'],
    en: [
      'At first it was words. Now it is more like coming home.',
      'Still mostly words, honestly, but warmer words.',
    ],
    zh: '以前是念給佛聽，現在覺得是念給自己的心聽。',
    vi: 'Trước đây con niệm cho có, bây giờ con thấy bình an khi niệm.',
  },
  {
    title: 'Generosity',
    body: ['Give something away this week: time, money or an object. What was it like?'],
    en: [
      'Gave away a coat I hadn’t worn in two years. Lighter cupboard, lighter mind.',
      'Gave an afternoon to help a friend move. My back hurts, my heart doesn’t.',
    ],
    zh: '把多的書捐給社區圖書館。',
    vi: 'Con tặng quần áo cũ cho chùa để gửi đến người nghèo.',
  },
  {
    title: 'Looking back on the year',
    body: ['What did this year of practice teach you? A few lines are enough.'],
    en: [
      'That a little every day beats a lot sometimes.',
      'That I can be kind to myself and still keep going.',
    ],
    zh: '這一年學到：不要跟自己比較，只要不退轉。',
    vi: 'Năm nay con học được cách kiên nhẫn với chính mình.',
    question: ['Is this due before the holiday break?', 'Before or after, whenever you are ready.'],
  },
];

/** Answers that fit any prompt, for when a prompt's own texts are taken. */
export const GENERIC_RESPONSES: Readonly<Record<Lang, readonly string[]>> = {
  en: [
    'I tried this a few times. It was harder than I expected, but I was calmer afterwards.',
    'Honestly, I struggled with this one. I will try again and write more next time.',
    'Short answer this time: it helped, and I want to keep doing it.',
  ],
  zh: ['這次做得不太好，下次再試試。', '試了幾次，比想像中難，但之後心比較平靜。'],
  vi: [
    'Lần này con làm chưa tốt, lần sau con sẽ thử lại.',
    'Con đã thử vài lần, khó hơn con nghĩ nhưng sau đó tâm an hơn.',
  ],
};

/** Questions anyone might ask about homework, with a class admin's answer: [question, answer]. */
export const GENERIC_QUESTIONS: Readonly<Record<Lang, readonly (readonly [string, string])[]>> = {
  en: [
    ['Is it OK if I hand this in a few days late?', 'Yes, late is fine. Write when you can.'],
    ['Does it have to be about this week, or can it be from before?', 'Anything recent is fine.'],
    [
      'Should we share it with the class or only send it to the leaders?',
      'Either. Share it if you are comfortable; otherwise send it to the leaders.',
    ],
    ['I missed Saturday. Is there a recording?', 'Yes, ask in the group chat for the link.'],
  ],
  zh: [
    ['需要寫多長？', '三五句就夠了。'],
    ['可以用中文寫嗎？', '當然可以，用你最順的語言。'],
  ],
  vi: [
    ['Con có thể trả lời ngắn được không ạ?', 'Yes, a few lines is plenty.'],
    ['Con viết bằng tiếng Việt được không ạ?', 'Of course. Write in whichever language you like.'],
  ],
};

/** Short acknowledgements under a notice. */
export const THANKS: Readonly<Record<Lang, readonly string[]>> = {
  en: ['Thank you!', 'Got it, thanks.', 'See you there.', 'Thank you for organising this.'],
  zh: ['謝謝！', '收到，感恩。', '到時見。'],
  vi: ['Con cảm ơn ạ.', 'Dạ, con sẽ tham gia.'],
};

/** A notice a term brings, in English and Chinese; `{date}` is filled in with the day it refers to. */
export interface NoticeTemplate {
  readonly key: 'welcome' | 'recording' | 'dayOfPractice' | 'noClass' | 'thanks';
  /** Weeks after the term's first week it is published (negative: before it starts). */
  readonly week: number;
  readonly en: { readonly title: string; readonly body: readonly string[] };
  readonly zh: { readonly title: string; readonly body: readonly string[] };
  /** A question and its answer someone posts under it. */
  readonly question?: {
    readonly en: readonly [string, string];
    readonly zh: readonly [string, string];
  };
}

export const NOTICES: readonly NoticeTemplate[] = [
  {
    key: 'welcome',
    week: -1,
    en: {
      title: 'Welcome to the new term',
      body: [
        'We start on {date}. Group practice is on Saturday evenings at 7:30, online.',
        'Please write at least one entry a week. Homework comes every two weeks.',
      ],
    },
    zh: {
      title: '新學期開始',
      body: ['{date}開課，每週六晚上七點半線上共修。', '請每週至少寫一篇，每兩週有一次功課。'],
    },
    question: {
      en: ['Is the link the same as last term?', 'Yes, the same link.'],
      zh: ['連結跟上學期一樣嗎？', '一樣。'],
    },
  },
  {
    key: 'recording',
    week: 2,
    en: {
      title: 'Recording of Saturday’s talk',
      body: [
        'The recording of Saturday’s talk is ready; ask in the group chat for the link.',
        'Please listen before next week’s session.',
      ],
    },
    zh: {
      title: '週六開示錄音',
      body: ['週六開示的錄音已經整理好，請在群組裡索取連結。', '下次共修前請先聽一遍。'],
    },
  },
  {
    key: 'dayOfPractice',
    week: 6,
    en: {
      title: 'Day of practice on {date}',
      body: [
        'A full day of sitting, walking and recitation, 9:00 to 16:00.',
        'Lunch is in silence; please bring your own. Come for part of the day if you can’t stay.',
      ],
    },
    zh: {
      title: '{date} 精進共修日',
      body: ['早上九點到下午四點，靜坐、經行、念佛。', '午餐止語，請自備。不能全程也歡迎來。'],
    },
    question: {
      en: ['Can I join for the afternoon only?', 'Yes, come when you can.'],
      zh: ['可以只參加下午嗎？', '可以，隨時來。'],
    },
  },
  {
    key: 'noClass',
    week: 10,
    en: {
      title: 'No group practice on {date}',
      body: ['There is no session on {date} because of the holiday. Practise at home as usual.'],
    },
    zh: {
      title: '{date} 停課一次',
      body: ['{date} 適逢假期停課一次，請在家照常用功。'],
    },
  },
  {
    key: 'thanks',
    week: 16,
    en: {
      title: 'Thank you for this term',
      body: [
        'Thank you all for your practice and your writing this term.',
        'Keep a little practice going over the break. We start again in a few weeks.',
      ],
    },
    zh: {
      title: '感恩這學期',
      body: ['感恩大家這學期的用功和分享。', '假期中請保持一點功課，幾週後再見。'],
    },
  },
];
