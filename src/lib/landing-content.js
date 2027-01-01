// Search landing pages as DATA (panel: search-landing-panel.md, 19 Dec 2026). landing.js renders them; the sitemap, llms.txt and
// IndexNow read the same list, so a page is never in one and not the others. No prices are typed here: card and shop prices, order-by
// dates and turnaround come from Settings, the occasions table and the items table when the page renders.
// Rules for every page: no exclamation marks, no emoji, no urgency, no testimonials, no statistics, no claim that the person who
// died is speaking or that any medium or spirit contact is involved. "[text](/path)" links here, "[text](tmm:/path)" links the shop.
const D = '2026-12-19';
const hh = (p) => ({ site: 'hh', published: D, updated: D, hub: 'what-to-send-someone-who-is-grieving', ld: ['Article', 'FAQPage', 'Product'], ctaLabel: 'Start a card', kicker: 'Heavenly Hello', occ: 'sympathy', ...p });
const tmm = (p) => ({ site: 'tmm', published: D, updated: D, ld: ['Article', 'FAQPage', 'Service'], kicker: 'Taylor-Made Milestones, Memphis', ...p });
const HUB = 'what-to-send-someone-who-is-grieving';

export const HH_PAGES = [
  hh({
    slug: HUB, hub: null,
    title: 'What to Send Someone Who Is Grieving | Heavenly Hello',
    meta: 'Ideas for what to send someone who is grieving, from a plain note to a keepsake card written from your memories of the person who died.',
    h1: 'What to send someone who is grieving',
    answer: 'Send something small and real, and send it soon. A handwritten note that names the person who died is almost always welcome. A card, a meal, or a keepsake that holds a true memory can say what is hard to say out loud.',
    sections: [
      { h: 'What can I send someone who is grieving?', lead: 'A note, a meal, a card or a keepsake all work. What matters is that it is sincere and that it says the name of the person who died.', list: ['A handwritten note with one true memory of the person who died.', 'A meal or groceries they do not have to think about.', 'A sympathy card that you write in yourself.', 'A keepsake card written from your memories, edited by you, and mailed to them for you.', 'A photo of the person, with a line about when it was taken, if you have one they may not have seen.'] },
      { h: 'What should I not send?', lead: 'Avoid anything that tries to fix the loss or explain it.', p: ['Skip lines such as \u201cthey are in a better place\u201d unless you know the person wants to hear them. Skip anything that asks them to respond, thank you or take action. A short message that says you are thinking of them is enough.'] },
      { h: 'How do I choose a card?', lead: 'Pick the one you can sign with your own words.', p: ['A card that sounds like you will mean more than a perfect verse. If you did not know the person who died well, say so, and share the one thing you do know. The [Heavenly Hello card](/cards/new?o=sympathy) is built for this: you share a few memories, and the card turns them into a short imagined conversation that you edit line by line.'] },
      { h: 'What does a Heavenly Hello card say?', lead: 'It is a letter written in the voice of the person who died, built only from the memories you give us, and it is signed as yours.', p: ['The back of the card reads that it was written with love by you, imagining a conversation. It is a gift from you. It is never the real words of the person who died, and we do not claim it is.'] },
    ],
    sample: [['living', 'I still make the coffee too strong, Dad.'], ['loved_one', 'I always told you it was fine that way. Drink it anyway.'], ['living', 'I miss sitting on the porch with you.'], ['loved_one', 'Sit out there tomorrow. Take your time with it.']],
    faq: [
      ['How soon should I send something?', 'Send it when you can. The first days are full of people, and the weeks after are often quiet, so a card that arrives later is often the one that is read twice. Our page on [whether it is too late](/is-it-too-late-to-send-a-sympathy-card) has more.'],
      ['What if I did not know the person who died?', 'Say that plainly, and share one thing you do know about them or about how the person you are writing to loved them. You do not need to have known them well.'],
      ['Is the card the real words of the person who died?', 'No. It is a letter written in their voice from your memories, drafted with AI and edited by you. It is signed as yours and says so on the back.'],
      ['Do you mail it for me?', 'Yes. You write and approve the card, and we print it and mail it to the person you choose in the United States.'],
    ],
    related: ['what-to-send-someone-who-lost-their-mom', 'what-to-send-someone-who-lost-their-dad', 'is-it-too-late-to-send-a-sympathy-card', 'first-christmas-without-a-loved-one', 'card-from-heaven', 'a-card-for-a-widow-or-widower', 'birthday-in-heaven-and-angelversary-cards', 'mothers-day-after-loss', 'fathers-day-after-loss', 'honoring-a-deceased-veteran-on-veterans-day'],
  }),
  hh({
    slug: 'what-to-send-someone-who-lost-their-mom',
    title: 'What to Send Someone Who Lost Their Mom | Heavenly Hello',
    meta: 'What to send a friend who lost their mom: what to say, what to skip, and a keepsake card written from your memories of her.',
    h1: 'What to send someone who lost their mom',
    answer: 'Send a short note that names their mom and shares one true memory of her, even a small one. Add something practical if you can. A keepsake card written from your memories can carry what you want to say when the words will not come.',
    sections: [
      { h: 'What do I write to someone who lost their mom?', lead: 'Start with her name and one thing you remember about her.', list: ['\u201cI think of your mom whenever I smell lemon cake. She made me feel welcome from the first day.\u201d', '\u201cI am so sorry. I am here, and I will call on Sunday.\u201d', '\u201cYour mom talked about you all the time.\u201d Only write this if it is true.'] },
      { h: 'What if I did not know her?', lead: 'Write about what you know of the love between them.', p: ['You can tell your friend what you have seen: how they talk about her, how they have cared for her, how much of her you see in them. That is a real thing to give.'] },
      { h: 'Can a card help when I cannot find the words?', lead: 'Yes, if you stay honest about where the words came from.', p: ['A [Heavenly Hello card](/cards/new?o=sympathy) starts from the memories you share about her and drafts a short imagined conversation, in her voice, with the person who is grieving. You edit every line, and the card says on the back that it is from you.'] },
    ],
    sample: [['living', 'You said I should call more, Mom. I have been trying.'], ['loved_one', 'You do not need to call to be close. But I like it when you do.'], ['living', 'I made your soup on Sunday.'], ['loved_one', 'Did you add the extra pepper? Good. Now go rest.']],
    faq: [
      ['Is it okay to send a card weeks after the funeral?', 'Yes. Many people find the weeks after harder than the first days, and a card then is often welcome. See [is it too late to send a sympathy card](/is-it-too-late-to-send-a-sympathy-card).'],
      ['What if they are not close to their mom?', 'Keep it simple and kind: say you are thinking of them, and do not assume what the loss feels like.'],
      ['Is the card from their mom?', 'No. It is written from your memories, in her voice, and signed as yours. It is never her real words.'],
    ],
    related: [HUB, 'what-to-send-someone-who-lost-their-dad', 'mothers-day-after-loss'],
  }),
  hh({
    slug: 'what-to-send-someone-who-lost-their-dad',
    title: 'What to Send Someone Who Lost Their Dad | Heavenly Hello',
    meta: 'What to send a friend who lost their dad: what to write, what to skip, and a keepsake card written from your memories of him.',
    h1: 'What to send someone who lost their dad',
    answer: 'Send a short note that names their dad and shares one true memory of him. Many people who lose a father are quiet about it, so a plain, warm message with no question in it is often the kindest. A keepsake card can say what you cannot.',
    sections: [
      { h: 'What do I write to someone who lost their dad?', lead: 'Say his name, say you are sorry, and share one real thing.', list: ['\u201cI remember your dad fixing our fence without being asked. I am so sorry.\u201d', '\u201cNo reply needed. I am thinking of you and I will check in next week.\u201d', '\u201cHe was proud of you. I could tell.\u201d Only write this if you saw it.'] },
      { h: 'What if they do not talk about it?', lead: 'You can still reach out. A card asks nothing of them.', p: ['Some people want to be left to grieve in private. A card they can read alone, on their own time, can mean more than a call.'] },
      { h: 'Can I send a card in his voice?', lead: 'You can send a card that imagines a conversation, as long as it is clear that it is from you.', p: ['A [Heavenly Hello card](/cards/new?o=sympathy) is a short, imagined conversation drafted from the memories you share and edited by you. The back of the card says it was written with love by you. It is not his real words.'] },
    ],
    sample: [['living', 'I took the truck out Saturday, Dad. It still pulls left.'], ['loved_one', 'It has pulled left since 1998. You get used to it.'], ['living', 'I got through the long drive.'], ['loved_one', 'Of course you did. Keep both hands on the wheel.']],
    faq: [
      ['What if I only knew him a little?', 'Say so, and share the one thing you remember. A true small memory is better than a large general one.'],
      ['Is a card okay for someone who does not like emotional things?', 'Yes. Keep it short, ask for nothing, and let them read it when they are ready.'],
      ['Is the card from their dad?', 'No. It is written from your memories, in his voice, and signed as yours.'],
    ],
    related: [HUB, 'what-to-send-someone-who-lost-their-mom', 'fathers-day-after-loss'],
  }),
  hh({
    slug: 'is-it-too-late-to-send-a-sympathy-card',
    title: 'Is It Too Late to Send a Sympathy Card? | Heavenly Hello',
    meta: 'It is almost never too late to send a sympathy card. Here is what to write when weeks or months have passed, and how to send one now.',
    h1: 'Is it too late to send a sympathy card?',
    answer: 'No. It is almost never too late. A card that arrives weeks or months after a loss often lands when the flowers are gone and the house is quiet. Say you are sorry it took you time, name the person who died, and send it.',
    sections: [
      { h: 'Can I send a sympathy card months later?', lead: 'Yes. Grief does not follow the calendar, and a late card shows you kept them in mind.', p: ['Keep the note simple: you are sorry for their loss, you have been thinking of them, and you are here now. You do not need a long apology.'] },
      { h: 'What do I write when it is late?', lead: 'Say you are late in one short line, then move on to them.', list: ['\u201cI am sorry this is late. I have been thinking of you and of your mom.\u201d', '\u201cI did not know what to say, so I waited too long. I am sorry, and I am here.\u201d', 'Share one memory of the person who died, if you have one.'] },
    ],
    howto: { name: 'How to send a sympathy card that is late', steps: ['Write the person\u2019s name and say you are sorry for their loss.', 'Say in one line that it is late, and do not over-explain.', 'Share one true memory of the person who died.', 'Say you are thinking of them and ask for nothing in return.', 'Sign it with your own name, address it, and mail it.'] },
    faq: [
      ['What if the death was a year ago or more?', 'Send it anyway. Anniversaries and holidays are often hard, and a card then can mean a great deal.'],
      ['What if I never sent anything at all?', 'Write one now. People remember who reached out, even late.'],
      ['Can you mail a card for me?', 'Yes. A [Heavenly Hello card](/cards/new?o=sympathy) is written from your memories, edited by you, and printed and mailed for you in the United States.'],
    ],
    related: [HUB, 'first-christmas-without-a-loved-one', 'a-card-for-a-widow-or-widower'],
  }),
  hh({
    slug: 'first-christmas-without-a-loved-one',
    title: 'The First Christmas Without a Loved One | Heavenly Hello',
    meta: 'What to say, send and do for someone facing their first Christmas without a loved one, with the date to order a card so it can be mailed in time.',
    h1: 'The first Christmas without a loved one',
    answer: 'The first Christmas after a loss is often the hardest day of the year. Say the name of the person who died, offer one small practical thing, and do not ask them to be cheerful. A card in the mail can be there for the day if you order by the date below.',
    occ: 'christmas', fallbackOcc: 'just-because', season: 'christmas',
    sections: [
      { h: 'What do I say to someone facing their first Christmas without a loved one?', lead: 'Say you are thinking of them and of the person who died, and ask for nothing.', list: ['\u201cI know this Christmas will not feel the same. I am thinking of you both.\u201d', '\u201cYou do not have to do anything this year. I will drop off dinner on the 24th.\u201d', 'Mention the person by name and a tradition you remember them in.'] },
      { h: 'When do I need to order a card so it arrives in time?', lead: 'Order by the date below. After it, the card may arrive after Christmas.', orderBy: ['christmas', 'just-because'] },
      { h: 'What if the date has passed?', lead: 'A card that arrives after Christmas is still welcome, because the quiet days after are often the hardest.', p: ['If the order-by date has passed, the Start a card button begins a card for any day of the year, so nothing is promised for the holiday.'] },
    ],
    sample: [['living', 'We kept your seat at the table, Grandma.'], ['loved_one', 'Fill it with the grandbabies. They talk more than I ever did.'], ['living', 'We made the cookies. Mine burned.'], ['loved_one', 'Mine burned, too. We ate them anyway.']],
    faq: [
      ['Should I mention the loss at Christmas?', 'Yes, gently. Most grieving people would rather hear the name of the person they miss than be met with silence.'],
      ['What if I am too late to mail a card for Christmas?', 'Send it anyway. The week after Christmas is often a lonely one.'],
      ['Is the card from the person who died?', 'No. It is a keepsake you write from your memories, with the words drafted with AI and edited by you. It is signed as yours.'],
    ],
    related: [HUB, 'is-it-too-late-to-send-a-sympathy-card', 'a-card-for-a-widow-or-widower'],
  }),
  hh({
    slug: 'card-from-heaven',
    title: 'A Card From Heaven: What It Is and Is Not | Heavenly Hello',
    meta: 'What a card from heaven is, how a letter in their voice is written from your memories, and what it is not: never a real message from them.',
    h1: 'A card from heaven: what it is and what it is not',
    answer: 'A card from heaven is a letter written in the voice of a loved one who has died, built from your memories of them. At Heavenly Hello it is drafted with AI from what you share, you edit every line, and it is signed as yours. It is a keepsake, never their real words.',
    sections: [
      { h: 'What is a card from heaven?', lead: 'It is a keepsake: a short imagined conversation between you and the person you miss.', p: ['You tell us a few real memories. The card turns them into a short back-and-forth in their voice, which you can change line by line. It is a gift from you to someone who is grieving, or to yourself.'] },
      { h: 'Is it a real message from them?', lead: 'No. It is a letter written in their voice, from your memories.', p: ['We do not claim any contact with the person who died. The back of every card says it was written with love by the sender, imagining a conversation. That is how we keep it honest and kind.'] },
      { h: 'How is it made?', lead: 'You share memories, a model drafts, and you approve every word.', list: ['You choose who it is for and who it is from.', 'You share a few real memories and details.', 'We draft a short conversation with AI, using only what you shared.', 'You edit every line, add your name for the back, and approve.', 'We print the card and mail it in the United States.'] },
      { h: 'Who is it for?', lead: 'For anyone who would be comforted by hearing the voice of someone they miss, as a memory.', p: ['It can be a gift to someone grieving, or a way to say what you did not get to say. If you would like a plainer card, the [sympathy card page](/what-to-send-someone-who-is-grieving) lists other ideas.'] },
    ],
    sample: [['living', 'I wore your scarf today, Grandpa.'], ['loved_one', 'It looks better on you. Keep it.'], ['living', 'I wish I had called more.'], ['loved_one', 'You called when it counted. That is enough.']],
    faq: [
      ['Is this a real message from heaven?', 'No. It is an imagined conversation written from your memories. It is not a message from the person who died.'],
      ['Who writes the words?', 'You share the memories. The words are drafted with AI from them and you edit every line. You approve the final card.'],
      ['Does the card say AI wrote it?', 'The back says the card was written with love by you, imagining a conversation. Our [AI disclosure](tmm:/ai) says how we use AI.'],
      ['Can I use a poem on the card?', 'Only a public-domain poem, or one you have permission to use. We never reprint song lyrics or other copyrighted words.'],
    ],
    related: [HUB, 'birthday-in-heaven-and-angelversary-cards', 'a-card-for-a-widow-or-widower'],
  }),
  hh({
    slug: 'birthday-in-heaven-and-angelversary-cards',
    title: 'Birthday in Heaven and Angelversary Cards | Heavenly Hello',
    meta: 'What to write on a birthday in heaven or an angelversary, and how to send a keepsake card for the day without making it harder.',
    h1: 'Birthday in heaven and angelversary cards',
    answer: 'A birthday in heaven is the birthday of someone who has died, and an angelversary marks the date of their death. Both are good days for a short card that says their name and shares one memory. Keep it warm and plain.',
    sections: [
      { h: 'What do I write for a birthday in heaven?', lead: 'Say their name, say what you remember, and say you are thinking of them today.', list: ['\u201cHappy birthday, Mom. We had cake and laughed about your terrible singing.\u201d', '\u201cThinking of you today. I wish I could hear you say your age.\u201d', '\u201cToday would have been your day. We will tell your stories.\u201d'] },
      { h: 'What is an angelversary?', lead: 'An angelversary is a family\u2019s word for the anniversary of someone\u2019s death.', p: ['Not everyone uses the word, and it is fine to say \u201canniversary\u201d or just \u201cthe day.\u201d A card on this date often means a lot because few people remember it.'] },
      { h: 'Can I send a card in their voice?', lead: 'You can send an imagined conversation, signed as yours.', p: ['A [Heavenly Hello card](/cards/new?o=sympathy) drafts a short back-and-forth from your memories, which you edit. It says on the back that it is from you.'] },
    ],
    sample: [['living', 'It is your birthday, Nana. We are having your lemon cake.'], ['loved_one', 'Do not skimp on the sugar. It is my birthday.'], ['living', 'We told the story about the fish.'], ['loved_one', 'It was bigger than they say.']],
    faq: [
      ['Is it okay to mention the day of their death?', 'Yes, if you know it is the right day to reach out. If you are unsure, send a card for the birthday instead.'],
      ['What if I am not sure the family wants a card?', 'A short, kind note that asks for nothing is rarely unwelcome.'],
      ['Is the card the real words of the person who died?', 'No. It is a keepsake written from your memories and signed as yours.'],
    ],
    related: [HUB, 'card-from-heaven', 'a-card-for-a-widow-or-widower'],
  }),
  hh({
    slug: 'mothers-day-after-loss',
    title: 'Mother\u2019s Day After Losing Your Mom | Heavenly Hello',
    meta: 'How to get through Mother\u2019s Day after losing your mom, or support a friend who has, with ideas for what to say and a keepsake card.',
    h1: 'Mother\u2019s Day after losing your mom',
    answer: 'Mother\u2019s Day after a loss can feel like a day built for everyone else. If you are grieving, you can skip what hurts and do one small thing that feels like her. If you are supporting a friend, send a short note on or just before the day that names their mom.',
    occ: 'mothers-day', season: 'mothers-day', fallbackOcc: 'just-because',
    sections: [
      { h: 'How do I get through Mother\u2019s Day after losing my mom?', lead: 'Plan a small thing and give yourself permission to skip the rest.', list: ['Make her recipe, or order her favorite meal.', 'Visit where she is buried, or look at photos with someone who knew her.', 'Write her a letter and keep it.', 'Turn off social media for the day if it is too much.'] },
      { h: 'What do I send a friend who lost their mom?', lead: 'A short note on or before the day that says you are thinking of them and of her.', p: ['Name her. Share a memory if you have one. Ask for nothing. See also [what to send someone who lost their mom](/what-to-send-someone-who-lost-their-mom).'] },
      { h: 'When do I need to order a card for Mother\u2019s Day?', lead: 'Order by the date below so a card can be mailed in time.', orderBy: ['mothers-day', 'just-because'] },
    ],
    sample: [['living', 'It is your day, Mom. I put flowers on the table anyway.'], ['loved_one', 'You always did. Yellow ones, I hope.'], ['living', 'They are yellow.'], ['loved_one', 'Then it is a good day.']],
    faq: [
      ['Is it okay to send a Mother\u2019s Day card to someone who lost their mom?', 'Yes, if it is written for the loss and not for the holiday. A note that names her and asks for nothing is welcome.'],
      ['What if I am the one grieving?', 'You do not owe the day anything. A card to yourself in her voice, written from your memories, can be a quiet way to mark it.'],
      ['Is the card from my mom?', 'No. It is written from your memories, in her voice, and signed as yours.'],
    ],
    related: [HUB, 'what-to-send-someone-who-lost-their-mom', 'fathers-day-after-loss'],
  }),
  hh({
    slug: 'fathers-day-after-loss',
    title: 'Father\u2019s Day After Losing Your Dad | Heavenly Hello',
    meta: 'How to get through Father\u2019s Day after losing your dad, or support a friend who has, with ideas for what to say and a keepsake card.',
    h1: 'Father\u2019s Day after losing your dad',
    answer: 'Father\u2019s Day after a loss can be quiet and hard. If you are grieving, do one small thing that feels like him and let the rest go. If you are supporting someone, send a short note that names their dad and asks for nothing.',
    occ: 'fathers-day', season: 'fathers-day', fallbackOcc: 'just-because',
    sections: [
      { h: 'How do I get through Father\u2019s Day after losing my dad?', lead: 'Choose one small thing that feels like him.', list: ['Cook his favorite meal or go to his favorite diner.', 'Tell a story about him out loud to someone who knew him.', 'Write him a letter and keep it.', 'Spend the day outside if that was his place.'] },
      { h: 'What do I send a friend who lost their dad?', lead: 'A short note on or before the day that says his name and asks for nothing.', p: ['If you have a memory of him, share it. See also [what to send someone who lost their dad](/what-to-send-someone-who-lost-their-dad).'] },
      { h: 'When do I need to order a card for Father\u2019s Day?', lead: 'Order by the date below so a card can be mailed in time.', orderBy: ['fathers-day', 'just-because'] },
    ],
    sample: [['living', 'Happy Father\u2019s Day, Dad. I fixed the gate.'], ['loved_one', 'Did you use the long screws?'], ['living', 'The long screws.'], ['loved_one', 'Then it will hold.']],
    faq: [
      ['Is it okay to send a Father\u2019s Day card to someone who lost their dad?', 'Yes, if it is written for the loss and not for the holiday.'],
      ['What if I am the one grieving?', 'You can skip the day, or mark it quietly in a way that feels like him.'],
      ['Is the card from my dad?', 'No. It is written from your memories, in his voice, and signed as yours.'],
    ],
    related: [HUB, 'what-to-send-someone-who-lost-their-dad', 'mothers-day-after-loss'],
  }),
  hh({
    slug: 'honoring-a-deceased-veteran-on-veterans-day',
    title: 'Honoring a Deceased Veteran on Veterans Day | Heavenly Hello',
    meta: 'How to honor a veteran who has died on Veterans Day: what to write, how it differs from Memorial Day, and a keepsake card for the family.',
    h1: 'Honoring a deceased veteran on Veterans Day',
    answer: 'Veterans Day honors all who served, living and dead, and falls on November 11. Memorial Day honors those who died in service. To honor a veteran who has died, say their name, say what they did, and write to the family. A keepsake card can carry it.',
    occ: 'veterans-day', season: 'veterans-day', fallbackOcc: 'just-because',
    sections: [
      { h: 'What is the difference between Veterans Day and Memorial Day?', lead: 'Veterans Day honors everyone who served. Memorial Day honors those who died while serving.', p: ['A veteran who died after leaving service is honored on Veterans Day, along with all who served. You can read about the day from the [U.S. Department of Veterans Affairs](https://department.va.gov/veterans-day/).'] },
      { h: 'How do I honor a veteran who has died?', lead: 'Write to their family, say what they did, and say their name.', list: ['Mention where they served, only if you know it to be true.', 'Share a memory that has nothing to do with service, too.', 'Visit their grave or a local memorial if you can.', 'Ask their family if there is a story they would like told.'] },
      { h: 'When do I need to order a card for Veterans Day?', lead: 'Order by the date below so a card can be mailed in time.', orderBy: ['veterans-day', 'just-because'] },
    ],
    sample: [['living', 'I hung your flag today, Grandpa.'], ['loved_one', 'Did you fold it right?'], ['living', 'Thirteen folds. You showed me.'], ['loved_one', 'Good. Now sit with me a minute.']],
    faq: [
      ['Is a card the right way to honor a veteran?', 'It is one way. A card to the family that names the veteran and shares a true memory is welcome on any day.'],
      ['Do your cards use military seals?', 'No. Heavenly Hello is not affiliated with or endorsed by any branch or by the Department of Veterans Affairs, and our cards do not use official seals.'],
      ['Is the card from the veteran?', 'No. It is written from your memories, in their voice, and signed as yours.'],
    ],
    related: [HUB, 'what-to-send-someone-who-lost-their-dad', 'a-card-for-a-widow-or-widower'],
  }),
  hh({
    slug: 'a-card-for-a-widow-or-widower',
    title: 'A Card for a Widow or Widower: What to Write | Heavenly Hello',
    meta: 'What to write in a card for a widow or widower, what to avoid, and how to send a keepsake card written from your memories of their spouse.',
    h1: 'A card for a widow or widower',
    answer: 'Write their spouse\u2019s name, one true memory of the two of them together, and that you are thinking of them. Avoid telling them how they should feel or that they will find someone else. A card for a widow or widower is welcome months later too.',
    sections: [
      { h: 'What do I write in a card for a widow or widower?', lead: 'Name the spouse and share how you saw their love.', list: ['\u201cI will always remember how he looked at you across the room.\u201d', '\u201cShe was the funniest person at every table. I am so sorry.\u201d', '\u201cI am thinking of you and I will call on Thursday.\u201d'] },
      { h: 'What should I avoid?', lead: 'Avoid anything that tries to move them forward.', p: ['Skip \u201cyou are still young\u201d and \u201cthey would want you to be happy.\u201d These are meant kindly and often land badly in the first year.'] },
      { h: 'When is a good time to send one?', lead: 'Any time. The long evenings and the first anniversary are often quietest.', p: ['See [is it too late to send a sympathy card](/is-it-too-late-to-send-a-sympathy-card). A [Heavenly Hello card](/cards/new?o=sympathy) can be written from your memories of their spouse and mailed for you.'] },
    ],
    sample: [['living', 'I still set out two cups some mornings.'], ['loved_one', 'Leave them. It is a nice habit.'], ['living', 'The garden is coming up.'], ['loved_one', 'I told you the tulips would come back.']],
    faq: [
      ['Is it okay to write about their marriage?', 'Yes. Share what you saw in it, not what you think it should have been.'],
      ['Should I send a card on their anniversary?', 'A note then is often remembered. Say you are thinking of them and ask for nothing.'],
      ['Is the card from their spouse?', 'No. It is written from your memories, in their spouse\u2019s voice, and signed as yours.'],
    ],
    related: [HUB, 'is-it-too-late-to-send-a-sympathy-card', 'birthday-in-heaven-and-angelversary-cards'],
  }),
];

