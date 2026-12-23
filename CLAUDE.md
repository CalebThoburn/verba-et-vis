# Verba et Vis: the canon (read before every change)

**ALL OF A WORD'S MEANING IN THE COMPUTER COMES FROM THE DEFINITION THE PLAYER SEES, and from the meanings of
the words that definition uses, down to the basic (primitive) words, whose rules are stated to the player.**

Before committing any change, check it against these rules:

1. **No code may test for a particular word** (`if (lemma === 'sanguis')`, a table keyed by lemma, a word list) to
   give it behaviour, colour, density, a death rule, or a role. If a word needs a behaviour, either:
   - write it into that word's definition, in Latin, so the build derives it (tools/build_definitions.mjs), or
   - make the word a basic word in `primitiva`, with the rule stated in the text the player reads.
2. **A rule must hold for every word whose definition has the same shape.** Examples:
   - "a verb whose definition acts on *sē* moves its doer";
   - "a liquid's colour is the colour word in its definition";
   - "a stuff whose definition says the animal dies when a fraction of it leaves the body kills at that fraction".
3. **World data is not meaning.** Data such as compositions.src.json (what a body is made of, masses, densities) describes the world. It may name parts, but it must never decide what a *word* does.
4. **Ties.** The subject is broken by nearness to the player; the object by nearness to the subject.
5. **The parser tries every reading** (case, meaning, attachment). It punishes only if none is valid, and it uses a valid one if there is one.
   - "Valid" includes the world: when grammar allows more than one reading (*ā/ab* with a passive verb, as doer or as source), the parser keeps them all (`intent.readings`).
   - The magic does the first one that can happen (magic.js `castSpell`).
   - A reading with two finite verbs and no conjunction is not valid ("sum canis" is never "I am, you sing"). *Esse* counts as one of them.
   - A reading the magic cannot do, because a word in it has no definition, is used only if no other reading is valid.
   - Whether a verb takes an object is read from its definition:
     - it takes one if the definition has a place for another thing ("aliquid", "alicuius", "ab aliquō"), anywhere except as the one a passive definition is said of ("fluere: sīcut aqua movērī" takes none);
     - a definition that names its object outright ("morī: animam … mittere") takes only an object of that kind.
   - With *sum* / *es* / *fīam* and one nominative, the subject is the verb's own person, and the nominative is what it is ("sum canis": I am a dog).
6. **Every stem vowel is quantity-checked.** A wrong macron is punished.
7. **Spells never fail.** What must be done first is done and charged. Only bad Latin, unknown words, absent names and abstractions fail.
8. **"To" and "away from" are measured by range** (target.js `NEAR_M`, from the thing's edge).
   - Moving *to* a thing is done only within its range; moving *away from* it only outside its range.
   - What is already there is not moved.
   - A part joined to the thing it must leave can never leave that thing's range, so the joint is torn first. The same holds for *ex-* / *ab-* verbs with no source named: their source is what holds the thing.
9. **A noun is what its definition says it is** (target.js `kindOf`). A noun the world finds directly (`D.world`: homo, lapis …) is that. Any other must satisfy its definition and its kinds', down to such a noun:
   - each quality (by what it measures: `D.measure`);
   - each clause: having (*esse apud*) and being in (*esse in*) are states the world shows; every other verb is tested against the record of deeds (main.js `history`: who did which verb to whom, for every spell that happened, everything made, every blow).
   - A deed of a verb is a deed of every verb its definition is made of (*dūcere* is a *movēre*). A verb defined by another and nothing more is that verb (*regere*: "aliquid dūcere").
   A clause the world cannot test is not held against a thing. One naming a kind the world finds, where none will do, is.
10. **The genitive** (target.js `possLevel`) is tried in order:
    - (1) held, holding, in, or containing; or come from it (torn from it, made by it);
    - (2) else, the owner filling one of the other nouns' places in the head noun's definition ("rēx Carthāginis": the rēx whose cīvitās is Carthage; "pater puerī": the vir who made the puer).
11. **Comparisons** compare what the adjective measures (`D.measure`, from the basic adjectives' rules: mass, heat, height, nearness, number).
12. **Pliny grounds the vocabulary.** Definitions are Latin of basic words, with a Pliny citation where possible.

Known old exceptions still to remove are listed in `CANON-DEBT.md`. Do not add to them; remove them when you can.
