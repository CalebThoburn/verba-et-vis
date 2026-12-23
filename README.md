# Verba et Vis

A peer-to-peer 2D PvP sandbox (Terraria-style tiles and pixel sprites) whose only weapon is the **ancient language**, the way magic works in Paolini's *Inheritance* cycle:

* Whatever you say in Latin comes true.
* It costs **exactly the energy of the physical event your words describe**, taken from your body (at ~25% efficiency) and multiplied by distance.
* If that is more than you have, the spell takes everything you have, and you die.
* **Speak correctly or be struck by lightning.** A misspelled word, a word Pliny never wrote, or a wrong grammatical form calls down a 2.5 kJ bolt per mistake. It hits your ward first, then your chest, and sets your tunic alight. The spell does not happen.

| You say | The magic does | It costs |
|---|---|---|
| `ianua erepta est` / `exrapta est ianua` (*the door has been torn away*) | shears 2 iron hinges and the iron bolt, flings 31 kg of door | **≈ 23 kJ** |
| `ianua clausa non est` (*the door is not shut*) | slides the bolt 3 cm and swings the door | **≈ 25 J** |
| `hostis mortuus sit` (*let the enemy be dead*) | pierces the praecordia, the cheapest part whose loss kills at once: 40 J, after first overcoming their ward | 40 J + ward, ×4, × distance |
| `saxum levetur` (*let the rock be lifted*) | frees 562 kg of stone and lifts it 1.8 m | ≈ 70 kJ, more than you have, so you die |
| `fiat saxum` (*let there be rock*) | E = mc² | ≈ 10²⁰ J |

Play: **https://calebthoburn.github.io/verba-et-vis/** (Practice alone, or Host and send the 5-letter code to a friend.)

## Pliny is the dictionary

The vocabulary of power is drawn from the literal text of **Pliny the Elder's *Naturalis Historia*** (all 37 books, ed. Mayhoff, Teubner 1906), downloaded from the Perseus Digital Library and stored in [`data/pliny/`](data/pliny) as 7,102 cited passages (`book.chapter.section<TAB>text`).

* **A word Pliny never wrote has no power.** `tools/build_codex.mjs` generates every inflected form of every lemma in [`data/lexicon.src.json`](data/lexicon.src.json) and searches Pliny for them. Unattested lemmas are cut from the magic. (*eripio* is the casualty, so `erepta` works only through the prefix analyser, as *e- + rapta*.)
* **Definitions come from Pliny.** For each word, the Codex (<kbd>F2</kbd> in game) and every spell report quote the passages that best define it, along with its frequency by book. You can full-text search all of Pliny from inside the game.
* **Things are built from parts, and the composition is cited.** Everything is a tree of subcomponents ([`data/compositions.src.json`](data/compositions.src.json)): a person is *caput*, *pectus*, *venter*, *bracchia*, *crura* and a linen *tunica*, which contain *cutis*, *caro*, *os*, *cor*, *cerebrum*, *pulmo*, *iecur*, *sanguis*, *nervus*. A door is *lignum*, two iron *cardines* and a *claustrum*. The build attaches the Pliny passage that names each thing together with the most of its parts. For the door this is NH 16.43.230 (*"ex olea, durissimo ligno, cardines in foribus…"*), and for the body NH 11.44.246.
* Damage is not hit points. It is energy breaking bonds layer by layer (skin 200 J, flesh 500 J, bone 400 J, heart 60 J…).

What Pliny does **not** provide, so it is authored by hand: grammar (declension and principal parts, from which every form is generated), the game meaning of each verb (*frango* → break), and the physical numbers (densities, specific heats, fracture and bond energies).

## The magic's own dictionary

Every word does what its official Latin definition says, and those definitions are what the codex (F2) shows. The source is `data/definitiones.src.json`, and `node tools/build_definitions.mjs` compiles it to `data/definitiones.json`.

- **Basic words** are the only ones the engine itself knows:
  - Verbs: *movere, mutare, dividere, iungere, facere, dicere, sentire, esse*.
  - Nouns: *res* (anything at all), *terra, aqua, aer, ignis, anima, lux, locus, pars, verbum*, and a few more.
  - Adjectives for qualities: *calidus, durus, ruber*, and others.
- **Every word has a number** (`n` in the source): basic words and grammar are 0, and a definition may use only words with a lower number than its own. The build refuses any other. So no word can be defined, however indirectly, by itself. Compounds get their number computed, one above the highest word they are made of.
- **Every other word is defined in lower words**. For example:
  - *venire* = "ad locutorem huius verbi moveri"
  - *locutor* = "is qui loquitur"
  - *loqui* = "verba dicere"

  The build refuses a word used but never defined. Grammar words need no definition.
- **A word can be defined in several ways, in order.** The magic does the one that can happen most easily. *aperire* = "aliquid ex ostio movere" or "aliquid in partes dividere", so a door swings on its hinges and a stone is cut open. A definition of several acts does them in turn. For example, *fodere* is "dividere et ex loco suo movere".
- **Compound verbs are defined by their parts.** *effluere* = "ex aliquo" plus the definition of *fluere*. The prefixes that say where are applied this way, to bases whose compounds keep their physical sense.
- **Nouns say what they are and what they do.** The genus tells the magic what to look for: *pars* finds any part, and *res* finds anything. The relative clauses are the thing's work, each followed by what happens when it fails. For example:

  > cor: "pars pectoris quae sanguinem per venas rigat, qua fracta animal statim moritur; in qua anima habitat, qua ex corpore mota animal statim moritur" (Plin. 11.37.182)

  A body's organs carry out exactly those works. When an organ is broken, the magic can do its work for it in either of two cases:
  - a spell comes down to the same basic act. "sanguis meus fluat" moves blood, as *rigare* does.
  - a spell moves the broken part or joins it shut.
- **A word with no definition yet means nothing to the magic.** A spell that uses it fizzles and says so. The codex marks such words *nondum definitum*.

## Vowel quantity: the long vowels must be marked

The spell bar takes no capitals: holding **Shift** on a vowel types it long (ā ē ī ō ū ȳ), and Shift on a consonant types the small letter.

- **Every form knows its quantities** (`q`, in `src/latin.js`). The endings are written with their long vowels. Latin's own laws then shorten them by rule:
  - before another vowel (*audiō, moneō*; but *diēī*);
  - before final -m, -t, -r (*amem, amat, amer*);
  - before -nt and -nd (*amant, amandus*), but not before -ns (*amāns*).
- **Stem quantities come from the dictionary.** The core words carry them in `lexicon.src.json` (`q`). A vowel whose length is not known accepts either spelling, so no player is failed on a length the game cannot vouch for. The wider vocabulary has none yet.
- **The parser keeps only the readings whose marks agree with what was typed.** So *rosā* is ablative, *rosa* nominative, and *sāna mē* is "healthy me" while *sānā mē* is "heal me". A word that agrees with no reading strikes like a misspelling, and the game shows how it should be marked. Grammar corrections suggest marked forms too.
- **The definitions are written with macrons**, and the build refuses one whose marks disagree with the morphology.

## The sentence picks the thing

Before nearness breaks a tie, the rest of the sentence chooses among the things a noun could mean.

- **Where the thing is now must be true of it.** *ex/ab/dē* and *in* with the ablative say this. *lignum ex aquā movētur* and *lignum in aquā movētur* take the wood that lies in the water. A material counts when a tile of it touches the thing; anything else when the thing is part of it or within a body's length.
- **Where it is to end up should not be true already.** *in* with the accusative, *sursum*, *deōrsum*, *procul* and *prope* say this. *lignum in aquam movētur* prefers the wood that is not yet in the water.

## Prepositions: into, out of, and every other place

Every preposition says where. With a verb of motion the accusative is where the thing goes; with any other verb it says where the thing is, and so picks which one is meant (*frange lapidem prope arborem*).

| Preposition | Place |
|---|---|
| *in* + acc. (*intrā*) | **into** it: into a body, the earth, a tree, a door, water, fire |
| *in* + abl. | in it, now |
| *ad, prope, iuxta, apud, usque* | beside it |
| *super, suprā* / *sub, subter, īnfrā* | on top of it / under it |
| *ante, citrā, prae, prō* / *post, pōne* | on the speaker's side of it / behind it |
| *trāns, ultrā, praeter* | across it, to the far side |
| *per* | through it (a body takes the blow; solid ground is bored) |
| *contrā, adversus* | against it, at 10 m/s, and the blow lands |
| *circā, circum* | round it, to the other side |
| *inter* | between two (*inter Bromum et Durzam*, or a plural) |
| *versus* | toward it, without arriving |
| *ex, ē, extrā* / *ab, ā* / *dē* | out of it / away from it / down off it |
| *cum* / *sine* | with it / away from it (to tell things apart) |
| *ob, propter, causā* | why: the magic does not ask |

- **Things go into and out of one another.**
  - **A part goes into a body that lacks it,** and is joined in as its own (a heart put back revives).
  - **Anything small enough is lodged inside a body,** after the way in is opened. It is hidden, goes where the body goes, and can be taken out again (*cor Durzae ex Bromō movētur*).
  - **Earth and rock are broken to bury a thing;** a tree or door has it driven in. Water and fire take anything.