export const TMM_PAGES = [
  tmm({
    slug: 'memorial-shirts-memphis',
    title: 'Memorial Shirts in Memphis | Taylor-Made Milestones',
    meta: 'Custom memorial shirts, sweatshirts and hoodies in Memphis, with your photo and words: how the proof works, and free pickup or flat-rate shipping.',
    h1: 'Memorial shirts in Memphis',
    answer: 'We make custom memorial shirts in Memphis for funerals, celebrations of life and family gatherings. You send a photo and the details, you see a proof first, and we do not print until you approve it. Pick up in Bartlett for free, or have it shipped for a flat rate.',
    items: ['funeral-bulk-tees', 'tribute-tee-hoodie', 'faith-tees', 'kids-tees-sweatshirts'], cta: { item: 'funeral-bulk-tees' }, ctaLabel: 'Order memorial shirts', ld: ['Article', 'FAQPage', 'Service'], serviceType: 'Custom memorial shirts',
    sections: [
      { h: 'What can I order?', lead: 'Tees, sweatshirts and hoodies for adults and kids, made with your photo and words.', itemsTable: ['funeral-bulk-tees', 'tribute-tee-hoodie', 'faith-tees', 'kids-tees-sweatshirts'] },
      { h: 'How does the proof work?', lead: 'You see the design first, and nothing prints until you say yes.', list: ['You choose a shirt and send a photo and the names or dates.', 'We send a proof to check.', 'You approve it, or ask for a change.', 'We make it and you pick it up or we ship it.'] },
      { h: 'How do I get my order?', lead: 'Free pickup in Bartlett, Tennessee, or flat-rate shipping.', p: ['Pickup is free at a public parking lot in Bartlett. Shipping is a flat rate shown at checkout. We do not deliver to funeral homes, so plan pickup or shipping to an address you control.'] },
    ],
    faq: [
      ['How many days does it take?', 'The table above shows the days to make for each item. Tell us your service date when you order.'],
      ['Can I add a photo of my loved one?', 'Yes. Send the best photo you have. You see a proof before anything prints.'],
      ['Do I see the design before it prints?', 'Yes. You see a proof first, and nothing is printed until you approve it.'],
    ],
    related: ['memorial-blanket-with-pictures', 'funeral-programs-memphis'],
  }),
  tmm({
    slug: 'memorial-blanket-with-pictures',
    title: 'Memorial Blanket With Pictures | Taylor-Made Milestones',
    meta: 'A memorial blanket with pictures of your loved one, made in Memphis: how it is made, what it costs, and pickup or shipping.',
    h1: 'Memorial blanket with pictures, made in Memphis',
    answer: 'A memorial blanket is a soft blanket printed with photos of the person you lost, kept by the family as a keepsake. Ours are made in Memphis. You send the photos, you approve a proof, and we do not print until you say yes. Pick up in Bartlett or have it shipped.',
    items: ['memorial-blanket', 'memorial-bundle', 'memory-table-bundle'], cta: { item: 'memorial-blanket' }, ctaLabel: 'Order a memorial blanket', ld: ['Article', 'FAQPage', 'Product', 'Service'], serviceType: 'Memorial blankets',
    sections: [
      { h: 'What can I order?', lead: 'A soft throw printed with your photos and words.', itemsTable: ['memorial-blanket', 'memorial-bundle', 'memory-table-bundle'] },
      { h: 'What photos work best?', lead: 'Clear, bright photos, with the face visible.', p: ['You see a proof before anything is made, so you can say if a photo does not look right.'] },
      { h: 'How do I get it?', lead: 'Free pickup in Bartlett, or flat-rate shipping.', p: ['A blanket is large, so shipping is a flat rate shown at checkout. If you need something to send with a note to a grieving friend, see [what to send someone who is grieving](hh:/what-to-send-someone-who-is-grieving).'] },
    ],
    faq: [
      ['Can I put many photos on one blanket?', 'Yes. Send the photos and tell us how you would like them arranged, and we will show you a proof.'],
      ['How long does it take?', 'The table above shows the days to make. Tell us your date when you order.'],
      ['Do I see it before it is made?', 'Yes. You see a proof and nothing is printed until you approve it.'],
    ],
    related: ['memorial-shirts-memphis', 'funeral-programs-memphis'],
  }),
  tmm({
    slug: 'funeral-programs-memphis',
    title: 'Funeral Programs in Memphis | Taylor-Made Milestones',
    meta: 'Custom funeral programs in Memphis: designed with your photos and order of service, proofed before printing, with pickup in Bartlett or flat shipping.',
    h1: 'Funeral programs in Memphis',
    answer: 'We design and print funeral programs in Memphis with your photos, the order of service and the names. Programs are quoted for your date and count. You see a proof first and nothing is printed until you approve it. Pick up in Bartlett, or have them shipped.',
    items: ['funeral-programs'], cta: { item: 'funeral-programs' }, ctaLabel: 'Ask for a program quote', ld: ['Article', 'FAQPage', 'Service'], serviceType: 'Funeral programs',
    sections: [
      { h: 'How are funeral programs priced?', lead: 'They are quoted for your date and how many you need.', itemsTable: ['funeral-programs'] },
      { h: 'What do you need from me?', lead: 'The names and dates, the order of service, and the best photos you have.', list: ['The full name and the dates.', 'The order of service, or the funeral home\u2019s version.', 'One to three photos.', 'How many programs, and the date of the service.'] },
      { h: 'How do I get them?', lead: 'Free pickup in Bartlett, or flat-rate shipping.', p: ['We do not deliver to funeral homes. Plan pickup or shipping to an address you control.'] },
    ],
    faq: [
      ['Can you match the funeral home\u2019s program?', 'Send the order of service and we will design it to match, with a proof for you to check.'],
      ['What if the service is soon?', 'Tell us the date of the service when you ask for a quote.'],
      ['Do I see it before it is printed?', 'Yes. You see a proof and nothing is printed until you approve it.'],
    ],
    related: ['memorial-shirts-memphis', 'memorial-blanket-with-pictures'],
  }),
];
