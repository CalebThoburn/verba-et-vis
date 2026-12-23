# Canon debt

These places in the code still give meaning to particular words, against the canon in `CLAUDE.md`.
Do not add to this list. When you remove one, delete its line.

## Meaning that should come from definitions

- **src/defs.js `actOf`.** It has combination rules on basic words: `moueo` with object `anima` + *ex* → kill; `claustrum` + *retrō* → open; `aer` + *celeriter* → blow; `res` + *celeriter* + *ad* → strike; `pars … corporis` → heal.
  - These are rules about basic words, so they may stay in code only if each is stated in the primitive text the player reads (`primitiva` in data/definitiones.src.json).
  - Move each rule's text there, or derive it from the definitions.
- **src/latin.js word sets.** `NEG_FRAME`, `FEAR`, `SUBJ_FRAME`, `SUBORD` and `SERIES_JOIN` list verbs and conjunctions by lemma.
  - For the conjunctions this is grammar, which is fine.
  - For the verbs (*dēsinō*, *vetō*, *timeō* …) it should come from a definition shape, e.g. "a verb defined as *nōn … facere*".
- **src/latin.js basic adjectives.** `calidus` → heat, `frigidus` → cool and `plenus` → fill are keyed by lemma. They are basic words with rules stated in `primitiva`, so the canon allows this. It would be better still if the build read the act from the primitive text.
- **src/target.js `COLOR`.** Colours keyed by material (terra brown, herba green …). Colours should come from `D.color`, the colour word in each definition. Several definitions still lack a colour word.
- **src/target.js `WOOD_SUBS`** and **src/magic.js `WOOD_F`.** The layers of a tree (Plin. 16.38.181–182) are a list of lemmas with fractions.
  - The fractions are world data, which is fine.
  - Which layers exist, and their order, should come from the definitions (cortex, alburnum, …) or from compositions.src.json.
- **src/magic.js `SRC_TILE` and `KG`.** Which tiles a material can be taken from, and default masses keyed by `thing:arbor`, `material:linum` …. Move them to compositions.src.json (world data) so that no code names words.
- **src/defs.js.** Building a verb's act checks `['umor', 'aqua']` for drinking (*bibere*) and flowing (*sicut aqua*), and `umidus`/`aqua` as qualities. These should read the noun's state of matter (liquid) instead.
- **src/debris.js `SEG_NAMES`.** Names of body parts for the pieces of a broken body. This should come from compositions.src.json.
- **src/main.js.** `'aqua'` is the fallback stuff for a body's held water when nothing recorded what went in.
- **src/wards.js: what a ward watches for, outside motion verbs.** Motion verbs (definition "X movērī" or "sē … movēre") are now judged clause by clause from their definitions (`motionOf` / `motionValue`). Everything else still goes through hand-made *kinds*:
  - `KINDS`: about 540 verbs with no definition are watched through English regexes on their glosses (`watch`, set by tools/assign_meanings.mjs). The player never sees those glosses as definitions.
  - `HAND_KIND` is a table keyed by lemma, used for verbs that have no definition, or whose act maps to nothing.
  - `SELF_KIND`, `FIXED_KIND`, `OBJ_KIND` and `kindValue` map a definition's first act to a hand-written test. Only the act is read; the rest of the definition is not. Affected verbs:
    - *dormīre* ("nōn sentīre et nōn movērī") is watched as stunned;
    - *vidēre*, *audīre*, *loquī* and *spīrāre* use hand-written tests;
    - *ferīre* is watched as "was hit";
    - *crēscere* ("magis magnum fierī") is wrongly watched as "go".
  - `OUTER` is a list of body-part lemmas that count as the outside of a body when touched.
  - The fix: judge every defined verb's definition as the motion verbs now are (*sentīre*, *facere*, *mūtārī*, *esse* … as basic words with stated rules), and define the undefined verbs.
- **src/wards.js motion rules.** Not yet read from a definition:
  - *in aliam partem* (turning), *circā*, *inter*, *suprā*, *trāns*;
  - *per* anything that is not a gas.
  In these cases only the motion itself is checked.
- **Comparisons as a predicate** map a measure to an existing act (mass → grow / break). Nothing shrinks a thing yet.
- **Becoming a plant.** By their definitions plants have an *anima* (*arbor*: "rēs vīva"; *vīvus*: "quī animam habet"). So by the rule for becoming, a person made into a tree should live on as the tree. But the magic cannot yet make a living tree: it makes a log. Until it can, becoming a plant unmakes the person.
- **Bodies of other kinds.** Only kinds in compositions.src.json `animalia` that also have a definition can be given to a person; at present that is *canis* and *homo*.

## Removed (2026-12-14)

- Testing a definition's verbs by hand-wired cases. Every deed is now recorded (who did what verb to whom), and any verb is tested against that record by its definition chain (target.js `didTo`, `verbDone`).
- Assuming a second sex. *mās* is defined ("animal quod testēs habet"), male bodies have testes (world data), and a made person's sex is only what its definition says it has.

- *mūtāre* / *esse* "unmake and make, by bond energy (a game rule)". Now a transformation conserves mass and costs what the change costs (compositions `constat`, `elementa`).

- Timed deaths that a part's own breaking caused (lung, liver, gall bladder, meninx, knee, throat) where the body does not die that way. Breath is now a store read from the definitions (`D.store`).

- Every place that treated *aqua* as the only liquid. These now go by the one rule of *ūmidus*, for every liquid:
  - world.js `isWater`;
  - the swimming, digging, building, fire and path checks in main.js;
  - wards.js breathing, swimming, sinking and wetness;
  - senses.js touch;
  - the target.js "flows" state;
  - drinking's default source;
  - the sprites.js and vector.js drawing of water.

- Every check for `sanguis` / `vena` in magic.js, main.js, body.js and target.js. Now:
  - the body's fluid is the part its composition marks `fluid`;
  - death comes from `D.vita` (the definition's *dīmidiō … mōtō animal moritur*);
  - colour comes from `D.color` (*ruber* in its definition);
  - liquid or gas comes from `D.status`;
  - a part being a "way" comes from `D.channel` (*per quam … movētur*);
  - density comes from world materials.
- The `capillus` colour hack in target.js.
- `ELEMENT_STATE` and the quality states (`durus` / `umidus`) are now read from the primitive texts.
- `ūmor`'s special line in the build.
- Flowing a whole tree girdled it (a non-definitional reading of *fluere*).