- **Taking a thing out of what holds it undoes the holding.** An organ is cut out, a buried thing broken out, a lodged thing reached. Then it is set just outside, or wherever the goal says: *cor simulacrī ex simulacrō in Bromum movētur*.
- **What came from a thing is still its own (the genitive).** A heart torn out is still *cor simulacrī*, a plank of a broken door is the door's, and a log is its tree's.
- **What the words name but is gone is made again,** where it belongs. *cor simulacrī* when the simulacrum has none makes a new heart in its body first. Flesh comes only out of nothing, at E = mc².

## Motion: the magic acts until it is true

Nothing a spell moves jumps from place to place. The magic takes hold of the thing as it is, where it is and however it is already moving. Each moment it pushes it the straightest way toward its goal, never harder than the push allows.
- **Speed:** a thing speeds up, cruises, and slows to arrive.
- **A moving goal:** it is led a little. If the goal runs or turns, the thing overshoots and swings back round after it.
- **Done:** a spell is done when its words are true. *sagitta in arborem movētur* is done when the arrow is in the tree; *ad* is done when the thing is there and has come to rest. It then falls free, keeping some of its speed.
- **Shoves:** a fling, a push, or a block of earth set moving gets its speed over a fifth to a third of a second, not in one jolt. Stopping (*dēsine cadere*) is still at once.
- **Cost:** the price is reckoned when the spell is cast. A long chase costs no more.

## Several commands: *et*, *-que*, *deinde* …

*frange iānuam et aperī*, *tolle lapidem, deinde movē in arborem*, *Bromus saliat et cadat*: commands joined by *et, atque, ac, -que, deinde, dein, tum, tunc, posteā, posthāc, inde, deinceps, dēnique, tandem, mox, sed, autem* (or by ; or .) are done in the order spoken. Each is done until it is true, then the next begins.
- **Naming:** a later command that names no one is about what the one before was about. A command done by one's own legs (*ambulā*, *salī*) is still the speaker's.
- **"And not":** *nec* and *neque* join a command that is denied.
- **Nouns:** two nouns joined by *et* under one verb are one command.
- **Bad speech:** if any clause is bad Latin, none of the series is done.
- **Stopping:** if the speaker dies or is stunned, the rest is not done.

New words: *vir* ("homō magnus": any man) and *percutere* ("aliquid valdē ferīre": strike hard, by hurling something into it, as *ferīre* does).

## Which one is meant: rules for every word

No word carries a rule of its own; these hold for every noun.
- **The subject:** among things that fit equally, it is the one nearest the speaker.
- **Every other noun:** it is the one nearest the subject. *Simulācrum lapidem moveat* means the stone nearest the Simulacrum.
- **A command:** its subject is the one who speaks it.
- **Sē, mē, tē:** Latin says an object that is its own subject with *sē*, *mē* or *tē*. So a noun object is someone other than the subject wherever there is someone else. *percute virum* is not yourself; *percute mē* is.

## Vowel length

Every vowel of a word must be spoken right, stem and ending alike: a long vowel marked, a short one not. A vowel whose length is not known may not be marked long, since no one can mark what no one knows.
- **The words of the definitions** carry their full quantities: *cănis*, *ămbŭlō*, *mūtō*, *dīvīdō*, *ōstium* …
- **Names that are Latin words** are spoken as the word: *Simulācrum*.
- **Fixed entries:** Whitaker's entries that were wrong are corrected. *edō* "eat" (3rd conjugation, as the definition means it) and *adaperīre* (4th).
- **The dictionary over the law:** where the dictionary marks a long vowel before a marked short one (*āĕr*), it has said the length, and the law "a vowel before a vowel is short" yields to it.

## *dēsinere* and *posse*: basic words

- ***dēsinere*:** the act named is made not to be; its opposite is done, and only that. *dēsine cadere* stops a fall, not a rise.
- ***posse*:** to be able is to have whole what the act is done with, read from the definitions alone. These are the parts the act's own definition does it with (*ambulāre* is "crūribus movērī": the legs), and the parts whose work the act is (*loquī*: the tongue and windpipe). They are mended or made, and the act itself is not done.
  - If the definition names nothing it is done with, anything is able already.
  - *nōn posse*: those parts are broken.

## Objects, liquids and gases
Every stuff is an object, a liquid or a gas, and its definition decides which: a noun is what its kind is (*sanguis* is a *ūmor*, so a liquid; *spīritus* is *āēr*, so a gas), unless its own words say otherwise (*dūrus*: an object; *ūmidus*: a liquid). The materials of the world take their state from this.

**Blood.** *sanguis: ūmor corporis ruber in quō magna pars animae est, cuius dīmidiō ex corpore mōtō animal moritur* (Plin. 11.38.221, *magna et in eo vitalitatis portio*). The build reads the clause and takes the fraction from *dīmidium*'s own definition (*pars ūna ex duābus similibus*): a body that has lost half its blood dies, and the death names the definition. What leaves a wound is blood in the world. It arcs out of the body, lands, and gathers into a round pool that grows as more comes. Pools of the same stuff that touch become one. A pool spills over ledges, falls if the ground under it goes, and is lost into standing water. A pool is a thing the words can name, throw or boil away.

**What a body holds.** A body holds blood (5 L), the water it has taken in, and the air in its lungs (3 L). It looks as full as it is: it swells with more and shrinks with less.
- *aqua in Simulācrum moveātur* or *āēr in Simulācrum moveātur* fills it. Past 17.6 L it bursts: its limbs fly apart and everything in it spills.
- *sanguis ex Simulācrō moveātur* or *āēr ex Simulācrō moveātur* draws that out through a way the magic opens.
- Pull on a body with nothing left in it, and the pull takes its own walls (p·V). It falls in on itself to a point: a black hole that draws in what is near, swallows what reaches it, and after a few seconds is gone in a burst of light.

## The canon

All of a word's meaning in the computer comes from the definition the player sees, and from the meanings of
the words that definition uses. No code tests for a particular word. The rules are in `CLAUDE.md`, and the
old exceptions still to be removed are in `CANON-DEBT.md`. Blood is an example: nothing in the code names
*sanguis*.
- A body's fluid is the part its composition marks as fluid.
- Its colour is the *ruber* in its definition.
- That it is a liquid comes from *ūmor*.
- That losing half of it kills comes from *cuius dīmidiō ex corpore mōtō animal moritur*.
- That a vein carries it comes from *vēna*'s definition.

## Adjectives and participles

- **A perfect participle works like an adjective.** It describes the thing by the state its verb leaves it in: *caput ēreptum* is a torn-off head, *arbor mortua* a dead tree, *iānua clausa* a shut door.
  - The thing that is already in that state is chosen first.
  - If none is, the chosen one is made so first, and that is charged: *movē Simulācrum mortuum* kills it, then moves it.
  - Comparisons (*magnus*, the nearest), stuff and colour only choose; they are not made true.
- **With *est* / *sunt*, it asks whether such a thing exists.** *Caput ēreptum est* is true if any torn-off head is in the world (of the owner named, if one is). Then it costs nothing.
  - If there is none, the magic makes one so: the one the words pick, by the tie rules. With no owner named, that is the speaker's own.
  - *Sit* and *fīat* still act on the thing the words pick.
- **With *est*, where it is counts too.** Place phrases (*in aquā*, *sub arbore*, *prope mē*, *ā mē*, *cum Simulācrō*) and adverbs of place (*procul*, *prope*, *sursum*, *deorsum*) are part of what is said.
  - *Lapis procul est* is true if some stone is out of your range already. If none is, one is carried out of it.
  - *Caput ēreptum in aquā est* is true if a torn-off head lies in the water. If none does, one is torn off, then carried there.
  - Near and far are judged by the same range as motion.
  - Adverbs of manner (*celeriter*) say how it is made so, not where it is, so they are not checked.
- **Names agree in case and number.** *Simulācrī ēreptum* no longer joins a genitive name to an accusative participle.

## Kinds of people, the genitive by definition, comparisons

- **What a noun names must be what its definition says.**
  - *fēmina* is "homō quī uterum habet": women's bodies have a uterus (world data). A player's sex is the gender their name is declined in.
  - *vir* is "homō magnus quī uterum nōn habet", and *puer* "homō parvus quī …". *magnus* and *parvus* are judged by mass against the kind's (a man 70 kg).
  - *fīlius* / *fīlia* are "… quem homō fēcit", and *pater* / *māter* "… quī hominem fēcit". The world keeps who made each person or creature the magic makes.
  - *cīvitās* is "multī hominēs quī in ūnō locō habitant" (many: three or more together). *cīvis* dwells in one.
  - *rēx* / *rēgīna* "cīvitātem regit": regere is dūcere, "sēcum movēre", so it means someone who has moved the cīvitās in a deed.
  - A clause the world cannot test is not held against a thing.
- **Every deed is remembered:** who did which verb to whom. That covers every spell that happens (its speaker, the doer of its verb, its verbs, what it was done to), everything made, and every blow struck. A definition's clause is tested against this record for any verb.
  - A deed of *dūcere* counts as one of *movēre*, since *dūcere* is "aliquid sēcum movēre".
  - It counts as one of *regere* too, since *regere* is nothing but "aliquid dūcere". So leading someone of a *cīvitās* makes you its *rēx*.
