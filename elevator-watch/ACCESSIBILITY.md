# Elevator Watch accessibility statement

## Target

WCAG 2.2 Level AA. Disabled riders and advocates are the primary users.

## How it's tested

- **Automated, on every change:** before a change goes live, axe-core checks the page against WCAG 2.2 A and AA rules at phone (375px) and desktop (1280px) widths. Any failure is flagged on the pull request. [See the latest results](https://github.com/meyeringn/uplift-transit/actions/workflows/accessibility.yml).
- **Unit tests** (`node --test elevator-watch/tests/*.test.js`) check that every English string has a Spanish one, and that copy uses identity-first language.
- **By hand:** keyboard only, 375px and 1280px wide, 200% zoom, and in Spanish.

Automated tools catch only some barriers. Disabled people still need to test.

## What's built in

- A skip link, one `h1`, headings in order, and a `lang` attribute that switches with the language button.
- The counts by line and station are real tables with the number written out. The small doors under each one are a picture of that number, hidden from screen readers.
- The day-by-day chart is a labelled image. Every outage in it is also in the "Every outage logged" table.
- Tally marks repeat the number of days written above them, and are hidden from screen readers.
- "Out now" is a word with a stop-sign shape, never colour alone.
- Every text colour pair is computed at 4.5:1 or better (listed at the top of `styles.css`). UI borders are 3:1 or better.
- Visible focus, 44px controls, and a print style. Nothing on the page moves by itself. Menu links scroll smoothly unless your device asks for reduced motion.
- The loading and status line is a `role="status"` live region.

## Known issues

| Issue | Workaround |
| --- | --- |
| On phones, the "Every outage logged" table scrolls sideways. | The table is a labelled, keyboard-focusable scroll region. Use the line filter to shorten it. |
| Station, line and elevator names come from SEPTA's feed in English. | The rest of the page is in Spanish when Spanish is selected. |
| The Spanish text has not yet had a native-speaker review. | Report anything unclear (below). |

## Report a barrier

Open an issue with the **Access barrier** form in this repository, or email meyeringn@gmail.com with "Elevator Watch" in the subject.
