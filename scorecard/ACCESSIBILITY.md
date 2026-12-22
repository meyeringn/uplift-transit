# On the Record accessibility statement

## Target

WCAG 2.2 Level AA. Disabled riders and advocates are the primary users.

## How it's tested

- **Automated, on every change:** axe-core checks the page against WCAG 2.2 A and AA rules at 375px and 1280px before a change goes live. [See the latest results](https://github.com/meyeringn/uplift-transit/actions/workflows/accessibility.yml).
- **Unit tests** check every text colour pair, that every English string has a Spanish one, and that copy uses identity-first language.

Automated tools catch only some barriers. Disabled people still need to test.

## What's built in

- A skip link, one `h1`, headings in order, and a `lang` attribute that switches with the language button.
- Every number in the scoreboard is written out. The row of cells beside it is a picture of the same number, hidden from screen readers, and the overlap it shows is also in a sentence below.
- Caught or missed is a filled or hollow cell, never colour alone.
- Tables have three columns or fewer, so nothing scrolls sideways at 375px.
- Visible focus and controls at least 44px tall. Nothing moves by itself.

## Known issues

| Issue | Workaround |
| --- | --- |
| Station names and machine locations come from the MTA in English. | The rest of the page is in Spanish when Spanish is selected. |
| The Spanish text has not yet had a native-speaker review. | Report anything unclear (below). |
| The list for one month can run to 70 rows. | Use the filter to show only elevators or only escalators. |

## Report a barrier

Open an issue with the **Access barrier** form in this repository, or email meyeringn@gmail.com with "On the Record" in the subject.