- **mās** is "animal quod testēs habet". *vir*, *puer* and *fīlius* say "quī testēs habet", and male bodies have testes (world data). A made person's sex is only what its definition says it has.
- **People the magic makes** (*fac puerum*) are made as persons: of flesh only, at their kind's weight, of the sex their definition gives, with the speaker as their maker.
- **The genitive**, in order:
  - (1) what holds, is held by, is in, or contains the owner, or came from it (torn from it, made by it): *fīlius meus* is the boy I made;
  - (2) else, the owner filling one of the other nouns' places in the head noun's definition: *pater puerī* is the man who made the boy, *māter puellae* the woman who made the girl.
- **Comparisons.**
  - Forms: *māior* / *minor* / *māximus* / *minimus* (irregular, from the lexicon), *calidior*, *calidissimus*, *magis* / *minus* / *maximē* / *minimē* + adjective, and *tam* + adjective.
  - The standard: *quam* + noun, or an ablative beside a comparative (*puerō māior*).
  - They compare what the adjective measures: mass, heat, height, nearness.
  - As a predicate they make it so. More mass grows the thing, less breaks it into smaller pieces; more heat heats it; more height raises it; more nearness pulls it to the speaker.
  - With *est*, it is already true if such a thing exists.
- **stilla** is "aqua parva quae cadit", and *rōs* is "stilla quae ex āere in herbam cadit".

## New words (people, the sea, flowers, praise, right and left)

- **People.** *fēmina*, *puer*, *puella*, *fīlius*, *fīlia*, *rēx*, *rēgīna* and *advena* are defined down to *homō*, so they find people. There are no kings in this world, so *rēx* finds whoever is nearest.
  - A creature the world gives a weight to, whose definition makes it a man (*puer*), is now found as a person, not as an animal.
- **cīvitās** is "multī hominēs quī in ūnō locō habitant", so it finds people.
- **The sea and dew.** *mare* is "aqua multa et amāra quae magnam partem terrae tegit". *pelagus* is the open sea and *rōs* is dew; all three are water. *stilla* is a small falling liquid.
- **Plants.** *germen* and *flōs* are parts of plants. A part of a physical thing is now physical, so these can be made.
  - *pullulāre* ("germina ex sē facere") makes buds out of the thing's own matter.
- **Praise and belief.** *laus*, *laudāre*, *celebrāre* (speaking praise), *tribuere* (giving), and *crēdere*, "aliquid sine lūce sentīre" (perceiving without the light one sees by).
- **spūmāre** is "āere plērī": it fills the thing with air.
- **Qualities.** *cōnspicuus*, *hūmānus* and *novus*; also *hūmānum* and *multum* as nouns.
  - An adjective the world cannot check still agrees with its noun: it is noted, and not punished.
- **dexter and sinister** are basic words with a stated rule: on the speaker's right or left as the world is seen.
  - Of a pair of body parts, they mean the right or left copy. Which copy is which is world data (`pair`).
  - *frange oculum sinistrum* breaks the left eye.
- **tamen** joins commands as *et* does. Its dictionary entry says "as et", and the parser reads that.
- **ipse** is read as *is* (the one meant), with emphasis. Demonstratives now agree with any third-person verb.

## Turning one thing into another (mūtāre, esse)

A thing is turned into the other, not unmade and remade. The same mass goes in and comes out, and the energy is spent only on the change. World data in compositions says what each stuff is made of:
- `constat`: each stuff's elements, by mass, and its energy of formation;
- `elementa`: each element's nuclear binding energy.

What is charged:
1. **The grain**, the old structure, taken apart (fracture energy).
2. **The molecules that must change**, taken apart: as much of the stuff's energy of formation as its makeup differs. Stuffs made of the same things cost nothing here (wood into a tree).
3. **The nuclei that must become other elements**, taken apart: about 8 MeV a nucleon, near 8 × 10¹⁴ J/kg. Stone into gold is ruinously dear, as it should be. Spare hydrogen is already a free proton.

What the new molecules and nuclei give off as they form goes out as heat, and the notes say how much.

Where the result goes:
- **Tiles** turn in place, as many as that mass fills. A denser stuff fills fewer tiles, and the remainder lies loose. A liquid fills by sixteenths and pours the rest.
- **Anything else** becomes the new thing where it was, at the same mass. A 2 kg stone made a dog is a 2 kg dog.
- **A body made another kind** keeps its flesh and its mass. A man made a dog is a 69 kg dog: only the 17 kg of flesh moved between parts is reworked, about 270 kJ. What he wore falls away, and a dog made a man has no clothes.

## Breath, blood and the organs, as the body is

The organs are defined as the body works, not as Pliny thought it did. Where the two differ, the word's note in the dictionary says what Pliny believed.
- **spīritus**: "āēr quī in sanguine per corpus movētur, sine quō animal intra sexaginta mōmenta sentīre nōn potest et intra centum octoginta mōmenta moritur". Pliny 11.38.221 has blood draw the breath with it.
- **pulmō** moves the breath from the air into the blood. **cor** moves the blood round (*rigat*). **praecordia** (the diaphragm) is what the animal breathes with, beside the windpipe and lungs.
- **What the build reads.** The build reads from these definitions what must be supplied (*spīritus*), what it lies in (*sanguis*), who supplies it, from what, and who moves the carrier (`D.store`).
- **Going without.** The body counts the time it goes without, and recovers twice as fast once supplied again.
  - The senses go at 60 s, and death comes at 180 s.
  - It goes without when the lungs, windpipe or diaphragm are broken, when the heart is broken, when the head is under a liquid (drowning), or when the lungs are full of a liquid.
  - Magic doing a broken part's work keeps the supply going.
  - The HUD shows the countdown.
- **Other organs, corrected.**
  - The **liver** makes bile and bleeds when broken; Pliny had it pour the blood, with death in 40 s.
  - The **gall bladder** holds bile and colours the eyes when it bursts; Pliny added death in 120 s.
  - The **spleen** holds blood; Pliny thought it slowed runners.
  - The **meninx** does not knit, but no longer kills in 3 s.
  - The **throat** (*iugulum*) carries blood to the head and bleeds when cut; Pliny had it hold the breath.
  - The **knee** is the joint of the leg; Pliny had the breath held there.
  - A broken **heart** bleeds heavily. Torn out, it takes the anima with it, so death is at once.
- **Killing.** *necāre* is "animam ex corpore movēre". With no part that kills at once by breaking, it tears out the part the anima dwells in.

## Filling anything

- **A body.** It fills as before.
- **A hollow part of a body.** What its definition says is in it or moves through it makes it hollow: stomach, lungs, heart, gall bladder, spleen, bladder, gut, veins, windpipe, gullet. How many litres it holds is world data (`holds`).
  - It fills to just short of bursting, and only as far as the body round it has room.
  - Forced past what its walls bear, it bursts, and its contents run into the body.
  - Things can be drawn back out of it (*aqua ex pulmōne … moveātur*).
- **Anything without a hollow** is full already, of its own stuff: a stone, a bone, a door, a tree, the rock.
  - More forced in cracks it, at the work of breaking it, and the stuff runs into the cracks.
  - A pool or a body of liquid is full of itself: what runs into it is more of it, or is mixed in.

## Fullness, bursting, implosion and black holes

How full a body is becomes a pressure on its walls, and that pressure over the walls' area is a force. Whether the walls hold depends on their strength, which is world data (compositions `walls`, the same for every body).
- **Rounding out.** Overfull, the stretched walls push out with *stiff × how far past full*. The body rounds out: its sides bulge, its ends round, its head swells.
- **Caving in.** Underfull, the air outside pushes in with *1 atm × how far short of full*. The frame keeps its size and the walls between sink: the sides draw in, the cheeks and temples hollow.
- **Exploding.** When the outward force passes what the walls bear (60 kPa over about 0.82 m² for a man, so about 49 kN), they give way outward. That is a little past 220% full. The spell's notes give the force and the strength.
- **Imploding.** Emptied, the air alone presses in with about 83 kN, and the walls bear 123 kN (150 kPa), so the body caves in but holds. Pulled on further, the pull adds the rest: the walls give way inward, and the body is crushed to the volume of its own flesh.
- **Black holes.** A crushed body pulled on again has only matter left. Matter gives way no further, except all the way. Crushing it within its Schwarzschild radius (2Gm/c²) takes ½mc², about 3 × 10¹⁸ J for a man, and that is what the magic charges. Only then is it a black hole.

## Readings, objects and "sum canis"

- **First and second person.** *sum canis* means "I am a dog", so you become one. *es canis* / *sīs canis* mean you, and *fīam canis* also means "I". With *esse* in the first or second person, the verb itself is the subject, so a lone nominative is what the subject is.
- **Two verbs.** Two finite verbs with no conjunction are never a reading. *canis* is never "you sing" beside *sum*.
- **Undefined words.** When the words can be read more than one way, a reading with an undefined word is used only if nothing else is valid. So the spell does not fizzle on an undefined word while a good reading exists.
- **Objects.** Whether a verb takes an object comes from its definition.
  - *fluere*, *cadere*, *ārdēre*, *currere*, *stāre*, *ambulāre* and *venīre* take none: their definitions are the subject's own motion or change. So *lignum fluat* is the wood flowing. Before, *lignum* was read as an object and the magic looked for something nearby to make it flow.
  - *morī*, *lūcēre* and *spīrāre* name their object in the definition (*animam*, *lūcem*, *āerem*). They take only an object of that kind.
  - *vidēre* is now "aliquid lūce sentīre" and *audīre* "sonum alicuius sentīre": what is seen or heard has its place in the definition.

