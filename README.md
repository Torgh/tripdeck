<h1><img src="public/icon.svg" alt="" width="44" height="44" align="top"> TripDeck <a href="https://github.com/sponsors/Torgh"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/sponsor-dark.svg"><img src="docs/sponsor.svg" alt="Sponsor TripDeck" width="96" height="28" align="right"></picture></a></h1>

**See your whole trip at once – and plan it together with Claude or ChatGPT.** Every day is a column, every place a card, and the map keeps up as you drag them around. TripDeck works out the travel times, tells you when a plan won't work, and comes along on your phone, offline.

[Quick start](#quick-start) · [Plan with Claude or ChatGPT](#plan-with-claude-or-chatgpt) · [With DiveDeck](#better-together-with-divedeck) · [On your phone](#on-your-phone) · [**Manual (wiki)**](https://github.com/Torgh/tripdeck/wiki)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot.png" alt="A trip on the board: the list of days, two days side by side, a picked card and the map with the routes of both days">
</picture>

Free and open source, runs on your own computer, and needs no account and no API keys. In English, Polish and Spanish.

## Why TripDeck

- **It checks the plan for you.** Arriving late for a booking, a museum closed on that day, a night without a bed, a flight too soon after a dive: TripDeck says so, often with a fix one click away.
- **It knows how you get there.** Travel times between all stops by car, on foot, by bike or scooter, and by public transport with the actual lines when you add a Google Maps key. Flights know where they land and what the clocks do on the way.
- **It keeps the bookings together.** Stays, rentals, tickets and vouchers sit on their day, with their numbers, prices and status, and one list shows what is still to book, confirm or apply for.
- **It gets you out of the door.** Your own to-dos with a last day, the last two weeks day by day, and a packing list that knows when your bag is too heavy for the next flight.
- **It has a plan B.** When the forecast spoils a day, it offers a better day to swap with, or an idea nearby.
- **It lets you split up.** One goes diving, the other to the market: each has their own times and route that day, and TripDeck checks that you all make it to where you meet again.
- **It knows what the trip costs.** Prices in any currency, paid and still to pay, what you spend on the way, and who owes whom at the end.
- **It works before you have dates.** Collect ideas, sketch the route, compare the climate month by month, and set the dates later.
- **It teams up with your dive log.** Going diving? [DiveDeck](#better-together-with-divedeck), its sister app, checks every planned dive against the dives you have done.
- **Your trips stay yours.** They are plain files on this computer, in your OneDrive or on your Google Drive.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/todo.png" alt="To sort out: warnings about the plan, a form to apply for, and bookings to confirm or make"></td>
    <td width="50%" valign="top"><img src="docs/budget.png" alt="The budget: the total against the limit, costs by kind and by day, what was spent on the way and who owes whom"></td>
  </tr>
  <tr>
    <td align="center"><em>What still needs your attention</em></td>
    <td align="center"><em>What it costs and who owes whom</em></td>
  </tr>
</table>

## Quick start

You need [Bun](https://bun.sh) (the web app also runs on Node.js 20.9+).

```bash
git clone https://github.com/Torgh/tripdeck.git
cd tripdeck
bun install
bun run dev          # http://localhost:3000, only on this computer
```

Open http://localhost:3000 and click the demo trip (**Try ›**): a week on Malta and Gozo with every kind of card, and three deliberate mistakes for TripDeck to find. Everything else is set up in the app under **⚙ Settings**; there is no configuration file to edit.

## Plan with Claude or ChatGPT

Connect TripDeck to Claude (Claude Code or Desktop) or ChatGPT (Codex) and ask in plain language. It works with **your own subscription, no API key needed**, and the cards appear on the board within seconds:

> *“Plan day 3 around Gozo, with a swim before lunch.”*<br>
> *“Find my Booking.com confirmations in Gmail and add them.”*<br>
> *“Check the entry requirements for my trip.”*

```bash
# Claude Code
claude mcp add --scope user tripdeck -- ~/.bun/bin/bun /path/to/tripdeck/mcp/server.ts

# Codex CLI
codex mcp add tripdeck -- ~/.bun/bin/bun /path/to/tripdeck/mcp/server.ts
```

*Settings* shows these commands with the right paths for your computer. Reading your mail needs a mail connector, such as Gmail, in Claude. All the tools: [Claude and ChatGPT](https://github.com/Torgh/tripdeck/wiki/Claude-and-ChatGPT).

## Better together with DiveDeck

TripDeck has a sister app for divers: [**DiveDeck**](https://github.com/Torgh/divedeck), a dive log with an AI companion. Each is a complete app of its own, and neither needs the other. Connect both to the same Claude or ChatGPT, and they work as a team:

| | TripDeck | DiveDeck |
|---|---|---|
| **On its own** | Plans the whole trip: days, routes, bookings, budget. Dive cards hold the site, depth and gas, with warnings about flying or going up a mountain too soon after a dive. | Knows you as a diver: your dive log, gas use, gear and lead, and how your diving is changing. |
| **Together** | Gives DiveDeck the planned dives and the flights. | Checks each dive against your own log, and sends back a verdict: *Prepared*, or *Check prep* with what to sort out. |

> *“Get me ready for the dives in Dahab.”*

One question, and the verdicts are on your TripDeck board, on the phone too. On the same computer the two can also exchange the plan, to-dos and logged dives by themselves; you switch that on in TripDeck's settings. How it works: [Working with DiveDeck](https://github.com/Torgh/tripdeck/wiki/Working-with-DiveDeck).

## On your phone

The Android app shows today's plan with the next stop on top, and *Navigate* and the voucher one tap away. It works without internet, reminds you when to leave, takes expenses and journal notes, and can stay in sync with the computer through Google Drive. An emergency card keeps the numbers to call, your insurance and tonight's address for a driver at hand; medicines, allergies and your relatives' contact stay on the phone only.

It does not need the computer or an account: plan a trip on the phone, and back up all your trips, with their vouchers and photos, to one file that brings them back on a new phone. What stays on the phone only is not in it.

![TripDeck on the phone: today with the next card and its Navigate button, the next day with its map in dark mode, the emergency card, and the settings with the backup](docs/phone.png)

**[Download the APK](https://github.com/Torgh/tripdeck/releases/latest)** from the latest release, open it on a phone with Android 8.0 or newer, and allow the installation when Android asks. It trades trips with the computer as files. Sync through Google Drive needs a Google project and a build of your own: [Phone app](https://github.com/Torgh/tripdeck/wiki/Phone-app) explains how.

## Manual

| | |
|---|---|
| **Using it** | [Planning a trip](https://github.com/Torgh/tripdeck/wiki/Planning-a-trip) · [Getting around](https://github.com/Torgh/tripdeck/wiki/Getting-around) · [Days and bookings](https://github.com/Torgh/tripdeck/wiki/Days-and-bookings) · [Budget and expenses](https://github.com/Torgh/tripdeck/wiki/Budget-and-expenses) · [On the road](https://github.com/Torgh/tripdeck/wiki/On-the-road) · [Diving](https://github.com/Torgh/tripdeck/wiki/Diving) · [Working with DiveDeck](https://github.com/Torgh/tripdeck/wiki/Working-with-DiveDeck) |
| **Setting it up** | [Claude and ChatGPT](https://github.com/Torgh/tripdeck/wiki/Claude-and-ChatGPT) · [Storage and export](https://github.com/Torgh/tripdeck/wiki/Storage-and-export) · [Google Maps and AI keys](https://github.com/Torgh/tripdeck/wiki/Google-Maps-and-AI-keys) · [Phone app](https://github.com/Torgh/tripdeck/wiki/Phone-app) · [Appearance and languages](https://github.com/Torgh/tripdeck/wiki/Appearance-and-languages) |
| **Working on the code** | [Development](https://github.com/Torgh/tripdeck/wiki/Development): the code map, scripts and checks. `bun run check` runs the main checks a pull request must pass. How to report a bug or send a change: [Contributing](CONTRIBUTING.md). |

## Security model

TripDeck is a **personal, local app**:

- The server binds to `127.0.0.1`.
- Settings, tokens and trip endpoints only accept requests addressed to `localhost`, which defeats DNS rebinding.
- These endpoints require a JSON content type, which blocks cross-site form posts.
- The Google refresh token is stored in `~/.tripdeck/google-token.json` and can only reach files TripDeck created (its TripDeck folder). OneDrive needs no token: TripDeck writes to the synced folder on this PC.

Do not expose this app to the internet as-is. Found a vulnerability? [Report it privately](SECURITY.md).

## Disclaimer

The dive-safety checks follow DAN's published, conservative guidance. They are planning hints only and **not a substitute for your dive computer, your training or medical advice**. Place data comes from OpenStreetMap or Google and may be out of date, so check opening hours and prices before you go.

## Support TripDeck

TripDeck is free and open source. If it made a trip of yours easier, you can [sponsor its development](https://github.com/sponsors/Torgh). A star or a [bug report](https://github.com/Torgh/tripdeck/issues) helps too.

## License

Copyright © 2026 Krzysztof Liszankowski

TripDeck is free software: you can redistribute it and/or modify it under the terms of the
[GNU Affero General Public License](LICENSE) as published by the Free Software Foundation, either
version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even
the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General
Public License for more details.

If you run a modified version of TripDeck as a network service, the AGPL requires you to offer its
users the corresponding source code.
