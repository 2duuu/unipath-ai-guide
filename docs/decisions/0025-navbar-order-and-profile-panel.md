# 0025: Order of the header and the profile panel

Status: accepted. Task NAV-1. The owner decided on 2026-12-25, with a mockup: one header for everyone, the reminders inside the profile, and the order below.
It replaces the place and the name of the bell in [0022](0022-reminders-and-google-calendar.md). Everything else there about reminders stays:
which dates need attention, the count, the texts, the choice "Remind me", saving, loading and sign-out. Documents with a due date count as dates there, as [0024](0024-document-checklist.md) says for the bell.

## The header

- The five links in the middle are the same, in the same order, signed in or not: Home, How the AI works, Packages, Universities, Contact.
- On the right, from left to right (also the order of the keyboard):
  - signed in: **Start quiz, language, package, profile**;
  - signed out: **Start quiz, language, Log in**.
- The package button and its menu stay as they are. There is no separate bell and no other link to the account.
- Colours, text sizes and shapes stay as they are. The profile keeps the icon and the username.
- Start quiz, Log in and the entries of the mobile menu are one stop for the keyboard each: a link, with no button inside it.
- The language switcher is exactly as high as the buttons beside it and lines up with them, in the wide header and in the mobile menu (as high as "Start quiz" there). Its two buttons fill it, inside its border. (Owner, 2026-12-25.)
- No label in the header wraps, and nothing is cut off or makes the page scroll sideways, at any width from 320 px, in both languages.
  Where the row does not fit, the mobile menu takes its place: below 1024 px signed out, below 1280 px signed in.

## The profile

For every signed-in student, on every page. It is visible without opening the mobile menu, on desktop and on phones, where it has only the icon.

- It is a button that opens a panel. With reminders (`can_edit` in 0021, entries loaded) it shows the number of dates that need attention, if there is one.
- Its name is "My profile: {username}. Reminders: 3 dates", with the words of 0022 after the full stop. Without reminders it is "My profile: {username}".
- The panel has, in this order:
  - with reminders: everything in the panel of 0022, unchanged;
  - without them (no such package, not loaded yet, or loading failed): only the link "My applications". It says nothing about reminders and shows no error;
  - last, always: the link "My profile" to `/account`.
- When it is known that the package does not include it, the link "My applications" has a lock and the package's name, as in the menu of services: its accessible name is
  "My applications. Included in Prepare to Apply" (0026). The link at the side of `/account` is the same, and also moves focus to the page's heading. Until the entries have loaded, or if that failed, there is no lock.
- Both links close the panel, and the mobile menu if it is open. After "My applications" focus goes to that page's heading, as in 0022. Escape closes the panel and focus returns to the button.
- The panel is named "Reminders" with reminders and "My profile" without.
- At sign-out the button, the panel and what they showed are gone.

## The mobile menu

- First the five links, then, signed in: Start quiz, language, package, the services (0026); signed out: Start quiz, language, Log in.
- "My account" is not in it any more: the profile is beside the menu button.
- The entries do not touch each other. Every link closes the menu.
- Opening the menu does not hide the profile.

## Texts

| English | Romanian |
| --- | --- |
| My profile | Profilul meu |
| My profile: {username} | Profilul meu: {username} |

Log out stays on the account page.