## One rule for every liquid

What a liquid does is written once, in the basic word *ūmidus*, and every liquid follows it. That covers water, blood, sap, and anything made to flow, whether molten or ground fine enough to pour.
- **Flowing.** It leaves its source as drops in an arc. Drops move in small steps, so even very fast blood cannot pass through a wall. A drop let out inside a wall comes out on the open side.
- **Pooling.** Where drops stop, they gather into a pool. Pools of the same stuff that touch become one.
- **Bodies, in sixteenths.** More than a pool can hold (one sixteenth of a tile, 13.5 L) lies as a body of that liquid. It starts as a layer 1/16 of a tile deep and grows by sixteenths up to a full tile, with a small wave on top.
  - A body pours what it can into the open, or into the same liquid below it.
  - It shares with the open tiles beside it.
  - Each row of it that rests on something evens out across the row. The odd sixteenths stay where there was most, so the surface does not jitter.
  - A 1/16 layer spreads no thinner.
  - Being "in" a liquid (swimming, breathing, being wet) means being under its surface, however deep it is.
  - A drop or pool that falls into a body of its own stuff adds to it. One that falls into another liquid is lost in it.
  - Each stuff has its own liquid tile: water, blood, molten iron, pulped wood. A liquid tile is drawn in its stuff's colour and holds to nothing.
- **Making things flow.** *arbor fluat*, *ferrum fluat* and *aqua fluat* turn the thing into its own stuff as a liquid, which then follows the same rule. So *sī arbor fluat* fires while the pulped tree runs.
- **Hits.** The blood a hit knocks out is real blood, taken from the body, not a decoration.
- **In multiplayer,** the host runs the bodies of liquid and sends the changed tiles.

## Wards on motion verbs read the verb's definition

A ward on a motion verb (one defined as "X movērī", or "sē … movēre") watches for exactly what the definition says, clause by clause:
- **fluere** ("sicut aqua movērī"): the thing moves as water moves. A liquid moves as drops in flight.
  - *sī aqua fluat* fires whenever any water is poured, spilled or thrown.
  - *sī sanguis Simulācrī fluat* fires when his blood leaves his body.
  - *sī Simulācrum fluat* does not fire just because he is bleeding: a man does not move as water does.
- **cadere** ("deōrsum movērī") is moving downward. **currere** ("celeriter movērī") is moving fast.
- **ambulāre** ("crūribus movērī") needs whole legs carrying the body.
- **īre ad** ("sē ad aliquid movēre") means within the thing's range. **fugere** ("sē ab aliquō celeriter movēre") means fast, away from it, and out of its range.
- **stāre** ("nōn movērī") means not moving.

## Becoming another creature

When one thing becomes another, what both have is kept.
- **What both kinds have, by their definitions, passes from one to the other.** *animal* is "corpus quod animam habet", and *homo* and *canis* are both *animal*, so the *anima* passes. The one who had it lives on in the new body.
  - *mūtā mē in canem* makes you a dog. You don't die, and you can still speak (a dog has a tongue).
  - *Simulācrum fīat canis* works too: *fierī* with two nominatives means "comes to be".
- **Every part both bodies have is kept as it is, wounds and all.** Only what one has and the other lacks is unmade or built, and only that is charged.
  - Man to dog is cheap: mostly unmaking (about 74 MJ, most of it building forelegs).
  - Dog to man is dear: about 44 kg of flesh to build (about 1.2 GJ).
- **What carries over:**
  - A creature born a beast keeps a beast's will and wanders.
  - A person in a beast's body does not wander.
  - A person who dies in another body comes back as a man.
- **What has nothing in common with the new thing** (a man made a stone) is unmade, as before.

## Range, readings, and tearing free

- **"To" and "away from" are measured by range**: 1.5 m from the thing's edge.
  - Moving *ad* a thing is done once the moved thing is within that range.
  - Moving *ab* a thing is done once it is outside it.
  - What is there already is not moved, and costs nothing.
- **Joined parts are torn free first.** A part joined to what it must leave can never leave that thing's range, so the joint is torn first.
  - *Caput Simulācrī ab Simulācrō movētur* beheads Simulācrum and carries the head out of range. It no longer drags the whole body.
  - *Ex-* / *ab-* verbs with no source named take the thing out of what holds it: *caput Simulācrī ēraptum est*.
- **Every reading is kept.** *Ā/ab* with a passive verb can name the doer or the source, and both readings are kept.
  - The source reading is tried first when *ab* names the very whole the thing belongs to.
  - If the first reading cannot happen in the world, the other is done.
- **A body may act on itself or its own parts.** *Simulācrum ab Simulācrō movētur*: it moves itself.

## *īre*, *truncus*, *plēre*; flowing solids

- ***īre*** ("sē ad aliquid movēre") moves its doer: *ī ad Simulācrum*, *Simulācrum eat ad mē*.
- ***truncus*** ("pars arboris quae ex rādīce sursum crēscit") can be moved or felled on its own.
  - What grows from what is read from the definitions. A part is cut where it grows from its parent, and what grows from it goes with it (*folium … quae ex rāmō crēscit*).
- ***plēre*** ("aliquid plēnum facere") runs into a body what the ablative names, as much as it holds short of bursting: *plē Simulācrum aquā*.
  - With nothing named, it uses the air.
  - A solid is ground to grains first.
  - Another body gives only what it has.
- ***fluere*** ("sīcut aqua movērī") with *in* or *ad* now runs the thing there. A solid is first ground to grains; a liquid is not.
  - *Arbor fluit in Simulācrum* grinds the tree and pours it into Simulācrum, which bursts: a tree is far more than a body holds.
- **Liquids no longer pass through walls.**
  - Drops move in small steps.
  - A drop that strikes a wall runs down it.
  - A pool fills the space between the walls that hem it.
  - Pools on either side of a wall stay apart.

## New words: *vīvere*, *fugere*, *fugāre*, *mūtāre in*, *omnēs*, the colours, *dum*
- *vīvere: vīvus esse*. A verb that means "to be such" makes that state true, the same as its adjective.
- *fugere: sē ab aliquō celeriter movēre*. When a definition acts on the doer (*sē*), the doer is what moves. The accusative fills the definition's *aliquis*: *fuge Simulācrum* takes you away from Simulacrum. With *ā mē* spoken, the place is filled and no object is wanted (*Simulācrum fugiat ā mē*). Whether a verb takes an object is decided by its definition.
- *fugāre: aliquem ā sē celeriter movēre*: you drive the other off.
- *mūtāre* with *in* and the accusative: *mūtā lapidem in aurum*, *terra mūtat in aquam*, *lapis in aurum mūtātur*. The thing is made to be what the noun names.
- *omnēs*: every one of the thing in sight (*omnēs hominēs dormiant*, *omnis sanguis*).
- The colours are *ruber*, *albus*, *niger*, *flāvus*, *viridis*, *caeruleus*, *fulvus* and *purpureus*. They pick things out by colour (*frange lapidem rubrum*). Said of a thing, they give it that colour by remaking a 0.1 mm skin of it (*Simulācrum caeruleum fīat*, *iānua nigra sit*).
- *dum*: the commands on either side of it are begun together (*Simulācrum caeruleum fīat dum fuge Simulācrum*; *dum iānua aperītur, Simulācrum fugiat*).

## The look
The world is drawn at the screen's own resolution as smooth vector shapes:
- **Ink and colour.** Thick dark ink and flat colours, with a soft light from above.
- **Halo.** A white outer stroke round figures and loose things.
- **Ground.** The ground is one body: tiles run together, and only its edge with the air is outlined and rounded. Grass is a scalloped cap, and leaves are round clumps under one outline.
- **Squash and stretch.** A thing stretches along its way as it moves fast and squashes when it lands.

## A spell never fails

If the Latin is good, the words are made true, and the speaker pays what it costs. If doing it needs something done first, the magic does that too, and charges for it. Some examples:
- **Parting from the land.** The land rests on the bottom of the world and cannot be moved. So *arbor cadat* severs the trunk; *terra movētur* and *lignum tollātur* part that body of stuff from the ground about it, face by face, and then move it.
- **A legless body.** *lapis ambulet* or a legless man: the magic does the legs' work. A jump in mid-air gets the push the ground would give.
- **Water.** It has no bonds, so *aqua frangātur* scatters it.
- **Things that will not burn.** A stone that cannot burn is made to glow.
- **Membranes.** A membrane that does not knit is made anew.
- **Bodies inside bodies.** A whole body put "in" another is pressed against it. A thing too big for a body tears the body open; one too big for a door goes through the planks.
- **Missing things.** A place named that is not here (*movē lapidem ad canem*) is made where you look. A thing to throw that is not here is made in your hand.
- **Bodies stick too.** *Bromus saxō haereat* glues you to the rock; you are held there until something parts you. *ambulā* parts you first, at the cost of the bond.
- **Strength.** Energy is never made: *vīs mea augeātur* draws it from the nearest other living body, losing a tenth.
- **Anything else.** When nothing else fits, the act is done by plain force: moved, broken, heated, mended, as the act says.

