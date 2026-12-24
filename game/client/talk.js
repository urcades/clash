// Talk: what the hub's townsfolk say when spoken to (Ed, 2026-12-18: "holding
// E near NPCs should trigger the appearance of a visual-novel-style text box,
// where npc chat is displayed, along with any choices i can make").
//
// Pure. A script is a speaker's name and nodes; a node is what they say and
// the choices the player has, each going to another node or ending the talk.
// A choice may carry `if` (a flag that must be set, or "!flag" unset),
// `unless` (a flag that hides it) and `set` (flags set when it is chosen), so later talks can change
// with what was said or done (the quests); `if` and `unless` may each be a
// list (all must hold; any hides it), and `drop` clears flags. A node's
// `when` is a list of [condition, words]: the first that holds is said in
// place of `say` (a script's `names`, the same for its speaker's name). The flags are the caller's. A
// choice's `send` is a line for the server (a sale, a handing over): it
// collects in the talk's `sends` for the page to send. A choice's `go`
// names something the page then does (main.js talkGo): it is left in the
// talk's `go` and the talk ends.
//
//   Talk.scriptFor(folk) → the script's key for one of the town's folk
//     (Town: a keeper by its anchor's name, the rest by kind and seed)
//   Talk.start(key, bearing, flags) → a talk { key, node, sends } at the script's first node, or null
//   Talk.view(talk, flags) → { name, text, choices: [text] } (the choices
//     whose `if` holds, in order)
//   Talk.choose(talk, k, flags) → true while the talk goes on (k: the index
//     into view's choices); false once it ends. Sets the choice's flags.
//
// The box that shows a talk (TalkBox) is at the end: the page's only part.
window.Talk = (() => {
  const BYE = { say: "Farewell.", end: true };
  const S = {
    "keeper-smith": {
      name: "Brannoc, the smith",
      start: "hi",
      nodes: {
        hi: { say: "Mind the sparks. You want an edge put on something, or you want to look at what's on the wall?", choices: [
          { say: "What's for sale?", to: "sale" },
          { say: "Just the blade. Spare me the stories.", to: "sale", if: "mindHollow" },
          { say: "What do you make here?", to: "make" },
          { say: "Who buys swords in a town this quiet?", to: "who" },
          BYE ] },
        sale: { say: "Everything on the walls. Short blades and shields over the trough, the long ones behind me, the odd stuff by the door. Take what suits you. Leave what you came in with on its peg, I'll find it a home.", choices: [
          { say: "What do I owe you?", to: "owe" },
          BYE ] },
        owe: { say: "Ask me again when there's coin in this town worth the name. Go on.", choices: [ BYE ] },
        make: { say: "Blades, mostly. Mended more than made, these days. The old forges in the Tower's foot ran hotter than anything I've got, and nobody alive remembers how they were fed.", choices: [
          { say: "The Tower has forges?", to: "forges" },
          { say: "Back to the wall, then.", to: "hi" },
          BYE ] },
        forges: { say: "Had. Up past the first deck. My grandfather's master went up for the iron they left. Came back with a cart of it, and never went up again. Never said why, either.", choices: [
          { say: "I might go and look.", to: "look" },
          BYE ] },
        look: { say: "Then you'll want something better than what you're carrying. Come back when you've coin. Or don't. Folk who go up mostly don't.", choices: [ BYE ] },
        who: { say: "Climbers. Gate wardens. The odd fool who thinks the Court still pays a bounty on what comes down the stair. It doesn't. It hasn't for a long time.", choices: [
          { say: "The Court?", to: "court" },
          BYE ] },
        court: { say: "Up there. Was, anyway. Ask the steward in the Hall if you want the long version. I've iron to quench.", choices: [ BYE ] },
      },
    },
    "keeper-outfitter": {
      name: "Isaura, the outfitter",
      start: "hi",
      nodes: {
        hi: { say: "Wool, leather, a little mail if you can carry it. Everything here was somebody's once. I just make it fit the next somebody.", choices: [
          { say: "Here's your parcel.", to: "done", if: "parcelGot", unless: "parcelDone", set: "parcelDone", send: "deliver 1" },
          { say: "Do you sell packs?", to: "packs" },
          { say: "About your parcel...", to: "still", if: "parcelAsked", unless: "parcelGot" },
          { say: "Anything I can do for you?", to: "ask", if: "!parcelAsked" },
          { say: "Somebody's once?", to: "once" },
          { say: "What would you wear up the Tower?", to: "wear" },
          BYE ] },
        ask: { say: "Since you ask. The carter left my parcel of dyed wool at the wrong door. Over the canal, at Sister Maelis's, I'd wager: he always mixes up the two of us. My knees don't like the bridge. Would you fetch it?", choices: [
          { say: "I'll fetch it.", to: "yes", set: "parcelAsked" },
          { say: "Not now.", to: "hi" } ] },
        yes: { say: "You're a dear. Sackcloth, tied with red twine, my mark on the side. Over the bridge, through the gate, the healer's is on the arcade to the right.", choices: [ BYE ] },
        still: { say: "Still over the canal, is it? Sister Maelis's, on the arcade past the gate. Sackcloth, red twine.", choices: [ { say: "On my way.", end: true } ] },
        done: { say: "That's the one! Feel the weight of that wool. Dyed in the old way, with the shells off the moat wall. I'll not forget this. Come back when you need something warm.", choices: [ BYE ] },
        packs: { say: "Packs I have. A plain one, canvas, holds eight things more than your belt and pockets will. Or a rucksack: sixteen more, with a bedroll on top. Heavy, mind. If your back isn't up to it, you'll know by the bridge.", choices: [
          { say: "The plain pack.", to: "sold", send: "buy 1 pack" },
          { say: "The rucksack.", to: "sold", send: "buy 1 rucksack" },
          { say: "Not now.", to: "hi" } ] },
        sold: { say: "There. If you've one on already I've set it by your feet: swap them over in your own time. No, no coin. Bring it back full of something interesting.", choices: [
          { say: "Thank you.", to: "hi" },
          BYE ] },
        once: { say: "Cloth comes down from the upper houses. Fine work, old work. The weave's tighter than anything the looms in town can do now. Nobody asks who wore it. I'd not ask either.", choices: [
          { say: "Fair enough.", to: "hi" },
          BYE ] },
        wear: { say: "Something that doesn't catch. The stairs past the first deck are all splinters and nails. And something dark. The lamps up there aren't lit for you.", choices: [
          { say: "Who are they lit for?", to: "lit" },
          BYE ] },
        lit: { say: "Couldn't say. They're lit, though. Every night. You can see them from the quay if the fog lifts.", choices: [ BYE ] },
      },
    },
    "keeper-inn": {
      name: "Old Wenna, at the inn",
      start: "hi",
      nodes: {
        hi: { say: "Sit, if you like. The stew's yesterday's and the ale's last month's, but the fire's tonight's.", when: [
          ["sevenNamedDay", "Sit where you like. There's a Vessaly by my window in broad day, eating my stew, and nobody's come for her. I keep going to the door to look."],
          ["sevenSoldDay", "What'll you have. ... No. No news. I've a room to strip, that's all, and I can't seem to get up the stair."],
          ["pageWennaDay", "Sit by the fire, love. The scholar's gone back where he came from. He left his ink. I've had worse left."],
          ["pageCorvinDay", "They've all read it. Every soul on the quay. I kept that door thirty-one years, and it took one night and a good clear hand."],
        ], choices: [
          { say: "I found the missing page.", to: "page", if: "pageHeld" },
          { say: "There's someone in the seventh room.", to: "known", if: "sevenKnown", unless: ["sevenSoldDay", "sevenNamedDay", "wennaKnows"] },
          { say: "Why is there a page out of the guest book?", to: "mice", if: "innPage", unless: ["pageHeld", "pageGiven"] },
          { say: "I'm hungry.", to: "order" },
          { say: "I'd like to stay the night.", to: "stay", unless: "innRoom" },
          { say: "I need to sit a while.", to: "sit", if: "mindShaken", calm: 0.5 },
          { say: "Any news?", to: "news" },
          { say: "Who drinks here?", to: "who" },
          BYE ] },
        order: { say: "Then you're in luck, and so's the stew. What'll you have?", choices: [
          { say: "A bowl of the stew.", to: "served", give: "stew" },
          { say: "A mug of ale.", to: "served", give: "ale" },
          { say: "Bread.", to: "served", give: "bread" },
          { say: "Nothing, thanks.", to: "hi" } ] },
        served: { say: "Take it to the fire, love, and eat it while it argues with you.", choices: [ BYE ] },
        stay: { say: "Room or bunk? A room's quiet. A bunk's company.", choices: [
          { say: "A room.", to: "room", set: ["innBed", "innRoom"] },
          { say: "A bunk will do.", to: "bunk", set: ["innBunk", "innRoom"] },
          { say: "Not tonight.", to: "hi" } ] },
        room: { say: "The third, then. First floor, end of the passage. Lie down when you like, I'll not let anyone up after you.", choices: [ BYE ] },
        bunk: { say: "Off the stairs, first floor. Take a low one. Somebody'll snore. It might be you.", choices: [ BYE ] },
        news: { say: "The bell in the gate rang twice last week. Nobody pulled it. Wardens say the wind. Wardens say a lot of things.", choices: [
          { say: "What does the bell mean?", to: "bell" },
          { say: "Something else.", to: "hi" },
          BYE ] },
        bell: { say: "Means the Court's calling someone up. Or it did, when there was a Court to call. My mother said you never answer it the first time. Only the second.", choices: [
          { say: "It rang twice.", to: "twice" },
          BYE ] },
        twice: { say: "So it did. Have another cup, love.", choices: [ BYE ] },
        sit: { say: "Then sit. Here, nearest the fire. Nobody's going to ask you anything. ... There. Your colour's coming back.", choices: [ BYE ] },
        who: { say: "Quay folk. Wardens off watch. Climbers, before they climb. Not after, much. I keep their tabs on the board till the chalk fades.", choices: [
          { say: "That's grim.", to: "grim" },
          BYE ] },
        grim: { say: "That's the town. It was grand once. It's still grand, if you squint and don't count the empty windows.", choices: [ BYE ] },
        mice: { say: "Mice.", choices: [
          { say: "Mice with a good knife?", to: "knife" },
          BYE ] },
        knife: { say: "There's all sorts of mice. Some of them have been here a long time, and do no harm, and pay by the month. Eat something.", set: "innSeventh", choices: [ BYE ] },
        known: { say: "Is there. ... Then you've seen her and she's seen you, and here we both still are. She was nine days old when I shut that door. She cut her first teeth on my bar. I'll ask you once. Don't.", set: "wennaKnows", choices: [
          { say: "I won't say a word.", to: "word" },
          { say: "Where's her mother now?", to: "mother" },
          BYE ] },
        word: { say: "Words aren't the trouble. It's faces. There's a man in my back booth who reads them. Go past him looking bored.", set: "innBooth", choices: [ BYE ] },
        mother: { say: "Up. The girl was six. The bell had gone quiet, but quiet isn't the same as finished, and she thought if somebody went, that'd be the account settled. We put a loaf on the stair. It's gone every morning. So's the plate.", choices: [
          { say: "Who takes it?", to: "loaf" },
          BYE ] },
        loaf: { say: "I'm old. I go to bed.", choices: [ BYE ] },
        page: { say: "Give me that. ... No. You found it, so I'll ask, and you'll say. I cut it. I couldn't burn it: it's the only place she's written down. Let me put it back in that cradle and we'll all go on not knowing.", choices: [
          { say: "Here. Put it back.", to: "back", set: ["pageWenna", "pageGiven"], drop: "pageHeld" },
          { say: "Doesn't she get a say?", to: "say" },
          { say: "Not yet.", end: true } ] },
        say: { say: "She does. She's never said it. You ask her, if you've the nerve. I've had thirty-one years and I've always had a pot on.", choices: [
          { say: "Here. Put it back.", to: "back", set: ["pageWenna", "pageGiven"], drop: "pageHeld" },
          { say: "Then I'll ask her.", end: true } ] },
        back: { say: "There. That's that. I'll tell the scholar it was mice, and I'll tell him to his face, and he can take his ruler home.", choices: [ BYE ] },
      },
    },
    // (the way into the deathmatches, 2026-12-23: a teleporter in
    // the town, by the inn's hearth for now, who sends you into a match)
    "keeper-usher": {
      name: "The Usher",
      start: "hi",
      nodes: {
        hi: { say: "Ah. Standing about, with both hands free. I could have you somewhere far worse before that log burns through.", choices: [
          { say: "Send me to the wheel.", to: "wheel" },
          { say: "Send me to the old halls.", to: "halls" },
          { say: "Who are you?", to: "who" },
          BYE ] },
        wheel: { say: "Twenty floors up, open to the sky on every side. They fight with guns there, and they never seem to finish. Leave your things. You'll be lent what you need.", choices: [
          { say: "I'm ready.", go: "match guns" },
          { say: "Somewhere else.", to: "hi" },
          BYE ] },
        halls: { say: "Where the guard used to drill, and where it was buried. One or the other, I don't choose. Blades only. Leave your things, you'll be lent what you need.", choices: [
          { say: "I'm ready.", go: "match melee" },
          { say: "Somewhere else.", to: "hi" },
          BYE ] },
        who: { say: "An usher. When the Court wanted someone upstairs, I saw them to the door. There's no Court now. There are still doors.", choices: [
          { say: "And how do I come back?", to: "back" },
          { say: "Where do they lead?", to: "hi" },
          BYE ] },
        back: { say: "Ask to. You'll be standing where you are now, with the fire on your face. Most people find they don't ask as soon as they meant to.", choices: [
          { say: "Go on, then.", to: "hi" },
          BYE ] },
      },
    },
    // (the inn, 2026-12-23: "I'd like for there to be a barkeep")
    "keeper-inn-barkeep": {
      name: "Joss, behind the bar",
      start: "hi",
      nodes: {
        hi: { say: "What'll it be? No, don't tell me. You've the look of someone who asks questions first.", when: [
          ["sevenNamedDay", "What'll it be? She's paid Orrin's tab. The Vessaly girl. Walked up, asked what was owing, put it on the wood. I said I'd leave the name up. She said she'd want that too."],
          ["sevenSoldDay", "What'll it be? Somebody left a purse on the end of the bar for you. No name. I threw it in the canal, so don't ask me for it."],
          ["pageCorvinDay", "What'll it be? You'll want to be quick, they're reading it aloud at noon again."],
        ], choices: [
          { say: "What have you got?", to: "order" },
          { say: "I'd like to stay the night.", to: "stay", unless: "innRoom" },
          { say: "Whose tab is the longest?", to: "tab" },
          { say: "What's upstairs?", to: "up" },
          { say: "This place is bigger than it looks.", to: "big" },
          BYE ] },
        order: { say: "Stew, ale, bread. It's a short song but we know all the words.", choices: [
          { say: "A bowl of the stew.", to: "served", give: "stew" },
          { say: "A mug of ale.", to: "served", give: "ale" },
          { say: "Bread.", to: "served", give: "bread" },
          { say: "Nothing, thanks.", to: "hi" } ] },
        served: { say: "There. Mind, it's hot, or it's heavy, or it's yesterday's. Sit anywhere that's empty.", choices: [ BYE ] },
        stay: { say: "Wenna's the one for beds, but I know where the hooks are. Room or bunk?", choices: [
          { say: "A room.", to: "room", set: ["innBed", "innRoom"] },
          { say: "A bunk will do.", to: "bunk", set: ["innBunk", "innRoom"] },
          { say: "Not tonight.", to: "hi" } ] },
        room: { say: "Three. First floor, far end of the passage. There's a warming pan if you ask the bed nicely.", choices: [ BYE ] },
        bunk: { say: "First floor, straight off the stairs. The upper ones creak, the lower ones get creaked at.", choices: [ BYE ] },
        tab: { say: "Fellow named Orrin. Went up in the spring, owes for eleven suppers. I've not rubbed it out. You rub it out, that's you saying it.", choices: [
          { say: "Saying what?", to: "saying" },
          BYE ] },
        saying: { say: "You know what. Drink up.", choices: [ BYE ] },
        up: { say: "Beds. Three on the first floor, a bath, the bunks. More over that. Books, if you're the sort.", choices: [
          { say: "How many rooms in all?", to: "rooms" },
          { say: "Something else.", to: "hi" },
          BYE ] },
        rooms: { say: "Six.", choices: [
          { say: "I counted seven doors.", to: "seven" },
          BYE ] },
        seven: { say: "Then you miscounted. Ask Wenna, if you want your supper cold.", set: ["innSeventh"], choices: [ BYE ] },
        big: { say: "It grew. The old host knocked through to the aqueduct and put a fire in its leg. The Wardens came to complain and stayed for the warm.", choices: [
          { say: "Something else.", to: "hi" },
          BYE ] },
      },
    },
    "keeper-inn-cook": {
      name: "Marta, in the kitchen",
      start: "hi",
      nodes: {
        hi: { say: "Out. Unless you're carrying onions.", when: [
          ["sevenSoldDay", "Out. ... I made the plate up last night. I'd the cloth over it before I remembered."],
          ["sevenNamedDay", "Out. Unless you're carrying onions. She came in here! By the front! She said it was better hot."],
        ], choices: [
          { say: "Is the plate for the seventh room?", to: "plate", if: "innSeventh", unless: ["innPlate", "sevenSoldDay", "sevenNamedDay", "pageCorvinDay"] },
          { say: "It smells good.", to: "good" },
          { say: "Who eats all this?", to: "eats" },
          BYE ] },
        good: { say: "It smells of bones and patience. Stand by the range a minute if you're cold. A minute.", choices: [ BYE ] },
        eats: { say: "Quay men at noon, Wardens at dusk. And one plate goes up the back stair at night and comes down clean. I don't cook for talkers, so don't ask me who.", choices: [ BYE ] },
        plate: { say: "I said I don't cook for talkers. ... My knees and that stair have come to an understanding, which is I don't. You could take it. After midnight. Two knocks, a wait, one knock, and set it down and don't look surprised.", choices: [
          { say: "I'll take it up.", to: "take", set: "innPlate" },
          { say: "Not tonight.", end: true } ] },
        take: { say: "Under the cloth, there. Second floor. The door with nothing on its tally. If it goes cold, that's on you.", choices: [ BYE ] },
      },
    },
    // (the inn's regulars, inn.js: met here first, their stories come later)
    "keeper-inn-porter": {
      name: "Odo, the night porter",
      start: "hi",
      nodes: {
        hi: { say: "Mind the third stair. It isn't loose. It just doesn't like being surprised.", when: [
          ["sevenSoldDay", "There's one key she doesn't count any more. I still do. Six hundred and four. Sorry."],
          ["sevenNamedDay", "Mind the third stair. She came down it last night with a candle, in shoes. In shoes. I lost count. I sat there and I'd lost count."],
          ["innKeysBack", "They were on the hook at dawn. I counted. Then I counted them again, for the pleasure of it."],
        ], choices: [
          { say: "You rang the bell in the gate.", to: "bell", if: "innBell", unless: "odoBell" },
          { say: "Lend me the keys. Just tonight.", to: "lend", if: ["odoBell", "innSeventh"], unless: ["innKeys", "sevenSoldDay", "sevenNamedDay"] },
          { say: "Anything left to eat?", to: "order" },
          { say: "I'd like to stay the night.", to: "stay", unless: "innRoom" },
          { say: "Quiet night?", to: "quiet" },
          { say: "You keep the keys?", to: "keys" },
          BYE ] },
        order: { say: "There's the pot, there's the barrel, there's the heel of the loaf.", choices: [
          { say: "A bowl of the stew.", to: "served", give: "stew" },
          { say: "A mug of ale.", to: "served", give: "ale" },
          { say: "Bread.", to: "served", give: "bread" },
          { say: "Nothing, thanks.", to: "hi" } ] },
        served: { say: "I'll have the bowl back. I count those, too.", choices: [ BYE ] },
        stay: { say: "At this hour? Room or bunk.", choices: [
          { say: "A room.", to: "room", set: ["innBed", "innRoom"] },
          { say: "A bunk will do.", to: "bunk", set: ["innBunk", "innRoom"] },
          { say: "Not tonight.", to: "hi" } ] },
        room: { say: "The third. First floor, the end. If you hear walking above you, you didn't.", choices: [ BYE ] },
        bunk: { say: "Off the stairs. Go in soft, they've only just stopped talking.", choices: [ BYE ] },
        quiet: { say: "Four hundred and twelve. Sorry. I count. You get in the way of it, in my old work, and then the work stops and the counting doesn't.", choices: [
          { say: "What was your old work?", to: "work" },
          BYE ] },
        work: { say: "Rope. I pulled a rope. Is that your cup? I'll take that cup.", choices: [ BYE ] },
        keys: { say: "From last bell till bread. Then they go back to Wenna and she counts them too. There's one she counts twice.", choices: [
          { say: "The seventh room's?", to: "seventh", if: "innSeventh" },
          BYE ] },
        seventh: { say: "Who's been talking? Joss. It'd be Joss. There's no lamp in there and I've never seen one, and that's all I've never seen.", choices: [ BYE ] },
        bell: { say: "... Who said? No. It doesn't matter who said. Yes. You pull it when the word comes down, and you don't ask who for. Then one night it was a name I knew. She'd stood me a supper the night before. Baby on her arm.", choices: [
          { say: "Did you ring it?", to: "rang" },
          BYE ] },
        rang: { say: "Once. Twice. You're meant to give it three. I stood there with the rope in my hand and I let go of the rope. And the word never came down again, for anyone, so you tell me what I stopped. I've been counting to three ever since. I go straight past it.", set: "odoBell", choices: [
          { say: "Lend me the keys. Just tonight.", to: "lend", if: "innSeventh", unless: "innKeys" },
          { say: "You did right.", to: "right", calm: 0.2 },
          BYE ] },
        right: { say: "That's kind. I'd like it to be a number.", choices: [ BYE ] },
        lend: { say: "She counts them at dawn. I count them at dawn. If there's one short at dawn I'll have to say why, and I'm no good at why. ... Till dawn. That one sticks. Lift, then turn.", choices: [
          { say: "Till dawn.", to: "lent", set: "innKeys", drop: "innKeysBack" },
          { say: "Keep them.", end: true } ] },
        lent: { say: "If she's in, knock anyway. It's her door. It's the only thing that is.", choices: [ BYE ] },
      },
    },
    "keeper-inn-potboy": {
      name: "Pell, with the pots",
      start: "hi",
      nodes: {
        hi: { say: "Are you a climber? You are. You've got the boots. How far up have you been?", choices: [
          { say: "Not far yet.", to: "far" },
          { say: "Would you go?", to: "go" },
          BYE ] },
        far: { say: "It gets quiet past the second landing. That's, I mean, people say. It gets so quiet you hear your own teeth.", choices: [
          { say: "Which people?", to: "people" },
          BYE ] },
        people: { say: "Just people. I've pots to do.", set: ["innPell"], choices: [ BYE ] },
        go: { say: "Tomorrow, if she'd let me. I've a rope. I've half a rope. Don't tell Marta about the rope.", choices: [ BYE ] },
      },
    },
    "keeper-inn-scholar": {
      name: "Corvin, a scholar",
      start: "hi",
      nodes: {
        hi: { say: "If you've come about the ink, it was like that when I sat down.", when: [
          ["pageCorvinDay", "Sit, sit! They've asked for a second copy at the Hall. A second copy! The Vessalys have asked for the first one back. ... I'd have liked to thank the lady. Nobody seems to know where she's gone."],
          ["sevenNamedDay", "She came up and asked me for the pen. I turned the book round and she wrote it herself, on the line, and blotted it. Two hundred years of history, and I've finally seen some."],
        ], choices: [
          { say: "Is this your missing page?", to: "page", if: "pageHeld" },
          { say: "Where would a page like that go?", to: "where", if: "innPage", unless: ["pageHeld", "pageGiven"] },
          { say: "Who rang the bell, before it stopped?", to: "ringer", if: "innPage", unless: "innBell" },
          { say: "What are you reading?", to: "books" },
          { say: "Which room is yours?", to: "room" },
          BYE ] },
        books: { say: "Guest books. Two hundred years of who slept here and what they owed. It's the only honest history in the town, because nobody thought it was one.", choices: [
          { say: "Found anything?", to: "found" },
          BYE ] },
        found: { say: "A gap. One page, cut close with a good knife, in the year the bell stopped. Wenna says mice. I've never met a mouse with a good knife.", set: ["innPage"], choices: [ BYE ] },
        room: { say: "The fifth, over the taproom. I hear every song twice: once through the floor, and once in my sleep.", choices: [
          { say: "And who has the seventh?", to: "seventh", if: "innSeventh" },
          BYE ] },
        seventh: { say: "Someone who walks lightly and pays on time. It's in the book every month, with a line where the name goes.", choices: [ BYE ] },
        where: { say: "Not far. You burn a page with your bare hands, in a temper. You cut one with a straight edge because you mean to keep it. It's in this house. I've looked everywhere I've been let.", choices: [
          { say: "And where haven't you been let?", to: "let" },
          BYE ] },
        let: { say: "Wenna's room. The cook's flour. And there's a door along the passage that they tell me is a cupboard.", set: "innSeventh", choices: [ BYE ] },
        ringer: { say: "He signed in here every payday. 'O. Tarn, ringer.' A great looped O. And then one spring he stops being a ringer, and the same looped O turns up under the wages. Night porter.", set: "innBell", choices: [ BYE ] },
        page: { say: "Where did you... Don't tell me. Hold it to the light. 'Called twice, not gone.' The Vessalys have sat on the Hall's bench for thirty-one years on the strength of a daughter who answered the bell. They were given a seat for it. And she was here. Eating soup.", choices: [
          { say: "What will you do with it?", to: "do" },
          { say: "It's yours. Print it.", to: "print", set: ["pageCorvin", "pageGiven"], drop: "pageHeld" },
          { say: "I'm still deciding.", end: true } ] },
        do: { say: "Copy it fair, and nail it to the Hall's own door. It's true, you see. I've read eleven thousand suppers to get to one true thing. ... Yes. I know there's someone at the end of it. I do hear her walking.", choices: [
          { say: "It's yours. Print it.", to: "print", set: ["pageCorvin", "pageGiven"], drop: "pageHeld" },
          { say: "Then you know why I can't.", end: true } ] },
        print: { say: "Shut the door. No, open it. No. Fetch me a candle. It'll be up by morning.", choices: [ BYE ] },
      },
    },
    "keeper-inn-widow": {
      name: "Aldis",
      start: "hi",
      nodes: {
        hi: { say: "You're letting the draught at me. No, stay. You can see the Tower door from here, if you sit straight.", choices: [
          { say: "Are you waiting for someone?", to: "wait" },
          { say: "Do you stay here?", to: "stay" },
          BYE ] },
        wait: { say: "My husband. Orrin. He went up in the spring. They call me the widow, and I let them, it saves an argument.", choices: [
          { say: "You think he's alive?", to: "alive" },
          { say: "Joss still keeps his tab.", to: "tab" },
          BYE ] },
        alive: { say: "He'd a ring that never came off, not for soap, not for the healer. If he were dead, somebody would be selling it by now. I look at a great many hands.", set: ["innRing"], choices: [ BYE ] },
        tab: { say: "Eleven suppers. I could pay it. I'd rather he did.", choices: [ BYE ] },
        stay: { say: "The fourth room. It has the window. I asked for the window.", choices: [ BYE ] },
      },
    },
    "keeper-inn-sergeant": {
      name: "Sergeant Hask, of the Wardens",
      start: "hi",
      nodes: {
        hi: { say: "I'm not on watch. If something's on fire, tell the man in the square. If it's a small fire, tell him slowly.", when: [
          ["pageCorvinDay", "I'm not on watch. If I were, I'd be outside the Vessalys' house, keeping people from throwing cabbages at it. Good arm, some of them."],
          ["sevenSoldDay", "I'm not on watch. A carriage came round to the yard before light, blinds down. Papers all in order. I looked at them a long time and they went on being in order."],
        ], choices: [
          { say: "Is the town safe at night?", to: "night" },
          { say: "What do you make of this place?", to: "inn" },
          BYE ] },
        night: { say: "The lit parts are. We light the parts that are.", choices: [ BYE ] },
        inn: { say: "Good chair, good stew. Deep cellar, for a house that says it hasn't got one. But I sit up here, don't I, so what would I know.", choices: [
          { say: "What's in the cellar?", to: "cellar" },
          BYE ] },
        cellar: { say: "Cellar? You've had enough. Or I have.", set: ["innCellar"], choices: [ BYE ] },
      },
    },
    "keeper-inn-singer": {
      name: "Linnet, who sings",
      start: "hi",
      nodes: {
        hi: { say: "Give me a name that rhymes with stair. I've used up all the honest ones.", when: [
          ["sevenNamedDay", "I took a verse out last night. The second one ever. She asked if she could have the tune anyway, so now it's just her walking down a stair, and no words. It's the best thing in the song."],
          ["sevenSoldDay", "I'd a verse for someone going up. I haven't got one for someone being fetched."],
        ], choices: [
          { say: "Where do the songs come from?", to: "songs" },
          { say: "When do you sing?", to: "when" },
          BYE ] },
        songs: { say: "Whoever goes up gets a verse. Name, boots, which door. If they come down, I take it out again. It's a long song, now.", choices: [
          { say: "How many have you taken out?", to: "out" },
          { say: "Is Orrin in it?", to: "orrin", if: "innRing" },
          BYE ] },
        out: { say: "One. A boy. He asked me not to say, so don't you ask me who washes your cup.", set: ["innPell"], choices: [ BYE ] },
        orrin: { say: "Verse forty. I sing it quiet when she's in the room. She taps the time with one finger. She's always a little ahead of me.", choices: [ BYE ] },
        when: { say: "After supper, till they stop throwing pennies, and then a bit more, for spite.", choices: [ BYE ] },
      },
    },
    "keeper-inn-booth": {
      name: "Someone in the back booth",
      start: "hi",
      nodes: {
        hi: { say: "That seat is taken.", when: [
          ["sevenNamedDay", "I've been told to stand up when she comes in. I'd got to my feet before I remembered being told."],
          ["sevenKnown", "You've been upstairs. You came down looking very bored."],
        ], choices: [
          { say: "There's a woman in the seventh room.", to: "sold", if: "sevenKnown", unless: ["sevenSold", "sevenKept", "sevenNamed"], set: "sevenSold" },
          { say: "I looked. It's a cupboard.", to: "kept", if: "sevenKnown", unless: ["sevenSold", "sevenKept", "sevenNamed"], set: "sevenKept" },
          { say: "Who do you serve?", to: "serve", if: "innBooth", unless: "sevenNamedDay" },
          { say: "What happens now?", to: "now", if: "sevenNamedDay" },
          { say: "There's nobody in it.", to: "nobody" },
          { say: "Who are you waiting for?", to: "wait" },
          BYE ] },
        nobody: { say: "No. There isn't, is there.", choices: [ BYE ] },
        wait: { say: "For a light to go on, upstairs, in a room this house says it doesn't have. You'd tell me if you saw one. You have that sort of face.", set: ["innSeventh", "innBooth"], choices: [ BYE ] },
        serve: { say: "A house on the Hall steps, with a very good name. They mislaid something here, before my time. They'd like to be sure it's still mislaid.", choices: [
          { say: "And if it isn't?", to: "isnt" },
          BYE ] },
        isnt: { say: "Then a carriage, and a dry room a long way from here, and nobody unkind. They've thought about it a great deal. They've had thirty-one years to think of the word 'comfortable'.", choices: [ BYE ] },
        sold: { say: "Thank you. You needn't look like that. You'll find something on the bar, and by tomorrow you won't find me.", choices: [
          { say: "Wait.", to: "wait2" },
          BYE ] },
        wait2: { say: "No. You see, I've been doing that.", choices: [ BYE ] },
        kept: { say: "A cupboard. ... Eight winters in this booth, and it's a cupboard. They'll be so relieved. Do you know, I believe I am.", choices: [ BYE ] },
        now: { say: "She walked over, in front of everyone, and said 'Tell them I'm in.' So I went and told them. There was a very long silence. I enjoyed it more than I should.", choices: [ BYE ] },
      },
    },
    // (the inn's first stories, 2026-12-23: tale.js) The one in the seventh room
    "keeper-inn-seventh": {
      name: "Someone who isn't here",
      names: [["ilseTold", "Ilse"], ["sevenNamedDay", "Ilse"]],
      start: "hi",
      nodes: {
        hi: { say: "You haven't seen me, and I haven't heard you on the stair. Shall we leave it there? People generally do.", when: [
          ["sevenNamedDay", "Ilse Vessaly. I've been practising. It comes out louder than I mean it to. Will you sit? I've never had to ask anyone that, either."],
          ["sevenKeptDay", "Sit down, it isn't taken. He's gone, did you see? Eight winters. I've come to find out what's so good about this booth. It's the stew. It's hot, down here."],
        ], choices: [
          { say: "This was in the cradle.", to: "page", if: "pageHeld" },
          { say: "Who are you?", to: "who", unless: "sevenNamedDay" },
          { say: "There's a man downstairs, watching for a light.", to: "man", if: "innBooth", unless: ["sevenKeptDay", "sevenNamedDay"] },
          { say: "I brought your supper.", to: "supper", if: "innPlate", drop: "innPlate" },
          { say: "Who's the loaf on the stair for?", to: "loaf", if: "innLoaf" },
          { say: "What will you do now?", to: "next", if: "sevenNamedDay" },
          { say: "Goodnight.", end: true } ] },
        supper: { say: "Marta's knees again. It's still warm. It's never still warm. Sit, there's another plate. There's always another plate. I don't know which of us Wenna does that for.", choices: [
          { say: "Who are you?", to: "who" },
          { say: "Goodnight.", end: true } ] },
        who: { say: "I'm a line in the guest book with nothing written on it. I come in when the porter's back is turned and I'm gone before the bread. I mend nets on the far quay. I'm quite good. They think I'm called Ann.", choices: [
          { say: "And what are you called?", to: "called", set: "ilseTold" },
          { say: "Goodnight.", end: true } ] },
        called: { say: "Ilse. My mother was called up when I was nine days old, and stayed. You aren't supposed to be able to stay. Her family told the Hall she'd gone like a good daughter, and they were given something for it. So she couldn't be here. So I'm not.", choices: [
          { say: "Is it written down anywhere?", to: "written" },
          { say: "I'll keep it to myself.", to: "keep" },
          { say: "Goodnight.", end: true } ] },
        written: { say: "Once. It's in the cradle, under the linen. It's been there as long as I have. I never could decide about it. You might have a look. You might be better at it.", choices: [
          { say: "Goodnight.", end: true } ] },
        keep: { say: "Then you're the fourth. It's getting to be a crowd.", choices: [ { say: "Goodnight.", end: true } ] },
        man: { say: "In the booth. Yes. I've watched him watching. He's got a hole in his left glove. If he asked you, you could say it's a cupboard. It is, nearly.", choices: [
          { say: "He'll ask.", to: "ask" },
          { say: "Goodnight.", end: true } ] },
        ask: { say: "Then you'll say something, and I'll find out what by whether there's a carriage in the yard. That isn't a threat. It's just how I find things out.", choices: [ { say: "Goodnight.", end: true } ] },
        loaf: { say: "She went up in the end. I was six. She said if somebody went, nobody would come. Wenna puts it out. It's always gone. I've never sat up to see what takes it. I think if it were birds I'd have to stop.", choices: [ { say: "Goodnight.", end: true } ] },
        page: { say: "So you picked it up. I've had my hand on it a hundred times. If Wenna has it, I'm safe till I die of it. If the scholar has it, I'm famous by breakfast. What did you mean to do?", choices: [
          { say: "Give it to you. It's your name.", to: "name", set: ["pageIlse", "sevenNamed", "pageGiven"], drop: "pageHeld" },
          { say: "I don't know yet.", to: "dont" } ] },
        dont: { say: "No. It's heavy, for paper.", choices: [ { say: "Goodnight.", end: true } ] },
        name: { say: "'Oriel Vessaly, and a daughter.' And a daughter. ... I think I'll go down to breakfast. I've never seen that room with the sun in it. What does one wear?", choices: [
          { say: "Shoes.", to: "shoes" },
          { say: "Goodnight, Ilse.", end: true } ] },
        shoes: { say: "Shoes! Yes. They'll hear me coming.", choices: [ { say: "Goodnight, Ilse.", end: true } ] },
        next: { say: "Eat something hot. Answer to it when I'm called. The bell rang twice last week, did you hear? Nobody pulled it. They always leave out that there's a third.", choices: [ { say: "Goodbye, Ilse.", end: true } ] },
      },
    },
    // (things in the inn that can be looked at, tale.js THINGS: the same box)
    "thing-ledger": {
      name: "The guest book",
      start: "hi",
      nodes: {
        hi: { say: "This month's page, in Wenna's square hand. The fourth: Aldis, widow, by the month. The fifth: Corvin, scholar, by the month, in arrears. The sixth: Linnet, paid in songs, crossed out, paid in songs.", choices: [
          { say: "Who has the third?", to: "third" },
          { say: "Read further down.", to: "down" },
          { say: "Close it.", end: true } ] },
        third: { say: "The third: let by the night. The last few names have been written small, to leave room for more.", when: [
          ["innBed", "The third: let tonight. Where your name should go Wenna has drawn, quite carefully, a pair of boots."],
        ], choices: [
          { say: "Read further down.", to: "down" },
          { say: "Close it.", end: true } ] },
        down: { say: "Under the sixth there is one more line. No number. No name, only a rule drawn where one would go. Paid. Last month the same. The month before, the same. Paid, paid, paid.", set: "innSeventh", when: [
          ["sevenNamedDay", "Under the sixth there is one more line. The seventh: Ilse Vessaly. It is in a different hand, very upright, and the ink has been blotted twice."],
          ["sevenSoldDay", "Under the sixth there is one more line. No number, no name. It says: gone. The pen has gone through the paper."],
          ["pageCorvinDay", "Under the sixth there is one more line. No number, no name. Someone has written a name there, in pencil, and a question mark, and somebody else has rubbed it out."],
        ], choices: [ { say: "Close it.", end: true } ] },
      },
    },
    "thing-old-book": {
      name: "An old guest book",
      start: "hi",
      nodes: {
        hi: { say: "Thirty-one years back, by the date. It lies open where the scholar left it. A ruler marks the place.", choices: [
          { say: "Look where the ruler is.", to: "gap" },
          { say: "Turn back a page.", to: "before" },
          { say: "Leave it.", end: true } ] },
        gap: { say: "A stub, a finger wide, cut dead straight. The page before it ends in spring. The page after begins in spring. Whatever is missing, it was nine or ten nights long.", set: "innPage", when: [
          ["sevenNamedDay", "The page is back. It has been pasted in along the stub, a little crooked, by someone who had never pasted anything."],
        ], choices: [
          { say: "Turn back a page.", to: "before" },
          { say: "Leave it.", end: true } ] },
        before: { say: "Paydays. 'O. Tarn, ringer, ale and a bed.' Every month, a great looped O. After the gap the same O is in the wages, with the other word gone: 'O. Tarn, nights.'", set: "innBell", choices: [
          { say: "Look where the ruler is.", to: "gap" },
          { say: "Leave it.", end: true } ] },
      },
    },
    "thing-table": {
      name: "A table laid for two",
      start: "hi",
      nodes: {
        hi: { say: "Two plates, two cups. One of each is worn soft at the rim. The other has never been used. The candle has been pinched out, not burned down, and the chair is still warm.", set: "sevenKnown", when: [
          ["sevenSoldDay", "Two plates, two cups, both clean. The candle is new. Nobody has thought to take the second chair away."],
          ["sevenNamedDay", "Two plates, two cups. Both have been used."],
        ], choices: [
          { say: "Look at the wall by the bed.", to: "wall" },
          { say: "Leave it as it is.", end: true } ] },
        wall: { say: "Scratches, in tens. Thirty-one of them. The first ones are low down, about as high as a child of four could reach, and go back for the years before.", choices: [ { say: "Leave it as it is.", end: true } ] },
      },
    },
    "thing-cradle": {
      name: "A cradle",
      start: "hi",
      nodes: {
        hi: { say: "Clean linen, folded square, though nothing has slept here in a very long time. Something under it crackles.", when: [
          ["pageGiven", "Clean linen, folded square. Nothing under it now."],
          ["pageHeld", "Clean linen, folded square. You have what was under it."],
        ], choices: [
          { say: "Look under the linen.", to: "page", unless: ["pageHeld", "pageGiven"] },
          { say: "Leave it.", end: true } ] },
        page: { say: "A page, cut dead straight. 'The seventh. Oriel Vessaly, and a daughter, nine days old. A year paid ahead, in rings. Called once by the bell: not gone. Called twice: not gone.' And under that, in Wenna's hand: 'The house on the steps says she went. We have agreed not to correct them.'", set: ["innPage", "sevenKnown"], choices: [
          { say: "Take it.", end: true, set: "pageHeld" },
          { say: "Put it back.", end: true } ] },
      },
    },
    // (the Shooting Gallery, Ed 2026-12-20: the crews' night gun yard in
    // the Rag Warren, duels to the death)
    "keeper-gallery": {
      name: "Vesk, who runs the Gallery",
      start: "hi",
      nodes: {
        hi: { say: "New face. Guns are on the table, they're loaded, they're lent. You walk into the lane holding one, somebody walks in at the other end holding another. One of you walks out.", choices: [
          { say: "Put me in the lane.", to: "lane", if: "mindCruel" },
          { say: "Who do I fight?", to: "who" },
          { say: "What do I get?", to: "get" },
          { say: "Is this allowed?", to: "law" },
          BYE ] },
        who: { say: "Whoever the crews bring. Pit fighters who got tired of losing to the guild's dull blades. Debtors. Volunteers, so they tell me.", choices: [ BYE ] },
        get: { say: "You get to walk out. The house gets the rest. Take it up with the Hall if you don't like it. They won't come down here after dark either.", choices: [ BYE ] },
        lane: { say: "Tonight. Whoever walks in the other end, take as long as you like with them. The crews pay extra for long.", choices: [ BYE ] },
        law: { say: "The guild keeps the Pit, the Hall keeps the guild, and nobody keeps the Warren. The gate's chained by day. That's as legal as we get.", choices: [ BYE ] },
      },
    },
    "keeper-gate-north": {
      name: "A watchman at the North Gate",
      start: "hi",
      nodes: {
        hi: { say: "North Gate. Road runs up into the downs from here, past the mills. Mind the carts.", choices: [
          { say: "What's up there?", to: "up" },
          { say: "Anything I should know?", to: "warn" },
          BYE ] },
        up: { say: "Farms, mostly. And the old meadow on the high down, a good long walk. Best view of the Tower there is, they say. Never saw the point of looking at it myself.", choices: [ BYE ] },
        warn: { say: "Gate's open dawn to dark. After that you knock and you wait, and I don't hurry.", choices: [ BYE ] },
      },
    },
    "keeper-gate-north-2": {
      name: "A watchman, leaning on his spear",
      start: "hi",
      nodes: {
        hi: { say: "In or out, keep moving.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-guard": {
      name: "A crewman at the gate",
      start: "hi",
      nodes: {
        hi: { say: "Gallery opens after dark. Before that it's a burnt-out block and you're a stranger standing in it.", choices: [
          { say: "What happens after dark?", to: "dark" },
          BYE ] },
        dark: { say: "Vesk lends you a gun, and you find out if you're any good with it. Bring nothing you'd miss.", choices: [ BYE ] },
      },
    },
    "keeper-buyer": {
      name: "Tull, who buys things",
      start: "hi",
      nodes: {
        hi: { say: "Bring it down, I'll weigh it. Bronze, glass, anything with a crest on it. Especially anything with a crest on it.", choices: [
          { say: "Why the crests?", to: "crest" },
          { say: "What's worth the most?", to: "most" },
          BYE ] },
        crest: { say: "There's a gentleman pays well for them. Never comes himself. Sends a boy with a sealed note and a full purse. I don't open the note.", choices: [
          { say: "Who is he?", to: "who" },
          BYE ] },
        who: { say: "If I knew, I'd charge him more. Bring me crests.", choices: [ BYE ] },
        most: { say: "Things nobody's touched in a thousand years and that still look new. You'd be amazed how much of that comes down the stair. Gives me the shivers, honestly. Pays well, though.", choices: [ BYE ] },
      },
    },
    "keeper-healer": {
      name: "Sister Maelis, the healer",
      start: "hi",
      nodes: {
        hi: { say: "Bandages, salves, a clean needle. Sit down if you're bleeding. Stand if you're not, I've only the one stool.", choices: [
          { say: "Isaura's parcel came here by mistake.", to: "parcel", if: "parcelAsked", unless: "parcelGot" },
          { say: "I can't stop shaking.", to: "tea", if: "mindShaken", calm: 0.5 },
          { say: "Can I help with anything?", to: "help", if: "mindKind", calm: 0.3 },
          { say: "Do many come down hurt?", to: "hurt" },
          { say: "Why set up across the canal?", to: "canal" },
          BYE ] },
        parcel: { say: "The bundle by the door? I wondered whose it was. Take it, it's been in my way all morning. And tell Isaura her carter drinks.", choices: [ BYE ] },
        hurt: { say: "Hurt, yes. Bitten, cut, fallen. The ones that worry me come down without a mark and can't sleep. They say the halls up there go on longer than the Tower is wide.", choices: [
          { say: "Do you believe them?", to: "believe" },
          BYE ] },
        believe: { say: "I believe they believe it. Go carefully, and don't come back needing me.", choices: [ BYE ] },
        tea: { say: "That's not a wound I can bind. But I can make you tea. Drink it slowly. ... Better? Fear's a fever. It breaks, if you let it.", choices: [ BYE ] },
        help: { say: "Roll those bandages, then. Tight, not too tight. ... There. You've good hands. Don't let the Tower have them.", choices: [ BYE ] },
        canal: { say: "Closer to the Tower. When they come down, this is the first door with a light in it. I'd rather they found me than the canal.", choices: [ BYE ] },
      },
    },
    "keeper-hall": {
      name: "Steward Aldric, of the Hall",
      start: "hi",
      nodes: {
        hi: { say: "The Hall keeps what you leave with it, under seal, in the vaults below. That is all the Hall does now. It used to do a great deal more.", when: [
          ["pageCorvinDay", "Good day. The bench is one family shorter this morning. There was a paper on my door. The Hall has no opinion of it. I have read it four times."],
          ["sevenNamedDay", "Good day. A lady came in, wrote her name in the roll and asked for nothing whatever. The roll had her down as gone up. I have had to rule a line through it. My hand shook."],
        ], choices: [
          { say: "What did it used to do?", to: "used" },
          { say: "Tell me about the Court.", to: "court" },
          BYE ] },
        used: { say: "Taxes. Judgements. Weddings, for families of standing. All of it in the King's name, and his seal came down the stair every spring. Then it came every second spring. Then it stopped.", choices: [
          { say: "When did it stop?", to: "stop" },
          BYE ] },
        stop: { say: "Before my time. Before my master's. The ledgers say the last seal was pressed in good red wax and the date was left blank. I've looked at it more often than I should.", choices: [ BYE ] },
        court: { say: "The King's household lived in the Tower, above the first deck, in the towers within the Tower. Courtiers, guards, cooks, the lot. They went up and didn't come down, a few at a time, over a long time.", choices: [
          { say: "And the King?", to: "king" },
          BYE ] },
        king: { say: "Long may he reign. That is what we say. I find I can't say it any other way.", choices: [ BYE ] },
      },
    },
    // the rest: a short word in passing, one of a few by seed
    browse0: { name: "A shopper", start: "a", nodes: { a: { say: "Prices are up again. Everything that comes down the stair is dearer than what we make, and better. Shouldn't be that way round.", choices: [ BYE ] } } },
    browse1: { name: "A shopper", start: "a", nodes: { a: { say: "I'm only looking. My husband says I'm only ever looking. He's not wrong.", choices: [
      { say: "Find anything?", to: "b" }, BYE ] }, b: { say: "A comb. Silver. Older than this town, the man says. It hasn't a scratch on it.", choices: [ BYE ] } } },
    browse2: { name: "A shopper", start: "a", nodes: { a: { say: "Don't buy the dried fish at the end stall. Trust me.", choices: [ BYE ] } } },
    guard: { name: "A Warden on his round", start: "a", nodes: {
      a: { say: "Keep it sheathed in the square and we'll get along.", choices: [ { say: "And if I don't?", to: "b" }, BYE ] },
      b: { say: "Then somebody shouts, and I come. I'm not fast, but it's a small town.", choices: [ BYE ] },
    } },
    walk0: { name: "A passer-by", start: "a", nodes: { a: { say: "Evening. Or is it? The fog makes it hard to tell, and the bell's no help.", choices: [ BYE ] } } },
    walk1: { name: "A passer-by", start: "a", nodes: { a: { say: "You're new. Going up? Don't look at me like that, everyone new is going up.", choices: [
      { say: "And if I am?", to: "b" }, BYE ] }, b: { say: "Then go in daylight, and count your steps. My brother didn't count his.", choices: [ BYE ] } } },
    walk2: { name: "A passer-by", start: "a", nodes: { a: { say: "Lamplighters missed the quay again. Third night. Somebody ought to say something to the Hall.", choices: [ BYE ] } } },
    walk3: { name: "A passer-by", start: "a", nodes: { a: { say: "Sorry, can't stop. The tide in the canal turns soon and the boats won't wait.", choices: [ BYE ] } } },
  };
  const BROWSE = ["browse0", "browse1", "browse2"], WALK = ["walk0", "walk1", "walk2", "walk3"];

  // (nerve, Ed 2026-12-20: NPCs "proactively recognizing a hollow look in
  // your eye or a psychopathic glint on your face, or that you're a truly
  // kind person") What the speaker says of the player's bearing
  // (Nerve.bearing) before anything else, in their own voice: a keeper's
  // own line, else the folk's. An entry `{ say, shun }` with shun: they
  // will not talk past it.
  const REMARKS = {
    "keeper-smith": {
      shaken: "Your hands are shaking. Sit a moment before you touch anything sharp.",
      hollow: "You've the look my grandfather's master had when he came down. Like he'd left something up there.",
      cruel: "I've sold blades to men with that look. I didn't like it then either.",
      hungry: "Whatever you're thinking with that look, don't think it in my shop.",
      ruthless: "Done a lot of killing, have you? It shows in how you stand.",
      kind: "You've a decent face. Mind it stays that way up there.",
    },
    "keeper-outfitter": {
      shaken: "Oh, love, you're white as linen. Sit, sit, before you fall.",
      hollow: "You look like the cloth that comes down. Fine work, and nobody inside it.",
      cruel: "Keep your hands where I can see them, please.",
      hungry: "I... I'm closing soon. Very soon.",
      ruthless: "There's blood in the seams of that. I'll not ask whose.",
      kind: "There's a sweet face. You remind me of my boy.",
    },
    "keeper-inn": {
      shaken: "Sit by the fire, love, you're shaking like a leaf.",
      hollow: "I've seen that stare on climbers. The ones who come back. Not many words left in them after.",
      cruel: "The fire's for guests. I'll decide if you're one.",
      hungry: { say: "No rooms tonight. No, not for you. Go on.", shun: true },
      ruthless: "Climbers who fight like you don't run tabs. You pay up front.",
      kind: "You've a kind look. The first cup's on the house.",
    },
    // (the Usher turns nobody away)
    "keeper-usher": {
      shaken: "Your hands are shaking. They'll stop once you're there. They always do.",
      hollow: "I know that look. I used to see it on the way down.",
      cruel: "Oh, they'll like you.",
      hungry: "So eager. I needn't have got up.",
      ruthless: "Back again, by the look of you. Or as good as.",
      kind: "You've a gentle face. I'd leave it here, if I could.",
      },
    "keeper-inn-barkeep": {
      shaken: "Here, hold on to the bar. It's bolted down.",
      hollow: "You're looking at the bottles like there's someone behind them.",
      cruel: "I keep a cudgel under here. Just so we both know.",
      hungry: { say: "Bar's closed. To you it's closed.", shun: true },
      ruthless: "Wipe your hands before you touch my counter.",
      kind: "You can sit at my end any night.",
    },
    "keeper-inn-cook": {
      shaken: "Sit on that sack before you go down.",
      cruel: "The knives are counted.",
      hungry: { say: "Out of my kitchen. Now.", shun: true },
      kind: "Go on, take a heel of that loaf. You didn't get it from me.",
    },
    "keeper-gallery": {
      shaken: "Shaking? Good. The steady ones scare me.",
      hollow: "Now there's a face for the lane. Nothing on it at all.",
      cruel: "Heard about you. The crews like a show. Don't make it a mess on my floor.",
      hungry: "You want in the lane bad, don't you. I can see it on you. Easy.",
      ruthless: "You, I'd bet on.",
      kind: "Soft eyes. You'll not last a night in the lane.",
    },
    "keeper-gate-north": {
      shaken: "You look like you've seen something. Go on through, get some air.",
      cruel: "Keep your hands where I can see them on the way out.",
      kind: "Safe road, friend.",
    },
    "keeper-gallery-guard": {
      shaken: "You're shaking, stranger. Go home.",
      hungry: "The boss'll like you. I don't.",
      kind: "Wrong part of town for a face like yours.",
    },
    "keeper-buyer": {
      shaken: "Steady on, you'll drop something.",
      hollow: "You look like the things that come down the stair. New, and a thousand years old.",
      cruel: "Whatever you're bringing me, I don't want to know where it came from.",
      hungry: "Put it on the counter and step back. Further. Thank you.",
    },
    "keeper-healer": {
      shaken: "Sit down. No, don't argue, your hands are shaking.",
      hollow: "This is what I meant. The ones without a mark. You're one of them.",
      cruel: "I mend what you leave alive, you know. I see your work.",
      hungry: { say: "Get out of my house. I know what you are.", shun: true },
      ruthless: "How many did you leave for me to mend? None, I'd guess.",
      kind: "You've a gentle way about you. I could use hands like yours.",
    },
    "keeper-hall": {
      shaken: "You're unwell. The Hall still has a bench, at least.",
      hollow: "You have the look of the last seal. Pressed, and the date left blank.",
      cruel: "The Hall used to hang men for what's in your eyes. It no longer has the means.",
      hungry: "The vaults are sealed. To you especially.",
      kind: "A good face. The Court would have taken you into service, once.",
    },
    folk: {
      shaken: "You alright? You look like you've seen a ghost.",
      hollow: "Don't stare at me like that. Like I'm not here.",
      cruel: { say: "Nothing. I've nothing to say to you.", shun: true },
      hungry: { say: "Stay away from me.", shun: true },
      ruthless: "Busy night, by the look of you.",
      kind: "Bless you, stranger.",
    },
  };
  // the remark speaker `key` makes of `bearing`, as { say, shun }, or null
  function remarkOf(key, bearing) {
    if (!bearing) return null;
    const r = key.startsWith("keeper-") ? REMARKS[key] && REMARKS[key][bearing] : REMARKS.folk[bearing]; // (a keeper only in its own words)
    return !r ? null : typeof r === "string" ? { say: r, shun: false } : r;
  }

  function scriptFor(f) {
    if (!f) return null;
    if (f.kind === "keeper" || (f.kind === "inn" && f.name)) return S[f.name] ? f.name : WALK[0];
    if (f.kind === "street") return window.StreetTalk.scriptFor(f);
    if (f.role === "guard") return "guard";
    const list = f.kind === "browse" ? BROWSE : WALK;
    return list[(f.seed >>> 0) % list.length];
  }
  const holds = (cond, flags) => !cond || (Array.isArray(cond) ? cond.every((c) => holds(c, flags)) : cond[0] === "!" ? !(flags && flags[cond.slice(1)]) : !!(flags && flags[cond]));
  const hidden = (c, flags) => !!c.unless && [].concat(c.unless).some((k) => flags && flags[k]);
  function mark(n, flags) {
    if (!flags) return;
    for (const f of [].concat(n.set || [])) flags[f] = true;
    for (const f of [].concat(n.drop || [])) flags[f] = false;
  }
  // (nerve) `bearing`: the player's (Nerve.bearing), remarked on at the first node
  function start(key, bearing = null, flags = null) {
    const s = S[key];
    if (s) mark(s.nodes[s.start], flags);
    return s ? { key, node: s.start, sends: [], remark: remarkOf(key, bearing), calm: 0 } : null;
  }
  function choicesOf(talk, flags) {
    if (talk.remark && talk.remark.shun) return [BYE];
    const n = S[talk.key].nodes[talk.node];
    return n.choices.filter((c) => holds(c.if, flags) && !hidden(c, flags));
  }
  function view(talk, flags) {
    const s = S[talk.key], n = s.nodes[talk.node], r = talk.remark;
    const now = (n.when || []).find(([cond]) => holds(cond, flags)), said = now ? now[1] : n.say;
    const text = r && talk.node === s.start ? (r.shun ? r.say : `${r.say} ${said}`) : said;
    const known = (s.names || []).find(([cond]) => holds(cond, flags));
    return { name: known ? known[1] : s.name, text, choices: choicesOf(talk, flags).map((c) => c.say) };
  }
  function choose(talk, k, flags) {
    const c = choicesOf(talk, flags)[k];
    if (!c) return true;
    mark(c, flags);
    // (the carried slots: a line for the server, a sale or a handing over;
    // the page sends what collects here)
    if (c.send) (talk.sends || (talk.sends = [])).push(c.send);
    if (c.give) talk.give = c.give; // (the inn: a dish put in your hand, board.js)
    // (nerve) a kind word that steadies: the page eases the player's nerve by it
    if (c.calm) talk.calm = Math.max(talk.calm || 0, c.calm);
    if (talk.remark && talk.remark.shun) return false;
    if (c.go) { talk.go = c.go; return false; }
    if (c.end || !c.to || !S[talk.key].nodes[c.to]) return false;
    talk.node = c.to;
    mark(S[talk.key].nodes[c.to], flags); // (a line heard sets its flags too)
    return true;
  }
  // (the errand) the outfitter's parcel, left by the healer's door across
  // the canal (game metres: its middle on the floor), and its model: a
  // bundle of sackcloth tied with red twine, cells of `voxelMm` ({ part,
  // x, y, z, rgb }, standing on y 0, centred on x and z)
  const PARCEL = { at: [11.2, 0.15, 160.8], reach: 1.5 }; // (gear::PARCEL_AT; 45 m further north since the Tower was widened)
  function parcelCells(voxelMm) {
    const n = (m) => Math.max(2, Math.round(m / (voxelMm / 1000)));
    const W = n(0.46), H = n(0.3), D = n(0.34), tw = Math.max(1, n(0.02) - 1), out = [];
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) {
      if (x > 0 && x < W - 1 && y > 0 && y < H - 1 && z > 0 && z < D - 1) continue;
      const twine = Math.abs(x - (W >> 1)) < tw || Math.abs(z - (D >> 1)) < tw;
      const k = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 15;
      const mark = !twine && z === 0 && Math.abs(x - (W >> 2)) < n(0.05) && Math.abs(y - (H >> 1)) < n(0.05);
      const rgb = twine ? [150, 38, 30] : mark ? [70, 40, 90] : [150 + k * 2, 128 + k * 2, 92 + k];
      out.push({ part: 0, x: x - (W >> 1), y, z: z - (D >> 1), rgb });
    }
    return out;
  }
  // (the shops, each in its own file) scripts and remarks by speaker, new or in place of the ones here
  function add(scripts, remarks = {}) { Object.assign(S, scripts); Object.assign(REMARKS, remarks); }
  return { add, BYE, scriptFor, start, holds, view, choose, remarkOf, PARCEL, parcelCells, SCRIPTS: S, REMARKS };
})();

// The box a talk is shown in, along the bottom of the view: the speaker's
// name, what they say typed out a few letters a frame, and the choices,
// numbered. The page's own part of talk; built on first use.
//   TalkBox.show(view, now) shows (or updates to) a view; TalkBox.hide()
//   TalkBox.frame(now) types on; TalkBox.typed() → whether all is shown
//   TalkBox.finish() shows the rest at once
//   TalkBox.heard(name, text | null) a line overheard
window.TalkBox = (() => {
  // (Ed, 2026-12-18: the look of the HUD's bar, bar.js, and the match-over
  // card: no panel, its 11 px type with the dark shadow, 22 px rows with a
  // faint rule under each, keys small, upper case and dim; set above the
  // bar's rows so it covers none of them)
  const CPS = 55; // letters a second
  const FONT = "ui-monospace,Menlo,Consolas,monospace", TEXT = "#ece9e1", DIM = "rgba(236,233,225,0.55)", GOLD = "#e8c46a";
  const RULE = "rgba(255,255,255,0.28)", SHADOW = "0 1px 2px rgba(0,0,0,0.85),0 0 6px rgba(0,0,0,0.45)";
  const ROW = 22, BOTTOM = 22 + 5 * ROW; // (px) the bar's edge and its rows, and a row's gap
  const KEY = `font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:${DIM};`;
  let el = null, nameEl = null, textEl = null, listEl = null, shown = null, at = 0, done = true;
  function build() {
    if (el || typeof document === "undefined") return;
    el = document.createElement("div");
    el.style.cssText = `position:fixed;left:50%;bottom:${BOTTOM}px;transform:translateX(-50%);width:min(520px,70vw);z-index:15;pointer-events:none;display:none;font:11px/16px ${FONT};color:${TEXT};text-shadow:${SHADOW}`;
    nameEl = document.createElement("div");
    nameEl.style.cssText = `height:${ROW}px;display:flex;align-items:center;border-bottom:1px solid ${RULE};${KEY}color:${GOLD};`;
    textEl = document.createElement("div");
    textEl.style.cssText = `padding:3px 0 5px;min-height:32px;white-space:pre-wrap;border-bottom:1px solid ${RULE};`;
    listEl = document.createElement("div");
    el.append(nameEl, textEl, listEl);
    document.body.appendChild(el);
  }
  function show(view, now) {
    build();
    if (!el) return;
    if (!shown || shown.text !== view.text || shown.name !== view.name) { at = now; done = false; }
    shown = view;
    nameEl.textContent = view.name;
    listEl.replaceChildren(...view.choices.map((c, i) => {
      const d = document.createElement("div"), k = document.createElement("span"), t = document.createElement("span");
      d.style.cssText = `height:${ROW}px;display:flex;align-items:center;border-bottom:1px solid ${RULE};white-space:nowrap;overflow:hidden;`;
      k.style.cssText = `${KEY}width:22px;flex:none;`;
      k.textContent = String(i + 1);
      t.textContent = c;
      d.append(k, t);
      return d;
    }));
    el.style.display = "block";
    frame(now);
  }
  function frame(now) {
    if (!el || !shown) return;
    const n = done ? shown.text.length : Math.floor(((now - at) / 1000) * CPS);
    if (n >= shown.text.length) done = true;
    textEl.textContent = shown.text.slice(0, Math.min(n, shown.text.length));
    listEl.style.visibility = done ? "visible" : "hidden";
  }
  const finish = () => { done = true; };
  const typed = () => done;
  function hide() { if (el) el.style.display = "none"; shown = null; }
  // (the errands) a line in the top right corner while one is under way, or none
  let noteEl = null;
  function note(text) {
    if (typeof document === "undefined") return;
    if (!noteEl && text) {
      noteEl = document.createElement("div");
      noteEl.style.cssText = `position:fixed;right:22px;top:66px;width:260px;z-index:15;pointer-events:none;font:11px/16px ${FONT};color:${TEXT};text-shadow:${SHADOW}`;
      const k = document.createElement("div"), t = document.createElement("div");
      k.style.cssText = `height:${ROW}px;display:flex;align-items:center;border-bottom:1px solid ${RULE};${KEY}`;
      k.textContent = "errand";
      t.style.cssText = `padding:3px 0 5px;border-bottom:1px solid ${RULE};`;
      noteEl.append(k, t);
      document.body.appendChild(noteEl);
    }
    if (!noteEl) return;
    noteEl.style.display = text ? "block" : "none";
    const t = noteEl.lastChild;
    if (text && t.textContent !== text) t.textContent = text;
  }
  // (the inn: what two others say to each other, near by) one line, low in
  // the view and dimmer than a talk's; null: none
  let heardEl = null;
  function heard(name, text) {
    if (typeof document === "undefined" || (!heardEl && !text)) return;
    if (!heardEl) {
      heardEl = document.createElement("div");
      heardEl.style.cssText = `position:fixed;left:50%;bottom:${BOTTOM + ROW}px;transform:translateX(-50%);width:min(520px,70vw);z-index:14;pointer-events:none;text-align:center;font:italic 11px/16px ${FONT};color:rgba(236,233,225,0.8);text-shadow:${SHADOW}`;
      const k = document.createElement("span"), t = document.createElement("span");
      k.style.cssText = `font-style:normal;${KEY}margin-right:8px;`;
      heardEl.append(k, t);
      document.body.appendChild(heardEl);
    }
    heardEl.style.display = text ? "block" : "none";
    if (text && heardEl.lastChild.textContent !== text) { heardEl.firstChild.textContent = name; heardEl.lastChild.textContent = text; }
  }
  return { show, frame, hide, finish, typed, note, heard };
})();
