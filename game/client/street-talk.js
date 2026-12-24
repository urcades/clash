// What the street's people (street.js) say: to you when spoken to (scripts
// as talk.js's, added to its own), to each other (WORDS) and over their
// wares (CRIES).
//
// The city's story is only ever let slip. They say "gone up", never "dead";
// they do not say a person's age near the stair; they leave a place laid.
// Nobody explains, because nobody finds it odd.
window.StreetTalk = (() => {
  const BYE = { say: "Farewell.", end: true };
  const S = window.Talk ? window.Talk.SCRIPTS : {};
  // a speaker who says `a`, and may be asked on: [[your question, their answer], ...] one after another
  const say = (key, name, a, ...more) => {
    const nodes = {}, id = (k) => (k ? `m${k}` : "a");
    [[null, a], ...more].forEach(([, text], k, all) => { nodes[id(k)] = { say: text, choices: all[k + 1] ? [{ say: all[k + 1][0], to: id(k + 1) }, BYE] : [BYE] }; });
    S[key] = { name, start: "a", nodes };
  };

  // ---- those who pass
  say("st-pilgrim-0", "A pilgrim", "Eleven days on the road. You can see it from the fourth. After that you don't look at your feet much.", ["What do you do when you get there?", "Set down what I've carried. Say the name. Go home lighter. That's all anyone does."], ["Whose name?", "My mother's aunt. She'll know me. She waved, the last time, and I was only so high."]);
  say("st-pilgrim-1", "A pilgrim", "Please, not so loud. We're keeping quiet till the stair.", ["Why quiet?", "So we'll hear if we're called. You never think it'll be you. You keep quiet all the same."]);
  say("st-pilgrim-2", "A pilgrim", "I've brought shoes. My sister went up barefoot, it was that quick. I leave a pair every year.", ["Does she get them?", "They're gone by morning. I go a size up each time. Then I think, no. She'll be the same size."]);
  say("st-pilgrim-3", "A pilgrim", "Don't tell them your age at the stair, if they ask. Nobody will ask. But don't.");
  say("st-porter-0", "A porter", "Can't stop, it's all weight. Down from the stair foot, up to the Hall road, and back for the next.", ["What's in it?", "Linen. Plates. A child's chair, once. All as good as new. You'd think they'd wear something out up there."]);
  say("st-porter-1", "A porter", "Mind yourself. We carry down what's left on the ninth step, and carry up what's asked for. Mostly it's bread that's asked for.", ["Who asks?", "There's a list. Same hand as when my grandfather had the round. Lovely hand."]);
  say("st-water-0", "A water carrier", "Four more doors on this side. The old houses drink like anything, for all you never see a face at them.", ["Nobody's home?", "Somebody is. The jar's empty in the morning, isn't it?"]);
  say("st-water-1", "A water carrier", "That well's older than the wall. There's steps down inside it, a long way down, going the wrong way for a well.");
  say("st-neighbour-0", "A neighbour", "Just going across to my cousin's. We lay a place for her boy, since he went up. You can't leave a plate cold on the first night. Or, well. Any night.");
  say("st-neighbour-1", "A neighbour", "You walk down the middle, like a visitor. Go by the walls. The middle's for when it's a procession.", ["What sort of procession?", "The going-up sort. There used to be one a month. My street's good paving, you can still see where it's worn."]);
  say("st-neighbour-2", "A neighbour", "That door's walled up, yes. They all went, that house, one after another. Good people. We brick it so nobody lights the stove by mistake.");
  say("st-neighbour-3", "A neighbour", "I've lived on this street all my life and there's still windows I've never seen anybody at. You nod to them. It's only manners.");
  say("st-neighbour-4", "A neighbour", "My floor's older than my walls, and my walls are older than the street. Dig for a drainpipe here and you find somebody's ceiling.", ["Whose ceiling?", "Painted. Faces, great square ones, with their mouths open. We put the drain in the other side."]);
  say("st-shopper-0", "A shopper", "Good cloth on the stalls today. Something must have come down.");
  say("st-shopper-1", "A shopper", "I wanted a plain cup and he'd only cups with crowns on. Who'd drink soup out of that? Well. I bought two.");
  say("st-hawker", "A hawker", "Candles. One for the stair, one for your own window. You don't want to be the dark window on the street.", ["Why not?", "Because they can see us, can't they? Same as we see them. It's a comfort. I'd think it was a comfort."]);
  say("st-lamps", "A lamplighter", "Ours, I light. Those up there, I don't, and I've never met the one who does. Punctual, though. I set my evening by it.", ["You've never asked?", "I waved my pole once, off the North Gate. Whoever it was waved back. Same hour next night, and the next. I stopped, after a bit."]);
  say("st-night-0", "Someone in a hood", "It's late to be out. So, you couldn't sleep either.", ["What keeps you up?", "It's quiet enough now to hear them moving about up there. Chairs, mostly. I find it settles me."]);
  say("st-night-1", "Someone in a hood", "I walk past the house at this hour. She used to come to the window at this hour. That's all it is. Good night.");

  // ---- those of a place
  say("st-kneel-a", "A pilgrim, kneeling", "... and keep her, and keep her as she is. Sorry. Did you want the stair? Go round me, love.");
  say("st-kneel-b", "A pilgrim, kneeling", "I'm not praying to anybody. I'm just keeping my head down while I'm near it. My gran taught me that.", ["Near what?", "Go on up, if you're going. Take it slowly. It's a long way for a person to look at your face."]);
  say("st-kneel-c", "A pilgrim", "They took the name off this one. See, the chisel marks. Somebody was sorry about something.");
  say("st-stone", "A pilgrim", "This was here before the Tower. People will tell you nothing was. Put your hand on it. It's warm on the side that faces in.");
  say("st-head", "A pilgrim, resting", "I was telling him about my journey. He's a good listener, for a face up to the ears in the road.", ["Who was he?", "Somebody whose city this was. Not this city. The one it's standing on."]);
  say("st-well", "A pilgrim, kneeling", "You drop a crumb in, and you don't wait for the splash. If you wait you'll only worry.");
  say("st-sweeper", "The stair's sweeper", "Every morning, first step to ninth. Not the tenth. The tenth's always clean when I get there.");
  say("st-waits", "A woman with a lantern", "Third row, left of the crack. That one's my husband's. He puts it out when he's seen mine.", ["How long has he been up there?", "He was twenty-six. It was the spring we were married."], ["And now?", "Now I've a grandson older than that. ... There. Did you see it go? He's seen me."]);
  say("st-watcher", "Someone at the water", "I'm counting. There were four hundred and eleven when my father counted them, and there are four hundred and eleven. One goes dark, one's lit by the end of the week.");
  say("st-gossip-a", "A neighbour", "We were only talking. It's a long street and a short day.");
  say("st-gossip-b", "A neighbour", "Have you got a place to sleep? Try the inn on the square. Say you're not going up, or she'll fuss.");
  say("st-gossip-c", "A neighbour", "Don't mind us. We've had this same argument since we were nine.");
  say("st-letter", "A woman with a loaf", "I've had a letter from my great-grandmother. She's well. She asks if I've started walking yet.");
  say("st-window", "A man in the street", "See the third floor, the shutter that doesn't match? I've mended that house for thirty years and never been let past the second.");
  say("st-porter2", "A porter, resting", "All this is going up. Forty loaves and a fiddle string.", ["A fiddle string?", "One, every month. Somebody up there plays a lot and hasn't bought a new fiddle."]);
  say("st-mason", "A mason", "Everything here's built of something else. That lintel was a step, that step was a king's knee. I've stopped looking on the back of things.");
  say("st-better", "A man counting coins", "The Pit? Straight on, follow the noise. Ask who's fighting. Don't ask who fought yesterday.");
  say("st-warren", "A woman of the Rag Warren", "We're the ones who said no, way back. When it was our turn. So we get the bad end of the canal and we get old in it. Suits me.", ["Said no to what?", "Ask in a nice street. See how quick the door shuts."]);
  say("st-lampcount", "A neighbour", "Ours is lit before theirs, tonight. That's lucky. It's the other way about you want to stay in for.");

  // ---- the sellers
  say("st-sell-candles", "A candle seller", "Short ones for the step, long ones for the window. Black wicks if it's a name you've lost.", ["What are the black wicks for?", "They smoke. So you've an excuse."]);
  say("st-sell-bread", "A baker's boy", "Round loaves are for eating. The long ones are for the stair. Don't mix them up, people get upset.", ["Which people?", "My mum. Everyone's mum. There was a year nobody took any up, in the old days, and nobody talks about that year, and that's how I know."]);
  say("st-sell-relics", "A seller of old things", "All of it came down the stair, all of it honest. That mirror's three hundred years old. Look how clear it is.", ["It looks new.", "It does, doesn't it? Everybody says so, and then they put it back. I'd sell more if somebody'd scratch it."]);
  say("st-sell-names", "A writer of names", "I write the name, you leave it on the step. Two coppers. Three if you want it spelled as they'd have spelled it.", ["Who'd know the old spelling?", "They write back sometimes to correct me."]);
  say("st-sell-cloth", "A cloth seller", "Black for the household, white for the one that's going. White's cheap. It's hardly been worn.");
  say("st-sell-herbs", "A herb woman", "Feverfew, rue, sleepwort. That one's for not dreaming. I sell more of that than of all the rest together.", ["What do they dream?", "Stairs, love. The whole street dreams stairs. You will too, you've slept here, haven't you?"]);
  say("st-sell-fish", "A fishwife", "Fresh from the canal. They come up blind from under the Tower wall, but they eat just the same.");
  say("st-sell-shoes", "A cobbler", "I do a brisk trade in the one direction. Good strong pair for the climb? I've never had a pair back for mending, so I can't tell you how they wear.");
  say("st-sell-pots", "A potter", "I dig my own clay, behind the Pit. You wouldn't credit what's in it. Teeth, beads, bits of green stone with somebody's face on. I sieve it out. It makes them crack.");
  say("st-sell-hair", "A barber", "Trim? I keep the clippings separate, for the families. You'd want something, wouldn't you, after?", ["After what?", "After they're gone up. You're not from here. Sit down, I'll do your neck."]);
  say("st-sell-lamps", "A lamp seller", "Everyone wants the kind they've got up there, that burn all night and never want oil. So do I. I took one apart. There was nothing in it.");
  say("st-sell-toys", "A toymaker", "Little towers. Take off the lid and there's little people. The children always want to know how you get them out. You don't, it's one piece.");

  // ---- the Wardens on the longer rounds
  say("st-guard-north", "A Warden on the avenue", "Nothing to see but pilgrims, and they're no trouble. It's a man coming the other way I'd stop.", ["Coming from the Tower?", "I've done this round nineteen years. I'll let you know."]);
  say("st-guard-gate", "A Warden of the North Gate", "In is free. Out, we write you down, so somebody can say you went out. It matters to the families.");
  say("st-guard-floor", "A Warden of the first deck", "This is as far as I go. Above here they've their own guard. Very smart, very polite. My sergeant's sergeant said the same about the same man.");
  say("st-guard-bridge", "A Warden on the bridge", "The fights are down there, and what happens in the Pit is the Pit's. What happens on my bridge is mine.");
  say("st-guard-warren", "A Warden at the Warren's edge", "I go to the end of the paving and I turn round. They don't call us, and we don't come. It's worked for a very long time.");
  say("st-guard-east", "A Warden on his round", "Try your doors at night, that's all I tell people. Not to keep anyone out. You'd be surprised who gets up and walks to the stair in their sleep.");

  // ---- said to each other: [which, words]
  const WORDS = {
    stone: [[0, "They've had the paving up again by the arch."], [1, "Find anything?"], [0, "More paving."]],
    soup: [[0, "I still lay for five."], [1, "There's two of you."], [0, "I know how many there are."]],
    letter: [[0, "She wants to know what I'm growing."], [1, "What did you say?"], [0, "I said beans. I said Mother's dead. I said beans first."], [1, "She won't know what you mean by it."]],
    teeth: [[1, "How old would she be, then?"], [0, "Shh. Not out here."]],
    window: [[0, "There was someone at that window."], [1, "There's been nobody in there since my father's time."], [0, "She had her hair up like in the paintings."], [1, "Well, wave, then."]],
    roll: [[1, "They read the roll again at the Hall. Took till dark."], [0, "All the gone-up?"], [1, "Every one. 'Present,' he says, after each. Somebody has to."]],
    crate: [[0, "Forty loaves, and yesterday was forty."], [1, "And in my dad's day?"], [0, "Forty."]],
    warm: [[1, "Put your hand on the floor here."], [0, "It's warm."], [1, "There's no fires below us. I've been below us."]],
    dig: [[0, "We went down three man-heights for the new footing."], [1, "To rock?"], [0, "To a street."]],
    wall: [[1, "You're not going to brick that one up as well?"], [0, "The last of them went on Tuesday."], [1, "I'd have liked their stove."]],
    bet: [[0, "I'll take the tall one."], [1, "You took the tall one yesterday."], [0, "It was a different tall one yesterday."]],
    climber: [[1, "Did he come back, that lad with the green shield?"], [0, "The shield did."]],
    warren: [[0, "My gran got to eighty-one."], [1, "Eighty-one! Did she say it out loud?"], [0, "On her doorstep. Every morning. Facing the Tower."]],
    lamps: [[0, "Fourth row's late."], [1, "It's never late."], [0, "... No, there it goes."], [1, "Don't do that to me."]],
  };
  // ---- of you, once the street has heard ([the talk's flag, regard.js; lines], the first that holds)
  const WORD_OF = [
    ["knows-street-killedwarden", [[0, "Don't look round."], [1, "Is it them?"], [0, "I said don't look round."]]],
    ["knows-street-killed", [[1, "They'd laid the table at {who}'s. Four places."], [0, "For after?"], [1, "No. For supper."]]],
    ["knows-street-rolltold", [[0, "Mine's eleven."], [1, "The roll says fourteen."], [0, "I know what the roll says. The whole street knows what the roll says, now."]]],
    ["knows-street-fetched", [[0, "In a chair. With a cloth over."], [1, "Who told them which floor?"], [0, "Keep your voice down."]]],
    ["knows-street-sold", [[1, "Thirty-one years, and it was a stranger said it."], [0, "It would be. Nobody from here would've had to be asked twice not to."]]],
    ["knows-street-hurt", [[0, "Right in the road. {who}, of all people."], [1, "What for?"], [0, "I didn't stop to ask what for."]]],
    ["knows-street-strip", [[1, "Thirty-eight across the shoulder!"], [0, "And married."], [1, "It's the shoulder she keeps saying."]]],
    ["knows-street-named", [[0, "I saw her. By the window. She'd soup on her chin."], [1, "A Vessaly?"], [0, "It suited her."]]],
    ["knows-street-ring", [[0, "Went through a crew's boxes for it, is what I heard."], [1, "For a stranger's ring?"], [0, "For a stranger's ring."]]],
    ["knows-street-coat", [[1, "Green, wasn't it? His coat."], [0, "She's let it be hung in the shop. Where anyone can see it."]]],
    ["knows-street-spared", [[0, "Had them flat on the sand. And stepped back."], [1, "Why?"], [0, "That's what everyone asked. Then nobody asked."]]],
  ];
  // ---- cried over the wares
  const CRIES = {
    hawker: ["Candles! One for the stair, one for the sill!", "Don't be the dark window, now! Candles!", "Lights, lights, a copper a light!"],
    "st-sell-candles": ["Short for the step, long for the window!", "Black wicks, white wicks!"], "st-sell-bread": ["Round for you, long for the stair! Still hot!", "Last of the long loaves!"],
    "st-sell-relics": ["Came down this morning! Not a mark on it!", "Old as the wall, good as new!"], "st-sell-names": ["Names! Names written while you wait!", "Have you said their name this year?"],
    "st-sell-cloth": ["White cloth, black cloth! White's going cheap!"], "st-sell-herbs": ["Sleepwort! Sleep like nobody's calling you!"], "st-sell-fish": ["Canal fish! Never seen daylight, never been sorry!"],
    "st-sell-shoes": ["Boots for the climb! No returns!"], "st-sell-pots": ["Pots, jars, bowls! Good deep clay!"], "st-sell-hair": ["Hair cut, hair kept!"], "st-sell-lamps": ["Lamps! Burns till morning, near enough!"], "st-sell-toys": ["Little towers! Little people in them!"],
  };
  // the script one of the street's people speaks from
  function scriptFor(f) {
    if (f.says) return S[f.says] ? f.says : "st-gossip-a";
    const mine = Object.keys(S).filter((k) => k.startsWith(`st-${f.role}`) && /^st-[a-z]+(-\d+)?$/.test(k));
    return mine.length ? mine[(f.talkSeed >>> 0) % mine.length] : "st-neighbour-0";
  }
  return { WORDS, WORD_OF, CRIES, scriptFor };
})();