What still does not work is bad speech:
- grammar the magic strikes with lightning;
- a word it does not know or cannot define;
- a name of no one here;
- an abstraction that has no body.

## "est"

*lapis est* says a stone is. If there is one, that is already true; if not, one is made. *arbor est terra*, *iānua est saxum* and *simulācrum est lapis* have two nominatives, which is good Latin with *esse*: the first is made to be the second. Tiles have their stuff changed. Anything else is unmade, and the same weight of the new stuff, or a new thing of that name, is made where it was. Unmaking a stuff and making the other cost their bond energies (a game rule). Unmaking flesh means tearing every tissue, about 2 kJ/kg.

## More words: *excitāre*, *bibere*, *flāre*, *augēre*, *canis*

- ***excitāre*, "aliquem vigilem facere" (*vigil*: "quī sentit").** It ends sleep or stunning, mends a broken brain, and brings back the dead. A thing that never sensed is given what senses.
- ***bibere*, "ūmōrem per gulam in corpus movēre".**
  - Half a litre is drawn from the nearest water to the lips and moved down the throat.
  - *bibe sanguinem Durzae* opens a vein; a solid named is first made to flow.
  - With no drinker named, it is the speaker, or the creature the words are about (*canis bibat*).
- ***flāre*, "āerem celeriter movēre".** A gust from the one who blows toward what is named, or where you look. It blows out fire, pushes light things, and staggers a man.
- ***augēre*, "aliquid magis magnum facere".** A thing is made a quarter larger every way:
  - a body or a beast is built of new flesh at the energy flesh holds (~7 MJ/kg, so very dear);
  - a fire spreads;
  - a stone or piece grows;
  - a body of earth or a tree has tiles built onto it where it meets the air.
- ***canis*, "animal quod quattuor crūribus ambulat".**
  - A stray dog lives by the hut and wanders. A dog made by magic follows its maker and leaps what blocks it.
  - It has a body like a man's, on four legs, at a dog's weight, so it can be broken, can bleed, sleep, drink and die. It dies once.
  - Other creatures in the data (*lupus*, *equus*, …) would be made the same way, once defined.
  - Making one costs the energy its flesh holds (25 kg ≈ 175 MJ), so making one is beyond a normal duel's energy.

## Only the definition decides

What a verb does, and what a ward watches for, comes from the definition the player reads, through its basic act. Nothing comes from an English gloss.
- ***cadere*, "deōrsum movērī", is moving downward.** *sī simulācrum cadat* fires while the dummy is coming down, not when it lands. By the same definition, the way down from a jump is falling too.
- **The other movement verbs read the same way:**
  - *surgere/volāre* (upward) is rising;
  - *movērī* is moving;
  - *stāre*, "nōn movērī", is keeping still.
- **Watching another thing:** a ward on a verb that acts on something else watches that thing's state.
- ***dēsinere* stops only the motion the verb names.** *dēsine cadere* takes away downward motion only. A jump keeps rising and slows as it would; for 1.5 s the jumper cannot come down. *dēsine movērī* stops all motion.
- ***ambulāre*, "crūribus movērī", and *salīre*, "crūribus sursum movērī", move a thing by its own legs.**
  - It needs legs that work. A stone "has no legs". A leg named (*crūs simulacrī ambulet*) means its body.
  - *ambulā ad iānuam* walks there at the body's own pace.
  - *salī* springs 1.2 m, or 0.45 m on one leg, and only from the ground.
  - With no one named, it is the speaker.
  - As ward conditions, they mean moving along, or up, while one has legs.

## Joined and nested

A thing can be *nested* in another, like a stone in a pouch or a heart lodged in someone else's breast, without being part of it. Or it can be *joined* to it:
- a head to its body;
- a tile to every solid tile it touches;
- a tree to the earth by its roots;
- a door to its wall by its hinges;
- a thing stuck fast with *haeret*.

**To move a thing is to move all that is joined to it.** *caput simulācrī movētur ad Bromum* drags the whole dummy over by the head, and nothing comes off. Only a word whose definition says *dīvidere* (*ēripere*, *āvellere*, *solvere*, …) parts what is joined. *movēre* says nothing of parting, so it parts nothing: the definition the player reads is the one the magic uses. The prefixes *ex-* and *ab-* say where a thing goes, not that it is torn free.
- **Land.** Whatever is joined to the bottom of the world is the land. Moving the earth, a rooted tree or a hut wall means moving the whole land, thousands of tonnes, and that is priced as such. A hung door is the exception: it swings on its hinges.
- ***ab* is away from the thing, wherever it is.** It no longer picks out a thing by being near it. With a passive verb, *ab* names the doer only when the noun is someone who can act: *ā Bromō*, but *ab arbore* is "away from the tree".
- **Stuffs are whole.** *terra*, *aqua*, *lignum* and *saxum* name a whole body of the stuff: all the earth that touches, a whole pool, a whole wall. They no longer mean one tile of it. For moving, a loose thing is meant before what is one with the land.

## More words, and how they work

- **New words.**
  - ***veniō*:** comes (*simulācrum ad iānuam venit*).
  - ***haereō*:** clings fast to a thing (dative, or *in* + ablative). The thing goes where its holder goes: *cor simulācrī iānuae haeret*, *lapis mihi haereat*.
  - ***vertō*:** turns about. A person faces the other way, a piece flips over, a door swings, and a rooted tree is torn up and falls.
  - ***dormiō*:** sleeps. A person's senses are stilled for 12 s, or until something strikes them. The cost is cooling the brain ½ °C, about 2.5 kJ before efficiency; that figure is a game rule, not physiology. A stone is as asleep as it can be.
  - ***sē*:** the doer itself (*Bromus sē vertit*).
- **A word that is two words is read by the sentence.** *pellis* is "a skin" and also "you push". Beside another verb, or beside *est* and a participle, it is the noun: *pellis simulacrī rapta est*. Of two words with one form, the one the magic's dictionary defines is meant.
- ***dēsinere* stops the act.** *dēsine cadere* takes away your fall's momentum and holds you up 1.5 s, and the fall counts from there. Stopping costs ½mv², so a long fall is dear. With no one named, only a harmless stopping falls back on the speaker.
- ***omnēs*: every one in sight.** *frange omnēs lapidēs*, *omnēs hostēs cadant*: every such thing on your screen, up to 40, each paid for. To see (*vidēre*, in wards) is likewise to have the thing on one's screen.
- **Wards are asked by what acts.** Every 20th of a second, each thing that did something is looked at by the wards that watch it. That includes a person who moved, fell, turned, slept, was struck, bled or burned, a piece in motion, a door or tree that changed, a tile, and a spell spoken. A ward that watches stuff by its kind (*sī lapis cadat*) is asked whenever anything acts. A ward still holding is asked again each second.

## Going somewhere, and many things at once

- **A thing moved to a place is carried there.** "*ad* X" sets it down beside X; *in* with the accusative puts it into X. *movē lapidem ad hostem*, *saxum ad iānuam movētur*, *movē Durzam ad mē*. It is freed, the ground in the way is bored through, and the carrying and lifting are paid for. If it is there already, nothing needs doing.
- **A plural names every thing that fits the words best**, up to twelve: *frange lapidēs*, *necā hostēs*, *lapidēs ad Durzam moveantur*. Each is made so, and the cost is the sum. A block of tiles counts tile by tile, so *ligna* is every piece of wood, wall or plank. A singular names the one that fits best.

## Names

Every player must give a name before a game starts. It must end in **-us** (second declension, masculine: *Bromus, Bromī, Bromō, Bromum, Brome*) or **-a** (first declension, feminine: *Durza, Durzae, Durzam, Durzā*), and it declines like any noun of that declension, with its endings' quantities (*cor Bromī*, *lapide Durzā*). It cannot be a Latin word, and it becomes a defined word of that game ("hic homō", numbered one above *homō*). It is listed in the codex.

## The grammar

[`src/latin.js`](src/latin.js) is a small morphological engine plus a semantic parser:

* It generates full paradigms: 5 declensions, i-stems, 1st/2nd/3rd-declension adjectives, 4 conjugations plus *-io* verbs, deponents, *sum* and *fio*, with indicative, subjunctive (jussive), imperative, infinitive and participles, active and passive.
* It reads imperatives (`aperi ianuam`), jussive and passive forms (`ianua aperiatur`), state predicates with negation (`ianua clausa non est` → *close* inverted → *open*), genitive possessors (`cor hostis`, `cardines ianuae`), prepositional goals (`iace lapidem in hostem`), adverbs of intensity (`valde`, `leniter`, `celeriter`), player names in any case, and *hoc/illud* = whatever you are looking at.
* Verbal prefixes are parsed even in non-classical compounds: `exrapta` = *ex-* (away) + *rapta* → detach.
* **Mistakes call down lightning** (`intent.errors`). The bolt shows each mistake and its correction (*say "ianuam"*):
  * misspellings: `iuanua` → *ianua*
  * unknown words
  * an object of a command that isn't accusative: `frange ianua`
  * a subject of a passive or intransitive verb that isn't nominative: `ianuam aperiatur`, `me sanetur`
  * subject–verb disagreement: `ianua aperiantur`, `ianua clausa non sunt`
  * a predicate that doesn't agree with its subject: `ianua clausus est`, `hostis mortua sit`
  * an attribute that agrees with nothing: `tota ianuam`
  * the wrong case after a preposition: `in hostis`
  * a preposition with no noun
  * words with no place in the sentence: `frange cor hostem`

  Valid Latin the magic can't act on is refused without lightning, e.g. two commands joined by *et*. In a lenient (training) room the bolt only stuns you, and the spell bar warns of mistakes before you speak. In a real duel there is no warning.

