# Draw Steel site: rules and character maintenance
Generated: 2026-12-05 18:08 CET

## Sources

- User requests and the Draw Steel conversation pasted into this session. The original shared conversation was not readable through its public link; the pasted text supplied the context.
- Local files reviewed: `index.html`, `characters.html`, `styles.css`, and the four PNG files in `images/`.
- Rules references: [Heroes](https://steelcompendium.io/v2/Read/heroes/), [kits](https://steelcompendium.io/v2/Read/heroes/kits/), [perks](https://steelcompendium.io/v2/Read/heroes/perks/), and [Beastheart](https://steelcompendium.io/v2/Browse/class/beastheart/).
- Character creator investigation: [Forge Steel](https://forgesteel.net/), its [source repository](https://github.com/andyaiken/forgesteel), and the user's local checkout at `/home/chalda/my-testing/forgesteel/`.
- Git history: `c9acaae` (site update), `fec548f` (merge remote master), `330d36b` (resource readability), and `ddb48c1` (internal link correction).

## Purpose and current state

This is a personal learning reference for Draw Steel: reminders that help the user understand and remember the rules, with concrete examples and links to complete definitions. Keep explanations approachable for someone still learning the system. The user particularly benefits from distinctions between similar terms and from examples of how a rule plays out at the table.

The site is at <https://chalda.cz/drawsteel/>. The repository is `ochaloup/ochaloup.github.io`, remote `origin`, branch `master`.

The local repository root is `/home/chalda/presentations/ochaloup.github.io`; this site's folder is `/home/chalda/presentations/ochaloup.github.io/drawsteel`. Other folders contain unrelated projects. Keep new work scoped to this site unless requested otherwise.

The implementation is static HTML and CSS. There is no JavaScript, dependency installation, package build, or generated content pipeline. Edit the HTML and stylesheet directly. Some HTML lines are long: inspect the relevant section rather than dumping entire files.

## Files and navigation

| File | Purpose |
| --- | --- |
| `index.html` | Main rules reference, grouped contents, class information, kits, and perks. |
| `characters.html` | Illustrated character-build recipes with relevant rules and example turns. |
| `styles.css` | Shared visual design and responsive layouts for both pages. |
| `images/` | Existing character artwork; use the local assets. |
| This document | Continuation context; update when conventions or structure change. |

Main page section IDs, in document order:

`rolls`, `characteristics`, `turn`, `potency`, `ancestries`, `resources`, `classes`, `kits`, `perks`, `stamina`.

The header's `.contents-grid` groups links under “At the table”, “Build a hero”, and “Choose & track”. There is also top navigation between the reference and character pages. Relevant class cards link to character examples.

The kits section contains all 21 standard Heroes kits, with short descriptions and expandable bonuses. The perks section contains all 47 Heroes perks, grouped into six expandable categories. These counts describe the current scope; revisit them if new source material is added.

## User preferences to preserve

- Keep the dark fantasy background, cream text, gold headings, and restrained red/gold borders. Both pages must continue using the same stylesheet.
- Keep kit and perk descriptions short and easy to scan. Use expandable details for longer explanations rather than making every entry lengthy.
- Link meaningful rule names to specific Compendium definitions. Verify the destination and any section anchor; do not guess URL slugs or anchors.
- Links retain their surrounding text color and have no persistent blue styling or underline. Hover/focus changes color; preserve pointer cursors and visible keyboard focus.
- **External links open in a new tab:** use `target="_blank" rel="noopener noreferrer"`.
- **Internal links open normally in the current tab:** relative page links, `#section` links, and links within `chalda.cz` must not use `target="_blank"`. This includes the skip link and table of contents. The earlier request for every link to open a new tab was explicitly corrected.
- Resource cards must remain readable: three columns above 900px, two at 601–900px, one at 600px and below. `.resource-meta` places each label above its full-width description. Do not restore the cramped four-column layout with side-by-side labels and descriptions.
- Preserve the resource explanations' explicit ownership, gain, spending, and reset labels. Victories include the one-Victory-to-one-XP conversion reminder.
- Do not add generic Forge Steel buttons. They were removed because they did not load the character's choices. Reconsider only if an actual portable pre-filled character workflow is verified and requested.

## Existing character cards

Cards use `.build-card`, `.build-banner`, `.build-body`, `.stats`, native `<details>`, and `.callout`. The desktop grid has two columns; it becomes one below 760px.

| Card ID | Concept and principal choices | Header artwork in `images/` |
| --- | --- | --- |
| `woodland` | Cheerful Wode Elf Beastheart, Guardian, Warden, Ranger kit; fantasy squirrel using panther statistics. | `Painterly Elf Archer and Spectral Wolf.png` |
| `will` | Will Treaty / Ranger's Apprentice inspiration: Human Shadow, Caustic Alchemy, Warden, Ranger kit; Tug is a normal horse. | `Young Ranger Overlooking the Valley.png` |
| `gimli` | Gimli inspiration: Dwarf Fury, Berserker, Soldier, Mountain kit, heavy axe. | `Dwarven Guardian of the Mountain Pass.png` |
| `wizard` | Traditional wizard inspiration: Human Fire Elementalist, Mage's Apprentice, no kit; two signatures and 3-/5-Essence choices. | `Emberbound Wizard of the Ruined Cliffs.png` |

Artwork is an actual `<img>` in the banner, with meaningful alt text, intrinsic dimensions, and a shaded overlay behind the title. Keep faces and main subjects visible when adjusting cropping. Existing image filenames contain spaces; HTML image URLs are percent-encoded. The bottom two images are lazy-loaded.

The cards are suggested level-one recipes, **not completed importable character sheets**. Some culture, language, ancestry, career, and personal choices remain for the player. Keep that distinction honest.

Distinguish rules from optional interpretations:

- A tiny shoulder squirrel that changes size is a Director-approved customization, not a standard Beastheart feature.
- Beastheart is a master class. Its companion shares an action economy with the hero; spending Ferocity builds a separate Rampage total.
- Shadow as Will requires some reflavoring and becomes more supernatural at higher levels. Do not present it as a strictly nonmagical class.
- Elementalist has permanent abilities and Essence rather than a D&D prepared spell list and spell slots.
- Narrative animals, Familiar, Faithful Friend, and a Beastheart companion are different things; do not conflate their mechanics.

## Adding or correcting rules

1. Read the relevant existing section and current Compendium text. Earlier conversational explanations are context, not authoritative rules. Check precise action costs, triggers, ranges, resource gains, durations, and restrictions.
2. Add a concise explanation of what the rule does and when it applies. For confusing rules, include one small numerical or turn-based example.
3. Link the rule name to the verified Compendium page or anchor. Keep internal/external link behavior as specified above.
4. Reuse `.card`, `.callout`, `.reference-list`, or native `<details>` as appropriate. Wrap wide tables in `.scroll`.
5. If adding a main section, give it a stable unique ID and add its entry to the grouped contents. Preserve existing IDs because other pages link to them.
6. Update source/check dates when rule content is actually reverified. Do not imply that every old rule has been freshly audited when only one section changed.

## Adding a character

1. Start with the desired appearance, personality, and play style; then choose mechanically appropriate ancestry, class/subclass, career, kit or class alternative, and level-one abilities.
2. Copy an existing card's structure and assign a unique stable ID. Include a short concept, choices, characteristic scores, starting abilities, relevant rule reminders, an example turn, and any Director-approved customization.
3. Verify characteristic arrays, skill/perk eligibility, ability costs, and whether the class actually receives a kit. Avoid adding kit bonuses twice to a printed kit signature.
4. Add artwork with alt text and responsive cropping. Reuse supplied images when suitable; request/generate new art only when needed for the task.
5. Add a character-page navigation link and links from appropriate class cards on `index.html`. These are internal links and stay in the current tab.

## Verification and Git workflow

Before editing, inspect `git status --short --branch`; preserve any existing user changes. The parent repository contains unrelated projects, so stage explicit paths instead of everything.

For content/layout changes:

- Parse both pages as HTML; check unique IDs and local link/image destinations.
- Verify new external destinations and anchors against actual source pages.
- Confirm external links have `_blank` plus `noopener noreferrer`, and internal links have no new-tab target.
- Check representative desktop and mobile layouts, especially long resource descriptions, card headers, expandable lists, and wide tables. Use existing browser tooling when available. Headless Firefox worked in this session with an existing temporary profile directory, but required execution outside the sandbox.
- `git diff --check` should pass. There is no application build or automated test suite to run for this static site.

When the user requests publication to GitHub, commit the specific site changes and push to `origin master`. If the remote has advanced, fetch and merge while preserving both remote updates and local site work. Do not force-push. Resolve and verify any real conflicts before pushing.

The site work, artwork, layout fix, and link correction were pushed through commit `ddb48c1` before this handoff. A successful Git push confirms repository publication, not that GitHub Pages has finished deploying. Report deployment completion only if it is separately verified.

No additional rule or character expansion was requested at the time this note was written; this file is the starting context for the next task.
