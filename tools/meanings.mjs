// What every word of the wider vocabulary means to the magic, read from its English senses.
//
// verbs:      act    – what it does in the world (one of the magic's acts), or
//             realm  – why the magic cannot do it (mind, speech, dealings, sense, body, shape, relation)
// nouns:      ref    – what in the world it names (as the hand-made lexicon does), or
//             absent – 'thing' (a body that is not in this world) or 'abstract' (not a body at all)
// adjectives: state  – a state the world can show (dead, burning, open ...), or
//             desc   – something the magic can check (mat:saxum, color:red, size+, size-, far, near), or
//             quality – a quality the magic cannot see (good, wise, Greek ...)
//
// The senses are tried in order: the first one that says something plain decides.

const senses = (g) => String(g || '').toLowerCase().replace(/\[.*?\]/g, '').replace(/\(.*?\)/g, ' ').split(/[;,]/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
const W = (list) => new RegExp(`^(?:${list})(?![\\w-])`);
const ANY = (list) => new RegExp(`(?<![\\w-])(?:${list})(?![\\w-])`);

// ------------------------------------------------------------------ verbs
// what the sense does, first word(s) of it; physical acts first, then the realms the magic does not reach
const VERB = [
  // acts
  ['kill', W('kill|slay|murder|put to death|slaughter|butcher|strangle|throttle|choke|drown|poison|die|perish|expire|be killed|destroy (?:life|living)')],
  ['heal', W('heal|cure|revive|restore|recover|restore to health|nurse|refresh|reanimate|bring back to life|come to life|live again')],
  ['burn', W('burn|set (?:on )?fire|set alight|kindle|ignite|inflame|scorch|singe|char|blaze|catch fire|be on fire|consume by fire')],
  ['heat', W('heat|warm|cook|boil|bake|roast|toast|seethe|melt|thaw|parch|grow warm|be hot|be warm|steam|smelt')],
  ['cool', W('cool|chill|grow cold|be cold|refrigerate')],
  ['freeze', W('freeze|congeal|curdle|harden with cold|be frozen')],
  ['extinguish', W('extinguish|quench|put out|smother|snuff')],
  ['light', W('shine|glow|gleam|glitter|glisten|sparkle|flash|illuminate|light up|lighten|brighten|be bright|radiate|beam|twinkle')],
  ['darken', W('darken|obscure|dim|shade|overshadow|cloud|blacken|eclipse|grow dark|be dark')],
  ['open', W('open|uncover|unlock|unbar|unfasten|unfold|unseal|unwrap|lay open|throw open')],
  ['close', W('close|shut|lock|bar|bolt|seal|enclose|shut in|block|stop up|plug|obstruct|cover|conceal|hide|bury|veil|wrap|envelop|overlay|roof')],
  ['join', W('join|unite|attach|fasten|bind|tie|connect|link|fix|nail|glue|cement|stick|weld|couple|knot|fetter|chain|tether|yoke|sew|stitch|mix|mingle|blend|combine|compound|add|bring together|put together|weave')],
  ['detach', W('tear|rip|pluck|uproot|snatch|wrench|remove|strip|peel|skin|flay|shear|shave|separate|sever|detach|cut off|cut away|pull out|root out|extract|take away|take off|unyoke|unharness')],
  ['break', W('break|shatter|smash|crush|split|cleave|crack|cut|chop|hew|saw|slice|divide into pieces|cut in two|pierce|stab|bore|perforate|puncture|wound|injure|hurt|bruise|maim|mutilate|destroy|ruin|demolish|raze|burst|rend|tear apart|grind|pound|pulverize|bruise|mangle|lacerate|gash|lance|prick|sting|bite|gnaw|chew|crumble|shiver')],
  ['dig', W('dig|excavate|hollow|hollow out|quarry|mine|furrow|plough|plow|till|trench|burrow|delve|scoop')],
  ['throw', W('throw|hurl|cast|fling|toss|shoot|launch|pelt|strike|hit|beat|smite|knock|batter|lash|whip|flog|scourge|cudgel|club|pommel|thump|slap|punch|kick|butt|ram|stone')],
  ['flow', W('flow|pour|stream|drip|trickle|gush|leak|overflow|flood|spill|ooze|run out(?! ahead)|run down|well up|spout|spurt|sprinkle|irrigate|water|bleed|sweat|seep|drain|empty|rain|shower|wash|rinse|bathe|wet|moisten|soak|drench|steep|dip|immerse|plunge|souse')],
  ['raise', W('raise|lift|elevate|hoist|heave|rise|arise|ascend|climb|mount|scale|soar|fly|float|hover|jump|leap|spring|bound|hop|vault|stand up|get up|erect|set up|stand upright|stand|hang|suspend|heap|pile|stack|pile up|heap up|tower|swell|grow up')],
  ['fall', W('bring down|fall|drop|sink|descend|go down|come down|tumble|topple|collapse|subside|settle|lie down|lie|recline|sit|sit down|kneel|crouch|stoop|bow|bend down|prostrate|throw down|cast down|lay low|overthrow|overturn|upset|fell|knock down|let fall|let go|lower|let down|lay down|put down|deposit')],
  ['stop', W('stop|halt|check|restrain|hold back|hinder|impede|detain|arrest|stay|keep back|curb|bridle|tie up|hold fast|stand still|be still|rest|cease moving|delay|stem')],
  ['pull', W('pull|drag|draw|haul|tow|tug|take|seize|grasp|grip|catch|capture|clutch|grab|gather|collect|pick up|pick|harvest|reap|glean|fetch|get|obtain|receive|accept|attract|draw in|bring down(?= to)|draw out|draw back|take up|lay hold|embrace|hug|hold|carry off|lead away|bring|bring back|recover|retrieve')],
  ['push', W('push|thrust|shove|press|squeeze|compress|drive|repel|drive away|drive back|drive out|force|impel|propel|expel|eject|exclude|banish|thrust out|put out|send away|depart|go away|withdraw|retreat|recede|flee|run away|escape|retire|leave|quit|abandon|desert|avoid|shun|keep off|ward off|fend off|scare away|frighten away')],
  ['move', W('move|stir|shake|agitate|toss|swing|wave|brandish|wag|rock|sway|roll|spin|whirl|turn|revolve|rotate|twist|wind|bend|curve|stretch|extend|spread|scatter|disperse|sprinkle|strew|carry|convey|transport|bear|bring|lead|conduct|guide|send|dispatch|put|set|place|lay|position|go|come|walk|run|hasten|hurry|rush|march|advance|proceed|travel|journey|wander|roam|stray|sail|row|navigate|ride|drive|swim|creep|crawl|slither|glide|slide|slip|follow|pursue|chase|accompany|approach|draw near|enter|go in|come in|penetrate|pass by|pass through|pass over|cross|traverse|return|go back|come back|arrive|reach|surround|encircle|encompass|circle|go around|tread|step|trample|stamp|tread on|transfer|shift|remove to|migrate|emigrate|invade|attack|assail|assault|charge|storm|rush at|fall upon|come upon|touch|stroke|rub|scratch|scrape|smear|anoint|plaster|daub|paint|spread on|brush|sweep|wipe|polish|smooth|file|comb|knead')],
  ['create', W('create|produce|generate|beget|give birth|bear young|bring forth|bring to birth|engender|build|construct|erect|fashion|form|shape|mould|mold|model|forge|cast|weave|plait|braid|knit|spin|sculpt|carve|engrave|found|establish|plant|sow|cultivate|breed|rear|fatten|feed|nourish')],
  // realms the magic does not reach
  ['mind', W('think|consider|reflect|ponder|deliberate|meditate|know|learn|study|understand|comprehend|realize|believe|suppose|suspect|imagine|guess|conjecture|infer|conclude|judge|decide|determine|resolve|intend|plan|devise|contrive|invent|discover|find out|remember|recall|recollect|forget|recognize|wonder|marvel|admire|despise|scorn|disdain|love|like|be fond|hate|loathe|detest|fear|dread|be afraid|hope|expect|wish|want|desire|long|yearn|crave|covet|prefer|choose|select|elect|care|worry|be anxious|grieve|mourn|lament|regret|repent|rejoice|delight|enjoy|be glad|be pleased|be sad|be angry|rage|envy|pity|trust|distrust|doubt|hesitate|dare|venture|err|be mistaken|be wrong|mistake|deem|regard|esteem|value|prize|reckon|count on|estimate|assess|calculate|reason|dream|feel|perceive|be aware|be ignorant|know not|be wise|be foolish|be mad|rave|agree|disagree|consent|approve|disapprove|permit|allow|let|forbid|refuse|be willing|be unwilling|seek|search|look for|try|attempt|endeavour|endeavor|strive|aim|aspire|labor|labour|toil|work|practise|practice|exercise|train|accustom|habituate|be accustomed|get used')],
  ['speech', W('say|speak|talk|tell|utter|declare|state|assert|affirm|aver|maintain|claim|allege|deny|confess|admit|acknowledge|call|name|term|dub|entitle|address|greet|salute|hail|ask|inquire|question|interrogate|answer|reply|respond|announce|proclaim|report|relate|narrate|recount|describe|explain|expound|set forth|mention|cite|quote|recite|read|write|inscribe|record|note|register|sign|mark|indicate|signify|mean|show|point out|demonstrate|prove|teach|instruct|inform|advise|counsel|warn|admonish|remind|urge|exhort|encourage|persuade|convince|dissuade|order|command|bid|enjoin|demand|request|beg|beseech|implore|entreat|pray|supplicate|invoke|vow|swear|promise|pledge|threaten|curse|swear at|abuse|revile|insult|mock|deride|ridicule|jeer|laugh at|praise|extol|laud|celebrate|glorify|flatter|blame|reproach|rebuke|reprove|scold|censure|criticize|condemn|accuse|charge|indict|impeach|prosecute|sue|plead|defend in court|argue|dispute|debate|discuss|converse|chat|whisper|murmur|mutter|shout|cry|exclaim|call out|scream|shriek|yell|roar|howl|bark|bellow|bray|neigh|bleat|low|moo|grunt|hiss|chirp|twitter|sing|chant|croak|crow|coo|buzz|hum|lament aloud|wail|weep|sob|groan|moan|sigh|laugh|smile|whistle|sound|resound|ring|echo|rattle|creak|crash|thunder|clatter|clash|jingle|play|perform|act|dance|recite|summon|invite|send for|convoke')],
  ['dealings', W('give|grant|bestow|confer|present|award|donate|offer|provide|supply|furnish|equip|pay|repay|reward|compensate|fine|buy|purchase|sell|trade|exchange|barter|lend|borrow|owe|hire|rent|lease|spend|squander|waste|save|hoard|enrich|impoverish|rob|steal|plunder|pillage|loot|despoil|ravage|lay waste|devastate|cheat|deceive|defraud|trick|beguile|betray|desert|rule|govern|reign|command|control|manage|administer|direct|preside|lead an army|conquer|defeat|overcome|vanquish|subdue|subjugate|tame|master|win|prevail|triumph|surrender|yield|submit|obey|serve|wait on|attend|minister|help|aid|assist|support|succour|succor|relieve|protect|defend|guard|watch over|keep safe|save|rescue|deliver|free|liberate|release|set free|enslave|oppress|harass|vex|annoy|trouble|disturb|bother|afflict|torment|torture|punish|chastise|avenge|revenge|pardon|forgive|spare|honor|honour|worship|revere|venerate|adore|sacrifice|offer sacrifice|consecrate|dedicate|devote|sanctify|purify|expiate|atone|celebrate|feast|banquet|dine|sup|entertain|host|marry|wed|betroth|divorce|adopt|appoint|assign|allot|distribute|share|apportion|entrust|commit|hand over|deliver up|bequeath|inherit|bury the dead|mourn for|fight|battle|war|wage war|make war|contend|compete|struggle|vie|rival|oppose|resist|withstand|rebel|revolt|mutiny|conspire|plot|ally|befriend|associate|join company|accompany|meet|assemble|gather together|congregate|convene|dwell|live in|inhabit|reside|settle|colonize|found a city|lodge|camp|encamp|besiege|blockade|occupy|seize power|usurp|elect|vote|enact|decree|legislate|sanction|ratify|abolish|annul|repeal|cancel|revoke|condemn to|sentence|acquit|absolve|judge a case|try a case|bargain|contract|guarantee|insure|vouch|witness|testify|attest')],
  ['sense', W('see|look|look at|behold|view|watch|observe|gaze|stare|glance|peer|spy|catch sight|notice|discern|distinguish|perceive by|hear|listen|hearken|smell|scent|sniff|taste|savour|savor|touch lightly|feel with')],
  ['body', W('eat|devour|consume|feed on|graze|browse|swallow|gulp|drink|sip|suck|lick|breathe|inhale|exhale|pant|gasp|sneeze|cough|yawn|hiccup|spit|vomit|belch|urinate|defecate|digest|sleep|slumber|doze|nap|wake|awake|awaken|be awake|watch at night|grow|increase|wax|swell up|wane|decrease|diminish|shrink|age|grow old|ripen|mature|bloom|blossom|flower|sprout|bud|germinate|bear fruit|wither|fade|decay|rot|putrefy|moulder|languish|ail|be sick|be ill|sicken|recover from|suffer|endure|bear pain|tremble|shiver|quake|shudder|be born|give birth|conceive|be pregnant|bear a child|mate|copulate|live|be alive|exist|subsist|be healthy|thrive|flourish|prosper|fast|starve|hunger|thirst|be hungry|be thirsty|tire|be tired|weary|rest|relax')],
  ['shape', W('change|alter|vary|transform|convert|turn into|become|grow into|thicken|thin|dilute|condense|rarefy|harden|soften|stiffen|loosen|tighten|straighten|flatten|level|sharpen|blunt|smooth|roughen|polish|clean|cleanse|purge|dirty|soil|stain|defile|pollute|dye|colour|color|tint|whiten|redden|gild|silver|season|salt|sweeten|sour|embitter|perfume|scent|anoint with|adorn|decorate|ornament|deck|dress|clothe|garb|array|undress|arm|disarm|crown|wreath|equip|fit|adjust|arrange|order|set in order|dispose|prepare|make ready|repair|mend|restore|renew|refresh|repaint|fill|fill up|load|empty out|cover with|coat|plate|line|stuff|cram|pack|weigh|measure|count|number|enumerate|reckon up|compute|sum up|divide into|classify|sort|mark out|bound|limit|define|determine the boundaries')],
  ['relation', W('be|exist|seem|appear|look like|resemble|be like|equal|match|exceed|surpass|excel|outdo|outstrip|surmount|lack|be without|want for|need|require|abound|teem|be full|overflow with|be rich|contain|hold|include|comprise|consist|be composed|belong|pertain|concern|relate|refer|apply|suit|fit|befit|become|beseem|be fitting|be proper|differ|vary|disagree|agree with|correspond|accord|harmonize|happen|occur|befall|take place|come to pass|result|ensue|follow from|arise from|spring from|originate|derive|descend from|begin|start|commence|undertake|initiate|end|finish|complete|accomplish|achieve|perform|execute|carry out|do|make|cause|effect|bring about|produce an effect|render|keep|maintain|preserve|conserve|retain|continue|persist|persevere|last|endure|remain|abide|stay|linger|tarry|wait|await|expect|delay|postpone|defer|put off|hasten|hurry|lie between|lie near|border|adjoin|be next|be near|be distant|be far|be situated|be placed|be located|stand out|project|extend to|reach to|stretch to|lie|stand|sit|hang over|overhang|face|look toward|look towards|be opposite|be turned|be inclined|tend|incline|lean|be located|have|possess|own|occupy|hold office|use|employ|make use|utilize|enjoy|be able|can|may|must|ought|be wont|be accustomed|be used|happen to be|chance|fall to|fall to the lot')],
];
const IDIOM = [
  ['relation', W('stand apart|stand aloof|bring autumnal|bring on|bring to naught|bring about|bring to pass|come to pass|stand out|stand by|stand firm|stand for|lie between|lie near|lie open|set bounds|set a limit|pass away|pass over in silence|be lost|lose|take place|take part|take care|take thought|give rise|come to an end|make use')],
  ['speech', W('lie|tell lies|make known|bring to light|bring forward a proposal|reveal|disclose|expose to view|make a noise|make a loud noise|clap|applaud|make clear|lay down the law|set forth|put forward|call to mind')],
  ['mind', W('get to know|find out|learn|make happy|make glad|take pleasure|take delight|take heart|take fright|lose heart|set one.s heart|have in mind|bear in mind|keep in mind|look forward|look down on|look up to|look after|look out for')],
  ['body', W('put forth|send forth shoots|throb|pulsate|palpitate|run a fever|catch cold|catch a disease')],
  ['dealings', W('earn|merit|deserve|reject|compel|constrain|oblige|fortify|entrench|wall in|take hostage|take prisoner|take by storm|take vengeance|give way|give ground|lay siege|set free|set up as king|put to flight|put in command')],
];
const LEAD = /^(?:cause to|make|be made|become|get|grow|to) (?=\w)/;
export function verbMeaning(gloss, strict = false) {
  if (/\b(deceiv|false|feign|lies\b|untru)/.test(String(gloss).toLowerCase()) && /^lie\b/.test(senses(gloss)[0] || '')) return 'speech';
  for (const raw of senses(gloss).slice(0, 4)) {
    const s = raw.split('/')[0].trim();
    const ts = [s, s.replace(LEAD, '')];
    for (const t of ts) for (const [m, re] of IDIOM) if (re.test(t)) return m;
    for (const t of ts) for (const [m, re] of VERB) if (!REALMS.has(m) && re.test(t)) return m;
    for (const t of ts) for (const [m, re] of VERB) if (REALMS.has(m) && re.test(t)) return m;
  }
  return strict ? null : 'relation';
}
export const REALMS = new Set(['mind', 'speech', 'dealings', 'sense', 'body', 'shape', 'relation']);

// ------------------------------------------------------------------ nouns
const PARTS = {
  caput: 'head', cor: 'heart', cerebrum: 'brain', os: 'bone|bones|skeleton', sanguis: 'blood|gore|sap', caro: 'flesh|meat|muscle',
  cutis: 'skin|hide|pelt|leather', nervus: 'sinew|tendon|nerve|ligament', pulmo: 'lung|lungs', iecur: 'liver', pectus: 'breast|bosom|thorax', venter: 'belly|abdomen|womb|paunch',
  bracchium: 'arm|forearm|upper arm', crus: 'leg|shin|shank', capillus: 'hair|hairs|lock|locks|tresses|beard|mane', calvaria: 'skull|cranium', membrana: 'membrane|caul',
  oculus: 'eye|eyes|eyeball', auris: 'ear|ears', lingua: 'tongue', dens: 'tooth|teeth|tusk|fang', collum: 'neck', cervix: 'nape', iugulum: 'throat|collarbone|collar-bone',
  arteria: 'artery|windpipe|trachea', gula: 'gullet|oesophagus|esophagus|maw', spina: 'spine|backbone', costa: 'rib|ribs', praecordia: 'diaphragm|midriff|vitals',
  stomachus: 'stomach', fel: 'bile|gall-bladder', lien: 'spleen', ren: 'kidney|kidneys|loins', intestinum: 'intestine|intestines|gut|guts|bowels|entrails|innards',
  vesica: 'bladder', umerus: 'shoulder', manus: 'hand|hands|fist', digitus: 'finger|fingers|toe|toes|thumb|fingernail|claw|talon', femur: 'thigh|hip|haunch',
  genu: 'knee|knees', pes: 'foot|feet|hoof|sole|heel|ankle', vena: 'vein|veins', medulla: 'marrow|pith', vestis: 'garment|garments|clothing|clothes|cloak|robe|tunic|toga|dress|mantle|shirt|gown|apparel|attire|cloth',
  frons: 'leaf|leaves|foliage|frond', ramus: 'branch|bough|twig|sprig', radix: 'root|roots', cortex: 'bark|rind|husk',
};
const NOUN = [
  ['enemy', ANY('enemy|foe|adversary|opponent|rival')],
  ['person', ANY('man|men|woman|women|person|people|persons|human|mankind|humankind|boy|girl|child|children|infant|baby|youth|youngster|maiden|virgin|old man|old woman|slave|servant|attendant|maid|handmaid|master|mistress|lord|lady|king|queen|prince|princess|ruler|tyrant|chief|chieftain|leader|general|commander|soldier|soldiers|warrior|sailor|seaman|farmer|peasant|shepherd|herdsman|hunter|fisherman|merchant|trader|craftsman|artisan|smith|carpenter|builder|mason|potter|weaver|physician|doctor|surgeon|priest|priestess|seer|prophet|soothsayer|augur|magician|sorcerer|witch|enchantress|poet|author|writer|philosopher|teacher|pupil|student|citizen|inhabitant|inhabitants|native|natives|dweller|resident|neighbor|neighbour|stranger|foreigner|guest|host|friend|companion|comrade|fellow|ally|partner|husband|wife|spouse|bride|groom|father|mother|parent|son|daughter|brother|sister|uncle|aunt|grandfather|grandmother|ancestor|descendant|heir|relative|kinsman|orphan|widow|eunuch|dwarf|giant|athlete|gladiator|wrestler|runner|actor|dancer|singer|musician|player|thief|robber|pirate|murderer|criminal|prisoner|captive|exile|fugitive|beggar|guard|watchman|sentry|messenger|envoy|ambassador|spy|traveler|traveller|pilgrim|worker|laborer|labourer|nurse|midwife|cook|baker|barber|butcher')],
  ['door', W('door|doors|gate|gates|doorway|gateway|portal|entrance door|folding door')],
  ['stone', W('pebble|small stone|little stone|stone for throwing|missile stone|sling-stone|sling stone|cobble|gravel')],
  ['tile:gemma', ANY('gem|gems|jewel|jewels|precious stone|precious stones|crystal|pearl|pearls|amber|agate|jasper|sapphire|emerald|ruby|topaz|beryl|onyx|opal|carbuncle|amethyst|chrysolite|sard|sardonyx|diamond')],
  ['tile:saxum', W('stone|stones|rock|rocks|boulder|crag|cliff|flint|marble|granite|basalt|slate|whetstone|millstone|limestone|pumice|lava|crystal rock|quarry stone|reef|ledge')],
  ['tile:harena', W('sand|sands|sandy ground|grit|shingle')],
  ['tile:terra', W('earth|soil|ground|clay|loam|mud|mire|dirt|dust|filth|silt|marl|chalk|potter.s clay|turf|sod|clod|field|fields|land|plain|meadow|tilth|arable land|hill|mound|heap of earth|mountain|ridge|valley|slope|bank|shore|coast|beach|island|continent|country|region|territory|district|world|globe|ruins')],
  ['tile:aqua', W('water|waters|sea|ocean|the deep|river|stream|brook|creek|torrent|spring|fountain|well|source|lake|pond|pool|marsh|swamp|bog|fen|wave|waves|billow|flood|deluge|tide|current|rain|shower|dew|drop|brine|sea-water|bath|gulf|bay|strait|channel|canal|cistern|aqueduct|snow|ice|hail|frost')],
  ['fire', W('fire|fires|flame|flames|blaze|conflagration|bonfire|pyre|ember|embers|spark|sparks|torch|lamp|brand|firebrand|lightning|thunderbolt')],
  ['air', W('air|breath|breathing|wind|winds|breeze|gale|gust|blast|atmosphere|vapour|vapor')],
  ['light', W('light|daylight|sunlight|moonlight|ray|rays|gleam|glow|brightness|radiance|brilliance|lustre|luster|day|dawn|sun|moon|star|stars|planet|comet|heaven|heavens|sky|lightning-flash')],
  ['tile:lignum', W('wood|woods timber|timber|log|logs|beam|beams|plank|planks|board|boards|post|posts|stake|stakes|pole|poles|rafter|rafters|stick|sticks|staff|club|cudgel|rod|firewood|kindling|faggot|faggots|wall|walls|fence|hut|house|building|roof|floor|ship|boat|raft|cart|wagon|chair|bench|table|bed|couch|box|chest|coffer|casket|cask|barrel|tub|basket|wicker')],
  ['thing:arbor', ANY('tree|trees|oak|ilex|holm-oak|pine|fir|cedar|cypress|larch|spruce|yew|juniper|beech|ash|elm|poplar|willow|alder|birch|maple|plane|plane-tree|lime-tree|linden|chestnut|walnut|hazel|olive-tree|fig-tree|palm|palm-tree|date-palm|laurel|bay-tree|myrtle|box-tree|terebinth|tamarisk|apple-tree|pear-tree|cherry-tree|plum-tree|almond-tree|citron-tree|mulberry-tree|ebony|shrub|bush|thicket|vine|vines|grapevine|orchard|grove|forest')],
  ['tile:herba', ANY('plant|plants|herb|herbs|grass|grasses|weed|weeds|fodder|forage|hay|straw|stubble|reed|reeds|rush|rushes|sedge|moss|fern|ivy|clover|lettuce|cabbage|onion|garlic|leek|parsley|mint|rue|fennel|dill|thyme|basil|anise|cumin|mustard|poppy|lily|rose|violet|crocus|saffron|hyacinth|narcissus|iris|flower|flowers|blossom|bloom|vegetable|vegetables|bean|beans|pea|peas|lentil|lentils|corn|grain|wheat|barley|millet|oats|spelt|rye|rice|flax|hemp|cotton|papyrus|nettle|thistle|bramble|thorn|briar|brier|creeper|seaweed|alga|fungus|mushroom|truffle|root vegetable|turnip|radish|carrot|beet|cucumber|gourd|melon|pumpkin|cinnamon|cassia|myrrh|frankincense|incense|balsam|nard|spikenard|cardamom|pepper|ginger|seed|seeds|fruit|fruits|berry|berries|grape|grapes|apple|pear|cherry|plum|nut|nuts|acorn|acorns|fig|figs|olive|olives|date|dates|almond|almonds|citron|mulberry|garden')],
  ['tile:ferrum', W('iron|steel|sword|swords|blade|knife|dagger|spear|spears|lance|javelin|arrow|arrows|axe|hatchet|hammer|anvil|chain|chains|fetter|fetters|nail|nails|weapon|weapons|arms|armor|armour|helmet|shield|breastplate|plough|plow|ploughshare|sickle|scythe|saw|tool|tools|needle|ring|hook|key|lock|bolt|bar')],
  ['tile:aurum', W('gold|golden|gold coin|gold dust')],
  ['tile:argentum', W('silver|silver coin|money|coin|coins')],
  ['material:linum', W('flax|linen|thread|yarn|string|cord|rope|net|nets|sail|sails|wick|bandage')],
  ['energy', W('strength|force|vigour|vigor|energy')],
];
const ABSTRACT = W('act|action|deed|state|condition|quality|nature|kind|sort|type|species|class|genus|variety|manner|way|mode|means|method|art|skill|craft|science|knowledge|learning|study|wisdom|ignorance|folly|mind|thought|idea|notion|opinion|belief|faith|reason|cause|purpose|end|aim|goal|beginning|origin|source of|middle|limit|boundary|measure|number|amount|quantity|size|magnitude|length|breadth|width|height|depth|weight|degree|rank|order|arrangement|series|sequence|time|period|age|era|season|year|month|day of|hour|moment|while|delay|haste|speed|change|motion|movement|course|journey|voyage|flight|return|arrival|departure|approach of|entry|exit|use|usage|custom|habit|practice|law|right|justice|duty|office|honor|honour|glory|fame|renown|reputation|shame|disgrace|crime|fault|sin|guilt|virtue|vice|merit|reward|punishment|penalty|price|value|cost|profit|gain|loss|wealth|riches|poverty|need|want|lack|abundance|plenty|luxury|pleasure|joy|delight|happiness|sorrow|grief|pain|suffering|labor|labour|toil|work|effort|care|concern|anxiety|fear|terror|dread|hope|desire|love|hatred|hate|anger|wrath|rage|envy|pity|mercy|grace|favor|favour|kindness|cruelty|friendship|enmity|peace|war|battle|fight|struggle|contest|victory|defeat|safety|danger|peril|risk|health|sickness|illness|disease|fever|plague|death|life|birth|youth of|old age|sleep|dream|waking|hunger|thirst|speech|word|words|name|saying|speaking|talk|story|tale|history|report|news|rumor|rumour|fame of|account|description|letter|book|writing|poem|song|music|sound|noise|voice|cry|shout|silence|sign|mark|token|omen|portent|prodigy|miracle|wonder|marvel|power of|authority|rule|reign|command|order of|empire|kingdom|realm|state of|republic|council|assembly|meeting|senate|court|trial|judgment|judgement|sentence|verdict|agreement|treaty|pact|covenant|promise|oath|vow|prayer|sacrifice|rite|ritual|ceremony|festival|feast|game|games|play|sport|joke|jest|trick|deceit|fraud|lie|truth|error|mistake|doubt|question|answer|problem|matter|affair|business|thing|things|event|incident|chance|luck|fortune|fate|destiny|necessity|ability|capacity|faculty|sense|feeling|sensation|perception|memory|forgetfulness|attention|diligence|negligence|zeal|eagerness|courage|boldness|fear of|cowardice|modesty|pride|arrogance|humility|patience|obedience|loyalty|treachery|betrayal|disobedience|liberty|freedom|slavery|servitude|marriage|divorce|kinship|race|family|clan|tribe|nation|people of|population|crowd|multitude|throng|band|company|group|troop|army|fleet|legion|cohort|host of|gang|pair|couple|half|third|part|portion|share|piece|fragment|whole|total|sum|remainder|rest of|excess|lack of|absence|presence|appearance|form|shape|figure|image|likeness|resemblance|picture|statue|model|pattern|example|instance|proof|argument|evidence|testimony|witness to|place|spot|site|position|situation|location|region of|direction|side|front|back of|top|summit|peak|bottom|base|edge|border|margin|end of|corner|angle|line|circle|ring of|round|sphere|surface|interval|distance|space|gap|opening|hole|cavity|hollow|cave|cavern|den|lair|pit|ditch|trench|furrow|road|street|path|way of|track|trace|footprint|step|stage|level|grade');
// the head of a noun's sense: "kind of small fig" -> "small fig" -> fig; "disease of pepper tree" -> disease;
// "wood-pigeon" -> pigeon; "cloud/mist/smoke" -> the phrase as it is, its last word deciding
function headOf(s) {
  let p = s.replace(/\s*\([^)]*\)?/g, ' ').trim().replace(/^(?:a|an|the) /, '').replace(/^(?:(?:a )?(?:kind|species|sort|type|variety|genus|class|form) of (?:a |an |the )?)+/, '');
  p = p.split(/ (?:of|which|that|who|found|from|used|grown|growing|with|in|on|for|by|at|to|made|called|resembling|like|esp\.?|especially|or|and) /)[0];
  return p.trim();
}
const ends = (p, words) => new RegExp(`(?:^|[ /-])(?:${words})$`).test(p);
export function nounMeaning(gloss, lemma, strict = false) {
  const ss = senses(gloss), lone = /^(light|dark|fast|swift|small|large|great|little|big|wild|sacred|white|black|red|green|old|young|new|long|short|high|low|fine|thin|thick|rough|smooth|sweet|bitter|sharp|holy|common|female|male)$/;
  const s0 = (lone.test(ss[0] || '') && ss[1]) ? ss[1] : (ss[0] || '');
  let p = headOf(s0); if (p.includes('/')) p = p.split('/')[0].trim() || p;
  for (const [n, words] of Object.entries(PARTS)) if (ends(p, words)) return { ref: 'part:' + n };
  for (const [ref, re] of NOUN) if (ends(p, re.source.replace(/^\^\(\?:|^\(\?<!\[\\w-\]\)\(\?:/, '').replace(/\)\(\?!\[\\w-\]\)$/, ''))) return { ref };
  if (strict) return null;
  const head = p.split(/[ /-]/).pop();
  if (ABSTRACT.test(head) || ABSTRACT.test(p) || /(tio|sio|tas|tudo|itia|itudo|antia|entia|ura)$/.test(String(lemma))) return { absent: 'abstract' };
  return { absent: 'thing' };
}

// ------------------------------------------------------------------ adjectives
const ADJ = [
  ['state:kill', W('dead|lifeless|deceased|slain|killed|deadly dead|perished|extinct')],
  ['state:heal', W('living|alive|live|healthy|sound|whole|unhurt|unharmed|uninjured|intact|unbroken|safe|vigorous')],
  ['state:burn', W('burning|on fire|aflame|ablaze|blazing|flaming|fiery|glowing with fire|kindled|alight')],
  ['state:heat', W('hot|warm|heated|boiling|scorching|torrid|tepid|lukewarm|steaming|sultry')],
  ['state:cool', W('cold|cool|chilly|chill|frigid|wintry|chilled')],
  ['state:freeze', W('frozen|icy|freezing|frosty|congealed|icebound|ice-cold')],
  ['state:break', W('broken|shattered|cracked|wounded|injured|hurt|maimed|mutilated|lame|crippled|torn|rent|split|cut|bruised|damaged|ruined|destroyed|smashed|crushed|pierced|sick|ill|diseased|ailing|feeble')],
  ['state:open', W('open|opened|unlocked|uncovered|unbarred|wide open|gaping|ajar|bare|naked|exposed')],
  ['state:close', W('closed|shut|locked|barred|sealed|covered|hidden|concealed|enclosed|veiled|secret')],
  ['state:light', W('bright|shining|gleaming|radiant|brilliant|glittering|luminous|lit|lighted|illuminated|sunny|clear|resplendent|lucid|flashing|sparkling')],
  ['state:darken', W('dark|gloomy|dim|murky|shadowy|shady|dusky|obscure|black as night|unlit|benighted|cloudy|overcast')],
  ['state:flow', W('flowing|running|streaming|liquid|fluid|wet|moist|damp|watery|dripping|soaked|soaking|drenched')],
  ['state:fall', W('fallen|lying|prostrate|prone|supine|reclining|sunken|low-lying|collapsed|overthrown')],
  ['state:raise', W('high|lofty|tall|towering|elevated|raised|upright|erect|steep|soaring|uplifted|exalted')],
  ['state:detach', W('loose|free|detached|separated|severed|apart|unbound|untied|released')],
  ['state:join', W('joined|connected(?! with)|attached|bound|tied|fastened|united|linked|fixed|joined together|adjoining|adjacent|contiguous')],
  ['state:move', W('moving|swift|quick|fast|rapid|speedy|fleet|nimble|agile|mobile|restless|wandering|roving|flying|running away')],
  ['state:stop', W('still|motionless|immobile|stationary|fixed in place|unmoving|stable|steady|firm|calm|quiet|at rest|resting|sluggish|slow|idle|inert')],
  ['mat:saxum', ANY('stone|stony|of stone|rocky|of rock|marble|of marble|flinty|granite')],
  ['mat:lignum', ANY('wooden|of wood|wood|timber|ligneous|oaken|of oak|of pine|beechen')],
  ['mat:ferrum', ANY('iron|of iron|ferrous|steel|of steel')],
  ['mat:aurum', ANY('golden|of gold|gold|gilded|gilt')],
  ['mat:argentum', ANY('silver|of silver|silvery')],
  ['mat:terra', ANY('earthen|of earth|earthy|muddy|of clay|clayey|dusty|of mud')],
  ['mat:harena', ANY('sandy|of sand|gritty')],
  ['mat:aqua', ANY('watery|of water|aquatic|marine|of the sea|sea|river|of a river|maritime')],
  ['mat:herba', ANY('grassy|of grass|herbal|herbaceous|leafy|green with grass|weedy')],
  ['mat:gemma', ANY('jewelled|jeweled|gemmed|of precious stone|crystal|crystalline')],
  ['mat:linum', ANY('linen|of linen|flaxen|of flax')],
  ['color:red', W('red|ruddy|reddish|crimson|scarlet|purple|blood-red|bloody|bloodstained|rosy|pink')],
  ['color:white', W('white|pale|snowy|snow-white|whitish|hoary|grey|gray|ashen|silvery|wan')],
  ['color:black', W('black|swarthy|dark-coloured|dark-colored|blackish|sooty|dusky-coloured')],
  ['color:green', W('green|verdant|greenish|leafy green|grassy')],
  ['color:yellow', W('yellow|golden-yellow|tawny|fulvous|saffron|blond|blonde|fair|gold-coloured|gold-colored|flaxen')],
  ['color:brown', W('brown|chestnut|bay|dun|brownish')],
  ['color:blue', W('blue|dark blue|sky-blue|azure|bluish|sea-blue|cerulean')],
  ['size+', W('large|big|great|huge|vast|immense|enormous|massive|gigantic|monstrous|ample|broad|wide|long|thick|bulky|heavy|weighty|full|fat|stout|deep|spacious|extensive|tall')],
  ['size-', W('small|little|tiny|minute|slight|short|brief|thin|narrow|slender|lean|meagre|meager|low|shallow|petty|diminutive|dwarf|scanty')],
  ['near', W('near|nearby|neighboring|neighbouring|close|close at hand|bordering|next|nearest|adjoining|at hand|present')],
  ['far', W('far|distant|remote|far off|faraway|far-off|farthest|outlying|foreign|absent')],
];
export function adjMeaning(gloss, strict = false) {
  if (/\b(false|deceit|untru)/.test(String(gloss).toLowerCase())) return { quality: true };
  for (const s of senses(gloss).slice(0, 1).map(x => x.split('/')[0].trim())) for (const [m, re] of ADJ) if (re.test(s.replace(/^(?:very|most|quite|rather|somewhat|being|made of|made from) /, ''))) return m.startsWith('state:') ? { state: m.slice(6) } : { desc: m };
  return strict ? null : { quality: true };
}