### Which noun plays which role

When the cases leave a choice (neuters are nominative and accusative alike), every way of giving the nouns their roles is weighed:
1. A reading the grammar allows beats one that would call down lightning. The subject must agree with the verb, there is an object only where the verb takes one, and every noun has a role.
2. A reading with no vocative beats one with one. In a command, a word is the one addressed only if nothing else makes sense: `frange cor` breaks the heart, and `lapis frange ianuam` has the stone as the doer only because *ianuam* already took the object. Commas and *o* still mark the one addressed outright (`cor, frange saxum`). Outside a command, a form that can only be vocative is never the subject.
3. A reading where the phrase has an object beats one without: `frangit cor` means "(it) breaks the heart".
4. In a command, a noun that could be nominative or ablative, and isn't set off by commas, is the means (`frange ianuam terra`).
5. Then the earlier noun is the subject: `saxum frangit cor` is "the stone breaks the heart", and `cor frangit saxum` is the reverse.

Genitives are weighed with the other roles. A word that could be either genitive or nominative is read as genitive only when the nominative reading loses on the points above. So `ianuam hostis aperit` means "the enemy opens the door", while `cor hostis movetur` and `frange cor hostis` mean the enemy's heart. Names decline too: *Simulacri* is genitive.

### Frames: infinitives and substantive clauses

A verb can govern another clause. The governed clause is what happens, and the frame verb gives the spell its mood: a command, a standing wish (in a ward) or a statement.
- **Infinitive with an accusative or nominative subject:** `iube ianuam aperiri`, `volo ianuam apertam esse`, `iube lapidem frangere ianuam` (the stone does it), `cor desinat moveri`.
- **Subjunctivus substantivus:** `fac ut ianua claudatur`, `cura ut cor reiungatur ad venam`, `impero ut …`, and without *ut* after *fac*, *volo*, *cave* and the like: `fac aperiatur ianua`. After *ut* the verb must be subjunctive, or lightning strikes.

Some frames turn the clause round, so what they govern does not happen:
- **Infinitive frames:** *desino*, *desisto*, *cesso*, *omitto*, *nolo*, *veto*, *prohibeo*, *recuso*, *caveo*, *impedio*. For example, `desine cor movere` stops the heart, and `noli ianuam aperire` shuts the door.
- ***ne* and *quominus*:** `cave ne cor moveatur`, `impedio quominus ianua aperiatur`.
- **Fear verbs:** what you fear is what the magic prevents (`timeo ne ianua aperiatur`).

Frames work inside wards: `si cor meum desinat moveri, sanetur` watches for your heart stopping.

### Commas and attachment

Commas outrank every other way of grouping words:
- A preposition takes its noun only from its own comma group.
- An adjective agrees only with a noun in its own comma group.
- A genitive belongs only to a noun in its own comma group.
- The one addressed (the agent) is a comma group with no verb in it: `lapis, frange ianuam`, `frange cor, hostis`, `frange, lapis, ianuam`, or anything after *o*.

Every prepositional phrase and every adverb must go with a verb in its own comma group. It attaches to the nearest verb there; participles count as verbs.
- If there is no verb in its group, that is a wrong form, and lightning strikes. For example, `in hostem, iace lapidem` gives: "in hostem" goes with no verb: a comma cuts it off from "iace".
- Only phrases that go with the main verb (or with the copula and its predicate) shape the spell. A phrase that goes with a participle is noted but changes nothing.

## The magic engine

[`src/magic.js`](src/magic.js) resolves the words against the world (the noun nearest your cursor: *the magic looks where you look*), then finds the **cheapest physical event that makes the sentence true**:

* *burn* a door → heat 1 g of wood to 300 °C, and the fire does the rest
* *open* → bolt and hinge mechanics
* *kill* → the cheapest vital part
* *rip off* → the bond energy of every hinge, plus kinetic energy

Each step is itemised in the spell report with its formula (½mv², mgh, m·c·ΔT, m·L, E = mc²).

**Wards** (`me tuere`, `protege me valde`) are stored energy. A spell aimed at someone must first deliver energy equal to their ward. Thrown stones and falls only wear the ward down by their kinetic energy. Digging by hand costs the same joules from your vis as the equivalent spell.

## The wider vocabulary: all of Pliny's volumes 1 and 2 (books 1 to 7)

Alongside the hand-made lexicon of words with physical effects, the game knows every word of Pliny's volumes 1 and 2 that a dictionary can lemmatise: book 1 (his table of contents), book 2 (the cosmos), books 3 to 6 (the geography of the known world) and book 7 (humankind). That is about 9,000 lemmas, including irregular verbs (*eo*, *fero*, *possum*, *volo* and their compounds), numerals, pronouns, prepositions and conjunctions.

Every verb has its whole paradigm: imperfect, future, perfect, pluperfect, future perfect, both subjunctives, gerund and gerundive, the future participle, and syncopated perfects (*amasti*, *desiit*). Adjectives have comparatives, superlatives and adverbs. The enclitics *-que*, *-ve* and *-ne* are stripped off. About 8,800 of the volume's 11,500 distinct word forms are recognised; the rest are mostly names of people and places, Greek terms and misprints in the source text.

Homographs are told apart with a mark: *liber* "free" (hand-made), *liber²* "children", *liber³* "book"; *volo* "fly" and *volo²* "want".

How it was built:
- Each word was matched against William Whitaker's *WORDS* dictionary (`DICTLINE.GEN`, "permission is hereby freely given for any and all use of program and data").
- Every candidate entry was converted to our own declension and conjugation format.
- An entry was kept if one of its generated forms, or one of its four stems plus a regular ending, occurs in books 1 to 7.
- `tools/import_whitaker.mjs /path/to/DICTLINE.GEN` regenerates `data/lexicon.wide.json`. Then run `node tools/build_codex.mjs`.
- Words are recognised on demand, not from a stored list of every form. Each dictionary lemma is indexed under its stems. A typed word is checked only against the lemmas whose stem it begins with; their paradigms are generated then and cached. The hand-made words, pronouns and particles are a small stored table, and their forms take precedence. A misspelling is matched against the lemmas reachable from the word or from the word with one slip mended: every form one slip away is found, and two slips are found when one of them is in the ending.

How it behaves:
- A correctly formed word no longer calls down lightning.
- A verb whose first English sense is plainly physical (*fluo* by hand; *caedo*, *seco*, *interficio*, *eruo*, *medeor*, *includo*, *lapido* …) does that thing.
- Any other verb is understood but does nothing yet, and the log says so.
- Hand-made entries always win. A form the hand lexicon already has keeps only the hand-made readings, so existing spells parse exactly as before.
- What is left unmatched is mostly names of authors and places, Greek plant and stone names, pronouns and particles.

## Wards are spells you write

No one starts warded, and there is no energy shield. A ward is a condition, `si X, Y`, and the mood of the si-clause decides what kind it is:

- **Subjunctive: a standing ward.** `si cor meum moveatur, reiungatur ad venam`. Whenever X comes to pass, Y is cast at once, *before* death is judged, and you pay for Y from your vis at that moment. If you can't pay, the usual overspend rule applies. Setting a ward costs 50 J of work to bind it to the thing it watches. You can hold up to 6, and they end when you die. Your standing wards are listed in the top right, with what each watches and how often it has fired. When several wards watch the same event, they all see it before any of them answers.
- **Indicative: checked once, now.** `si cor Durzae movetur, reiungitur ad venam`. If X is true now, Y is cast; if not, nothing happens.
- A dropped subject in the main clause is the thing the si-clause watches, unless the verb's person says otherwise: `si cor meum moveatur, saner` heals *you*, while `…, sanetur` heals only the heart. A dropped subject in the si-clause is the speaker for a 1st-person verb (`si moriar, saner`) or the one addressed for a 2nd-person verb.
- Things that can be watched: moved, torn away, broken, dead, burning, opened, shut, struck, knocked down, lifted. `non` in the si-clause reverses the condition.

**re-** joins a thing back to what it was joined to:
- `reiungatur ad venam` carries a torn-out heart back to its own body and knits it to the veins it came from (NH 11.37.182). The goal must be something it really was joined to.
- `iungatur ad venam`, without re-, joins it to the *nearest* vein. A torn-out heart lands at the feet of whoever tore it out, so that vein is usually theirs, and its owner gains nothing.

A torn-out organ's tissue is whole, so joining it back undoes the death. Healing (`sana`) mends broken tissue but cannot put back a part that is missing. A body can be brought back within the 6 seconds before it is gone, if nothing lethal remains. Reaching the heart also cuts a vein, so a rejoined heart still bleeds out unless the wound is healed: pair your wards.

Lightning is now 900 J per mistake, since there is no ward to absorb it.

Verbs are named by their present infinitive throughout the game: *fluere*, *velle*, *mori*.

### Any verb can be watched

A ward can wait for any verb:
- **Verbs the world simulates** (open, shut, break, tear away, burn, move, strike, fall, lift, kill) are watched as states and events of the thing itself.
- **Kinds of verb the world knows about a person** are watched through that person's state. The kind comes from the verb's Latin, where L&S compares it with a verb whose kind is known, and otherwise from its first English sense. Either way it covers the whole vocabulary:
  - dying (*moriatur*, *pereat*), living, breathing, bleeding, and flowing (a body's blood flows while it bleeds: `si sanguis meus fluat, saner`);
  - going (*currat*, *eat*, *veniat*, *fugiat*: the person is on the move);
  - being senseless;
  - speaking (*loquatur*, *dicat*, *clamet*: the person speaks any spell).
- **Every other verb** is watched through deeds. Every spell anyone speaks is logged with its verbs, who spoke it and what it touched. `si cor Simulacri tangatur, frangatur` fires when someone's spell touches that heart. `si hostis ianuam aperiat, …` fires when the enemy's spell opens the door.

### "Si" means "whenever"

A ward answers when its condition comes true. While the condition stays true, it checks again each second and answers again, but only if its answer would still change something. Each answer costs vis.
- `si sanguis defluat, desinat fluere` closes the wound once: the blood stops, so the condition is no longer true.
- `si sanguis defluat, refluat in corpus` keeps sending the spilled blood back while the wound stays open.

### Flowing, stopping, flowing back

- **Compound verbs:** a compound does what its simple verb does when the dictionary's sense agrees, as with *defluere*, *refluere*, *effluere*, *confluere* and *perfodere*. Its prefix says how: *re-* means back.
- **Stopping blood:** `desinat sanguis fluere`, or `sanguis ne fluat`, closes every bleeding wound. It costs the bond energy of the opened tissue. A torn-off limb keeps bleeding until it is joined back.
- **Blood flowing back:** `refluat sanguis meus (in corpus)` gathers the blood that has run out and returns it to its own body. Lifting it is cheap (mgh + ½mv²), but the wound stays open. It can flow back only into the body it came from.

### Definitions are Latin

A word is defined in Latin, never by an English gloss, wherever Latin is to be had. The sources are Lewis & Short's *A Latin Dictionary* (1879) and Pliny himself. The Codex and every message that names a word's meaning show, in this order:
- **L&S's comparisons and opposites:** *fluere* "cf. manare, labi"; *cadere* "cf. ruere, labi; opp. oriri"; *lapis* "cf. saxum, silex, cautes". In the Codex each one links to its own entry.
- **Pliny's own sentence**, where L&S quotes him for the word: *ruber* "Plin. 10.180: «rubriore pilo»". The Codex gives the whole sentence, found in the committed text.
- **Pliny's own words with it**, from the Codex, when L&S quotes someone else for it (*sanguis*, *ianua*, *elephantus*).
- **English**, marked "Eng.", only when there is no Latin at all: L&S's first sense, then Whitaker's. That is about 9% of words, mostly names.

L&S's Latin also decides what a word does, before any English is read (`tools/assign_meanings.mjs`):
- **A comparison carries meaning over:** a word L&S compares with a word whose meaning is settled takes that meaning. So *ruo* falls (cf. *cado*), *pulso* and *percutio* strike (cf. *ferio*), *torreo* burns (cf. *uro*), *deleo* extinguishes (cf. *exstinguo*), *ostium* is a door (cf. *porta*) and *quercus* a tree (cf. *robur*). The chain is followed to a fixed point.
- **An opposite carries over the inverse.**
- **A compound does what its simple verb does** when the dictionary agrees: *de-fluere*, *in-rumpere*, *de-fodere*.
- **L&S's grammar says whether a verb takes an object** (*v. a.* or *v. n.*).
- **The ward kind follows the same rules**, so *perfodere* is watched as digging.
- **Comparisons too loose to be the same act are left out:** *parcere* "spare" is not *mittere*, however L&S compares them.

Each word records where its meaning came from, shown in the Codex. About 80 words take their meaning from Latin. The rest fall back to English, read by `tools/meanings.mjs`, but are still shown in Latin.

Rebuild: `node tools/import_whitaker.mjs DICTLINE.GEN`, then `node tools/import_ls.mjs lat.ls.perseus-eng1.xml` (from [PerseusDL/lexica](https://github.com/PerseusDL/lexica)), then `node tools/assign_meanings.mjs`.

### Every word means something

Every word of the wider vocabulary has a meaning for the magic: from its Latin where L&S gives one (above), otherwise read from its English senses by `tools/meanings.mjs`.
- **Verbs** do one of the magic's physical acts, such as moving, pulling, breaking, joining, flowing, lighting or darkening. If a verb's act is beyond the magic, casting it says which kind it is and why nothing happens:
  - a working of the mind (*amare*)
  - speech (*dicere*)
  - a dealing between people (*dare*)
  - a sense (*videre*), which a ward can still watch for
  - something a body does of itself (*bibere*)
  - a craft (*metiri*)
  - a relation between things (*esse*)
- **Nouns** name something in the world: people, plants, trees, water, earth, stone, wood, metals, gems, fire, light or a body part. If not, the magic says there is none in this world (*elephantus*), or that the word is not a body at all (*ignorantia*).
- **Adjectives** do one of three things:
  - name a state the world shows (dead, burning, open, broken, moving, still, lying)
  - describe something the magic can check, which helps choose the target:
    - material: *lapideus*
    - colour: *ruber*
    - size: *magnus* picks the biggest
    - distance: *longinquus* picks the farthest
  - name a quality the magic cannot see (*bonus*, *fortis*). That is said in the log, and it does not narrow the choice.

### Any such thing, unless you say which

A noun in a ward's condition that you have not narrowed means any such thing, whoever's or wherever it is. The ward looks again as the world changes.
- `si sanguis defluat, …` watches everyone's blood: yours, the enemy's, the Simulacrum's.
- `si hostis accedat, …` watches every enemy.
- `si ianua aperiatur, …` watches every door.

When it fires, the ward answers the very thing that set it off. A noun is narrowed by a name, a possessor (*sanguis hostis*), *meus* or *tuus*, *ego* or *tu*, or *hic*.

### What happens without any spell

A ward also sees what people do with their own hands and feet. It watches the world every frame, for every player:
- **Contact:** a person against another person, a door, a tree, the ground, a wall, fire, water or a loose piece. A thrown stone or block counts as touching what it strikes. This covers *tangere*, *attingere*, *contingere*, *haerere*, *premere* and *niti* (to press or lean), *terere*, and *intrare*. `si Simulacrum tangam, …` fires when you walk into it. `si lapis Simulacrum tangat, …` fires when any stone strikes it. `si tangar, …` fires when anything but the ground touches you. Only the outside of a body can be touched: a heart is touched only once it has been torn out.
- **The body:**
  - standing, lying, sitting or keeping still
  - jumping or rising, coming down, flying (off the ground)
  - a landing after a drop of more than 1.5 m counts as falling
  - swimming, being wet or dry, sinking (head under water)
  - warm (burning, or near fire), in the light
  - awake, hurt, blind, laughing (the pierced praecordia), turning round
  - dying, rotting (a dead tree too)
- **Distance and the senses:** approaching (within 3 m), going away (beyond 10 m), being near, following (moving within 8 m of it). Seeing means alive, not blind, within 30 m, facing it, with a clear line of sight to its head, body or legs; hiding is the opposite, and appearing means being seen. Hearing means not deaf, within 30 m of someone who speaks.
- **Your hands:** holding (only your own pouch is known to you), taking (picking up a piece), digging by hand, building (placing a tile), being struck by anything.

A verb is matched to one of these through its Latin comparisons, or else its first English sense, so the whole vocabulary is covered. A spell that does the verb also counts, for a moment. Verbs of smell, taste, eating, sound, weather and changes in a material (melting, hardening) have nothing in the world to watch yet, so for them only spells count.

### Sentences without a subject

A third-person sentence with no subject means the last thing your spells mentioned that matches its number. If there are nominative adjectives, it must match their gender too. If nothing mentioned fits, it means the nearest such thing (not what you carry). The log says which it took.
- `aperi ianuam`, then `claudatur`, shuts that door.
- `frange bracchium Simulacri`, then `sanetur`, heals the Simulacrum, because it was named last.
- `clausa aperiatur` opens the nearest feminine thing that is shut.

A first-person or second-person sentence with no subject means you, or the one you address.

A ward never sets itself off with its own answer, and the words that set a ward are not something it sees. `si loquar, saner` heals you after each later spell you speak.

## What the words find

Every noun is matched against everything in the world. The best fit wins: what the noun names exactly, then a loose piece of it, then something that has it as a part, then something made of it. Descriptors ("ianuam **clausam**"), "meus"/"tuus" and a genitive owner narrow the field. **Ties go to whatever is closest to the caster.** So `frange caput` breaks *your own* head. Say `frange caput hostis`. Genitives chain: `frange membranam cerebri Durzae`.

## Agents and means

- `lapis, aperi ianuam` (vocative, the agent) and `aperi ianuam lapide` (ablative, the means) both make the stone do it.
- The cost is what it takes to free the thing, carry it there (½mv² + mgh), and do the act *through* it.
- A blow is only as efficient as the hardness allows. A softer thing passes on less of the blow and breaks, or a person takes the blow back.
- Wards of both the agent and the patient must be overcome. If solid ground blocks the straight path, the magic bores through it and charges for each tile's fracture energy.
- Fire burns by touch and water quenches. Anything else asked to heal or heat cannot do it alone. The magic carries it there and does the work through it, at the cost of the carrying plus the act.
- If the named agent is not there (`equus, frange ianuam`), the magic makes it first, then uses it.

## Any verb, any noun: the words are made true

Everything is matter of some kind and mass. It lies in the world, or inside something it can leave: a stone in your pouch or in the rock, an organ in a body, a hinge in a door, a root in the earth. Leaving costs whatever held it there. No noun refuses a verb. Where a thing has no special handling (a door swings, a tree falls), the magic does the cheapest physical event that makes the words true:

| Words | What happens |
|---|---|
| `aperi saxum`, `aperi hostem` | Nothing in it opens, so it is cut open: fracture energy, or the skin of the breast. |
| `saxum fluat`, `ferrum fluat` | The solid is heated to its melting point and melted: m·c·ΔT + m·L, about 4 GJ for a block of stone. |
| `lignum fluat` | Wood does not melt. It is ground fine enough to pour. |
| `neca saxum`, `sana saxum`, `claude saxum` | Already true: it never lived, it is whole, it has no opening. Free. |
| `saxum volet`, `lapis cadat` | Freed from what holds it, then lifted, or let fall. |

### What is not there is made

If nothing in the world answers to a noun (`fiat equus`, `frange elephantum`, `aquila volet`), the magic brings the thing into being, then does the rest of the words to it. Of two ways it takes the cheaper:

- **Shaped** from the nearest matter of its kind (cut out, carried, lifted). `fiat lapis` costs about 60 J. A whole block taken leaves a hole where it was.
- **Called out of nothing**, at E = mc². A sheep is 2.9×10¹⁹ J, more than any body has, so asking for one kills you.

What a thing is made of comes from its composition in `data/compositions.src.json`. A creature's weight comes from the `animalia` table. A made thing gets a sprite of its material and lies in the world like any loose piece, so later spells can find it by name.

Nothing is out of the magic's reach. A far thing only costs more, by the distance factor.

### A doer is made able

`lapis videat hostem`: a stone has no eyes and no brain. To make the words true, the magic must make them, at mc² each (two eyes and a brain, about 7×10¹⁷ J). Speaking needs a tongue, windpipe, lung and brain. A person whose eyes are broken has them mended. One who already has what the act needs pays nothing. Whether they *do* it is up to their will, which the magic does not reach.

## Groupings: forests, trees, bodies (Pliny)

- **silva**: trees standing within 10 tiles of each other, chained together.
- **arbor**: roots, trunk, branches and foliage, each a set of tiles. Every part has the tissues of NH 16.38.181–182: bark "for skin", alburnum "the fat", flesh, bones ("the best of the timber"), pith, veins, and sap "its blood".
  - `neca arborem` cuts a ring into the pith. NH 16.39.192 says the sap then runs out and the tree dies standing. This costs about 170 J.
  - `arbor cadat` severs the trunk.
  - `eripe corticem arboris` strips the bark.
  - `frange radices arboris` brings the tree down.
- **homo**: built from NH 11.37ff. A part does not kill by being broken. Each part *does something* for the body, as Pliny says (`officia` in `data/compositions.src.json`). When no whole part does it, the body goes without it, and that costs what Pliny says it costs:

  | Work | Done by | Without it | Magic can do it by |
  |---|---|---|---|
  | the blood driven through the veins (11.37.182) | `cor` | death at once: "laesum mortem ilico adfert" | `sanguis meus fluat` (1.1 W) |
  | the blood poured into the veins (11.37.192) | `iecur` | death in 40 s | `sanguis meus fluat` (0.5 W) |
  | breath drawn in and given back (11.37.188) | `pulmo`, `arteria` | suffocation in 30 s | `spiritus fluat in pulmonem meum`, `moveatur pulmo meus` (0.5 W) |
  | the breath held in (11.45.250) | `iugulum`, `genu` | "the breath flows out": death in 5 s | `claudatur iugulum meum` (0.3 W) |
  | the brain veiled (11.37.133) | `membrana` | death in 3 s: "rumpi mortiferum est" | `claudatur membrana mea` (0.3 W) |
  | the viscera parted from the belly (11.37.198) | `praecordia` | death at once, laughing | `claudantur praecordia mea` (0.3 W) |
  | the bile kept from the blood (11.37.192-193) | `fel` | colour leaves the eyes; death in 120 s | `fel effluat`, once |
  | the limb moved and borne (11.37.218) | `nervus`, `umerus`, `femur`, `pes` | that arm or leg hangs useless | `moveatur crus meum` (15 W) |
  | the hand grasps | `manus`, `digitus` | the hand cannot dig | `moveatur manus mea` (3 W) |
  | the mind housed (11.37.182: "ibi mens habitat") | `cor`, in the body | death once the heart leaves the body | nothing: the magic does not reach the mind |
  | the senses and the mind governed (11.37.135) | `cerebrum` | senseless: blind, deaf, unable to move or speak a spell | nothing: the magic does not sense for anyone |
  | the voice (11.37.176) | `lingua`, `arteria` | you cannot cast | nothing |
  | food ripened into strength (11.37.176, 200) | `gula`, `stomachus`, `intestinum` | your Vis no longer comes back | nothing: energy is not made from words |
  | the head turned to look about (11.37.177) | `cervix` | you cannot turn round | nothing |
  | the spleen hinders running (11.37.205) | `lien` | you run faster | — |

  Sight and hearing go with the eyes and ears. The magic does a part's work for 10 s at a time, at the power that work takes, so a spoken spell only buys seconds. A ward keeps doing it: `si cor meum frangatur, sanguis meus fluat` answers the moment the heart breaks, and again whenever the magic is about to run out. The HUD lists what your body goes without and what the magic is doing for it.

  Some parts never knit, whatever is spent: a membrane (11.37.208) and a cut sinew (11.37.218). Healing leaves them broken and says so. From then on, only a ward can do their work.

  A spell reaches straight to the part. A thing used as the means must break through skin, flesh and bone first.

## Nothing becomes a new sprite

When something breaks, it falls apart into the pieces it was already drawn from:
- The dead fall as a ragdoll of the same head, torso and limbs, and a severed limb falls on its own.
- Doors break into planks, hinges and a bolt.
- Tiles break into their four quarters. Walk over them to pick them up.
- Trees fall as their own sections.

## Peer to peer

When hosting (or practising), set **Energy each player starts with** (kJ, default 30). The host's number is sent to the guest on joining, so both duel on the same store.

[`src/net.js`](src/net.js): WebRTC data channels via [PeerJS](https://peerjs.com). The host's browser is the hub. Guests connect directly to it and it relays their messages. The public PeerJS broker only introduces peers, and there is no game server. The world is generated from a shared seed, so only edits travel. Each player's client is authoritative for its own body, and the host simulates fire, sand and the practice effigy. There is no anti-cheat: play with friends.

## Run / rebuild locally

```sh
python3 -m http.server 8000          # then open http://localhost:8000
# re-download and rebuild Pliny's text (optional, already committed):
curl -L -o /tmp/nh.xml https://raw.githubusercontent.com/PerseusDL/canonical-latinLit/master/data/phi0978/phi001/phi0978.phi001.perseus-lat2.xml
python3 -I tools/extract_pliny.py /tmp/nh.xml data/pliny
node tools/build_codex.mjs           # after editing the lexicon or compositions
```

No build step: plain ES modules served as static files (GitHub Pages).

## Controls

<kbd>A</kbd>/<kbd>D</kbd> walk · <kbd>W</kbd>/<kbd>Space</kbd> jump/swim · <kbd>Enter</kbd> speak · mouse aims · hold left-click to dig · right-click to place · <kbd>1</kbd>–<kbd>6</kbd> blocks · <kbd>F2</kbd> Codex

## Credits

Latin text: C. Plinius Secundus, *Naturalis Historia*, ed. K. F. T. Mayhoff (Leipzig: Teubner, 1906). TEI encoding by the Perseus Digital Library, Tufts University / Universität Leipzig, licensed CC BY-SA. The derived plain text in `data/pliny/` is shared under the same licence.

Definitions: Charlton T. Lewis and Charles Short, *A Latin Dictionary* (Oxford: Clarendon Press, 1879). TEI encoding by the Perseus Digital Library (PerseusDL/lexica), licensed CC BY-SA 4.0. The extract in `data/lexicon.ls.json` (Latin comparisons, opposites, Pliny quotations, first English sense) and the meanings derived from it in `data/lexicon.wide.json` are shared under the same licence. The magic system is inspired by Christopher Paolini's *Inheritance* cycle. This is an original fan-made game with no affiliation.
