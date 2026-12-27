<h1><img src="public/icon.svg" alt="" width="40" height="40" align="center"> TripDeck</h1>

**A trip planner for people who want to see the whole trip at once – and plan it together with Claude or ChatGPT.** The days are listed down the side and each place is a card: open one day, several side by side or a whole stretch, and drag cards between them or onto any day. TripDeck works out how you get from one stop to the next – including public transport lines and clock changes on flights – adds up what the trip costs, keeps a list of what is still to book or apply for (visas and arrival forms included), and flags dive-safety problems such as flying too soon after diving. An MCP server lets Claude (Claude Code / Desktop) or ChatGPT (Codex) work on the same plan using **your own subscription, no API key needed**, and an Android app takes the plan on the road, offline.

![The demo trip on the board: the list of days, today and the next day open side by side, a picked card and the map](docs/screenshot.png)

## Features

### Planning

- **Your trips, soonest first.** The home page lists every trip as a deck of cards: the trip under way or the next to start comes first, ended trips go last. Each has a picture – the TripDeck logo in a scene of its region, drawn by Claude (section 1), or just the logo until then – and shows how many days are left (or which day of the trip it is), the one under way or next in the logo's orange. *New trip* takes the first and last day or the number of days – fill in one and the other follows. For a trip to a city it suggests public transport as the usual way around. A trip deleted here can be brought back for 20 seconds with *Undo*.
- **Drag-and-drop planning.** The days are listed on the left: click one to open it, Ctrl-click to add more days (or take one away) and Shift-click to open every day up to the one clicked; the open days sit side by side, as many as fit. Reorder cards, drag them between the open days or onto any day in the list (or *Ideas*), and drag days in the list to move them. Works with mouse, touch and keyboard. Drag the divider between the board and the map to resize the map, or past its edge (or double-click it) to hide it; the list of days says more or less to fit the room the map leaves.
- **Today and the picked card.** During the trip, the board opens on today, which has a warm header and a *Today* badge. Clicking a card (or its pin) lights it up on a soft orange and enlarges its pin on the map.
- **Early plans, dates open.** Tick *Dates not decided yet* for a trip you are only starting to think about: it starts with just *Ideas* and a rough timing (“spring 2027, about 10 days”). Add days before there are dates – they are numbered, not dated – and set the dates in *Trip settings* once you know them (or open them again). *🗺️ Sketch the route* lays out the trip in broad strokes – Hanoi 3 → Ha Long Bay 2 → Hoi An 4 – each stop found on the map, with the number of days against the trip's and the ideas near each stop; *Save and make the days* adds the days and names each one after its stop (the name shows in the day's header, on the phone and in the printout). Claude can start and fill in such a trip through MCP, outline included. Until there are dates, opening days are not checked, and undated days don't ask for a bed. *Climate* (in the list under the days) shows the typical weather month by month in each region of the trip – average highs and lows and rainy days from ten years of [Open-Meteo](https://open-meteo.com/) observations (only the regions' coordinates are sent) – to help choose when to go; on a dated trip its months are highlighted.
- **Flexible trip dates.** Change the first or last day in *Trip settings* at any time. Moving the first day shifts the whole trip; a later last day adds empty days, an earlier one removes days from the end and moves their cards to *Ideas*.
- **Copy a trip.** *⋯ → Copy the trip* starts a new one from the same plan – places, days, times and notes – with its dates open and without booking numbers, payments, expenses or entry checks.
- **Finding places.** Suggestions appear as you type and stay within reach of the trip, nearby results first; for a flight, ferry or train they cover the whole world, and an airport is found by its code (WAW, HAN) or its name (“Fiumicino airport”). Picking another airport on a flight renames it too. Find a card already in the trip with the magnifier or Ctrl+K – by its name, address, notes or booking number. A Google Maps link pasted into the search works too. A card without a name takes it from the search or the route, and closing a form with something typed in it asks first.
- **Ideas for days with time to spare.** A day with nothing to do yet, or whose plan ends by early afternoon, lists the ideas within 30 km of where you are that day, nearest first – one click puts one on the day. The day of an early flight home gets none.
- **The weather on each coming day.** Up to 16 days ahead, a day shows its forecast from Open-Meteo – high and low, the chance of rain, and the waves on a day with a dive – and warns when heavy rain, a storm or a rough sea meets an outdoor plan. The last forecast stays readable offline for three days. Only the rounded position is sent.
- **Packing list.** *Packing list* under the days (on the phone in *⋯*) suggests what the plan calls for – a driving licence for a rental, a certification card for dives, a rain jacket for a wet month – next to what you add yourself. Tick things off on either device; it works offline.

### Getting around

- **Routes between stops.** Each leg is calculated, starting from the hotel you woke up in. You choose the mode per leg: car, walk, bike, public transport or scooter. Ferry, boat and flight legs take a manual duration. Every leg has a one-tap link to Google Maps directions, and every card with a place a *Navigate* button that opens directions to it in the leg's travel mode.
- **Public transport with its lines.** With Google Maps, a public-transport leg is planned for the date and time in your plan (the day's first appointment is planned backwards: be there by its start). The leg shows the lines as coloured chips – for example 🚆 ARL → 🚇 Sukhumvit Line → 🚇 Silom Line from Bangkok's airport – and opens to every ride with its departure time, stops and direction. The map draws the way in the colour of its day. When nothing runs at that hour (the last train has gone before a night flight) the leg says so. Timetables are only published a few weeks or months ahead; for a later trip TripDeck uses the same weekday and time in the coming week and says it's a typical week.
- **Flights, ferries and trains that know where they land.** Give a transport card an *Arrives at* place: the card's own place is the departure, its length is the journey in local clock times, and the next leg starts from the arrival – a taxi from the airport, not a drive from the city you flew out of. The map shows the arrival pin joined to the departure.
- **Time zones on the way.** Enter departure and arrival in local time, as printed on the ticket. TripDeck looks up both time zones (Google) and says when the clocks change and how long the journey really is – “🕐 Clocks go forward 4 h on arrival – the flight itself takes 6h 15m” – including easy-to-miss ones such as the hour between Mexico City and Cancún. Landing five hours or more from home adds a jet-lag note; an arrival time that can't add up is flagged. A flight without an arrival time shows “14:30–?” and asks for it.
- **Rentals: car, scooter, motorbike or bicycle.** A rental card sits on the pick-up day and holds the vehicle, the rental company, the order number and price, the pick-up place and time, the number of days, and the return time and place (when it goes back somewhere else). Like a stay, it then shows at the top of every day you have it, and the return day says, for example, “Return today by 17:00 at Gozo farmhouse”. Booking import recognises rental confirmations. When the trip's default way of getting around is a vehicle you rent (a scooter, say), legs use it only from the pick-up card until it goes back – before and after, they default to a car (taxi), so you don't ride a scooter from the airport you just landed at.

### Days and bookings

- **Day timeline.** Shows estimated arrival times and when to set off for a fixed time (a “leave by 11:40” label on the way there), warns when you would be late for a fixed-time booking, and flags places that are closed that day – with a fix one click away where there is one (start the day earlier, move the card to a day it is open). A stay's time is when you can check in, not an appointment: arriving later is fine, arriving before check-in gives a hint. A fixed time outside the opening hours is flagged too (unless you have a ticket for it), a time after midnight (“01:00” after dinner) counts as the end of the evening, and the day ends with the way back to where you sleep and when you get there. A stay longer than the trip, a night booked twice and a card that ends before it starts are flagged too.
- **Stays and nights.** A stay has nights, a check-in time and a check-out time. On the day you move on, the board shows the check-out time and says when the plan has you leaving later. The bottom of every day shows where you sleep that night (“Night 2 of 3”, check-in, check-out tomorrow), in the same colour on every night of that stay. A flight or boat counts as the night's bed only when it really travels through the night, and a night with no accommodation is flagged with a quick **+ Add stay**.
- **Meeting points.** A card can say where and when to turn up – the dive centre at 7:30 for a boat at 8:30, a hotel lobby for a tour. Travel times, late warnings, *Navigate* and a reminder before you leave go by it. A flight has you at the airport two hours before departure, or as long as its card says; the plan says when to leave for it – the evening before, if need be – and warns when too little time is left at the airport. After landing it leaves 45 minutes to get out of the airport, or as long as the card says.
- **Organised tours.** For a tour that picks you up (a boat trip, a day tour to Chichén Itzá), the card's place is the pick-up or meeting point – travel times go there – and *Places visited on the tour* lists where it goes. The map shows them as small pins joined by a dotted line from the pick-up, without counting them as legs; the card, the printable itinerary and the phone show “Pick-up: …” and the places in order. Claude fills in both when it adds a tour from a confirmation (MCP `tour_stops`).
- **One booking, several cards.** A three-day dive package or a two-museum pass sits on one card; the others say *part of* it and show its provider, number and status, and the price counts once.
- **Booking status and a to-do list.** Mark a booking *Confirmed* (green), *Waiting for confirmation* (amber) or *To book* (blue). The trip header's *To sort out* button counts them, with the warnings on the days' cards (late for a fixed time, closed that day, flying too soon after a dive): visas and arrival forms to apply for (earliest deadline first), the bookings still to make or confirm, booked ones whose booking number isn't on the card yet (it wasn't in the screenshot) and the nights with nowhere to sleep (nights in a row are one entry), each one click from its card, a new stay or the entry rules. *Booked* and *Confirmed* settle a booking right in the list, and a missing booking number can be typed in there. The status also shows on the card, in the printable itinerary and on the phone.
- **Card details.** The list icon on a card (or a double click) shows everything on it, to read: the time, the booking with its number to copy, the vouchers, the place, the whole notes. *Edit* is a button away and brings you back.
- **Vouchers and tickets.** Add the PDF or picture of a confirmation to its card, also while creating it (the ticket on the board opens it, or the card's details when there are several). The files are kept where your trips are: on this computer, in OneDrive or on Google Drive.
- **Entry & paperwork.** Ask Claude to “check the entry requirements for my trip” and it researches, on the web, what it takes to enter every country on the route with your passports – transit countries included: visa or visa-free stay, passport validity, arrival cards (such as Thailand's TDAC) and when to fill them in, a driving permit when you rent a car or scooter, customs rules that catch travellers out. It saves them on the trip: *Entry* in the list under the days shows for each country what needs nothing, what to do by a date, the warnings and what is good to know, the official sources and links (only to the sites it used as sources, so no look-alike visa agency), and a tick for each formality once it's done. Set the passports in the same dialog (one or more). When the passports, the dates or the countries in the plan change, it says the check is out of date. Entry rules change: confirm on the official sites before you go.

  ![Entry rules for the demo trip](docs/entry.png)

### Money

- **Budget.** Write a card's price as it appears on the confirmation – “€189”, “1 500 THB”, “300 zł” – and tick *Paid* once it is paid. What you spend on the way is part of the total and counts against the spending limit too. The trip header shows what the trip costs in one currency; click it (or *Budget* in the list under the days) and the budget breaks it down by day and by kind of card (stays, transport, food…), with what is paid and what is still to pay, against an optional spending limit. Prices in other currencies are converted at the European Central Bank's daily rates (from frankfurter.dev, no key needed); the last rates fetched are kept for offline use. A stay or rental counts on the day it starts, and cards in *Ideas* are listed but not counted. The printable itinerary, the phone app (its *Budget* button and each day's spend) and `get_trip` (MCP) show the totals too.
- **Paid on site, and cash.** *To pay on site* holds what is still paid at the place itself – a cenote's entrance, a park fee, a balance due on arrival – with *Cash only* when no card is taken. It counts as still to pay, and the budget lists the cash to bring per currency and day (also in the phone's day header and the printout).
- **Expenses and the trip in numbers.** Add what you spend on the way (meals, taxis, tickets) under *Budget → Spent during the trip* – on the phone with *+ → An expense*, where the amount is enough: today, the last currency and the last payer are filled in – or let Claude add it from receipts; an expense can be corrected later on either device; the budget shows spent against planned. *Summary* (in the list under the days) gives the trip in numbers: days and nights, places, dives, flights and ferries, kilometres flown, driven and sailed, countries and the highest point.
- **Who owes whom.** Name the travellers in the budget, say who paid for most of it, and mark only the exceptions – who paid something else, and for whom: TripDeck works out the fewest payments that settle it, in the trip's currency, and *Paid back* ticks them off.

![The budget: what was spent, the travellers, who paid for most of it and who owes whom](docs/budget.png)

### On the road and after

- **Next stop on the home screen.** An Android widget shows what comes next, when to be there and when to leave, with *Navigate* to Google Maps; tapping it opens that day. It moves on by itself, and shows no booking numbers or prices. Changes made on the PC reach it when the app is next opened.
- **Share to TripDeck.** On Android, share a PDF or a picture from Gmail or the gallery, or a place from Google Maps: choose the trip (the open one comes first) and the card it belongs to, or make a new one; photos can go to a day of the journal.
- **Trip journal.** A short note and photos for each day, written on either device. In the evening today's day asks how it was. *Page to send or print* makes one self-contained web page of it, without bookings or prices. Photos are made smaller and kept with the vouchers, so they reach the other device when vouchers are on Drive.
- **After the trip.** An ended trip opens on what is left to do: finish the journal, settle up, see the trip in numbers, copy it for the next one. Warnings and ideas for free time are gone; the plan stays as it was.

![On the phone during and after a trip: what the + button offers, a quick expense, the evening question for the journal, and what is left to do after the trip](docs/phone-road.png)

### Diving

- **Dive planning.** Dive cards hold site, centre, number of dives, depth, gas and the mix once you know it (EAN32, Tx 18/45). TripDeck warns about flights less than 12 h after a single dive or 18 h after repetitive diving (DAN guidance), about going above 300 m altitude in that window, and suggests a rest day after long dive streaks. With [DiveDeck](https://github.com/Torgh/divedeck) connected to the same Claude Code or Codex, its coach prepares you for each dive card from your own dive log and the card shows ✅ *Prepared* or ⚠️ *Check prep*, with a one-line summary and a link to the full preparation.

### Claude, maps and your data

- **Plan with Claude or ChatGPT (MCP).** Ask in plain language, for example “plan day 3 around Gozo”, “what's worth seeing near my hotel?” or “find my Booking.com and GetYourGuide confirmations in Gmail and add them”. The cards appear on the board within seconds. Changes made on the board at the same time are merged with Claude's, not lost.
- **Optional in-app AI.** With an Anthropic API key, the AI buttons give suggestions, an AI day optimizer, visiting tips and booking import (paste an email or upload a PDF or screenshot) directly in the app.
- **No keys needed for maps.** OpenStreetMap powers the map (OpenFreeMap tiles), search (Photon, with suggestions as you type, Wikipedia for sights and Wikidata for airport codes such as WAW), nearby places (Overpass, with a Wikipedia fallback), routing (OSRM) and elevation (Open-Meteo). If you add Google Maps keys, TripDeck uses Google's richer data and falls back to OSM if a Google API fails; the suggestions as you type always come from Photon, so what you type in a place search goes there. Public-transport lines and time zones need Google; without it, public transport is estimated and journeys show no clock changes.
- **Your choice of storage: this PC, OneDrive or Google Drive.** Trips start in `~/.tripdeck/trips`. Choose OneDrive and they go into a visible **TripDeck** folder in OneDrive, synced by the OneDrive app, with no sign-in needed. Choose Google and they go into *My Drive › TripDeck*; TripDeck can't see your other Drive files. Each trip is one `Name (id).tripdeck.json` file, the same format as *Export → JSON*. Switch in *Settings* at any time; your trips are copied to the new place.
- **Export as PDF or JSON.** *Export → PDF* opens a printable itinerary to save as a PDF: a map zoomed on the trip's area (flights more than 1000 km from all your stops, such as the flights from home, are left out), an overview of days and nights, a table of every booking with references, prices and what is still to book or confirm, and a day-by-day plan. *Export → JSON* downloads a backup you can import again. *Export → Calendar (.ics)* puts every card in Google Calendar, Outlook or the phone's calendar at its planned time – each in the time zone you are in at that point of the trip (from the flights' and ferries' arrival zones), stays and rentals as all-day events across their days, flights with an online check-in alert the day before. *Export → Read-only copy* makes one web page of the whole plan, day by day, for your travel companions: it opens in any browser, also on a phone, without TripDeck or internet; choose whether it shows booking references, notes and prices.
- **Light or dark.** *Settings → Appearance* chooses Light, Dark or System (follows your operating system). Dark is dusk, the deep end of the logo's sky. The board, dialogs and the Google map follow it; the printable itinerary always stays light. On the phone, the half-circle at the top of the trip list has the same choice.
- **PWA.** Installable and works offline.

## Quick start

Requirements: [Bun](https://bun.sh). It runs the MCP server and can also run the app. Node.js 20.9+ works for the web app.

```bash
git clone https://github.com/<you>/tripdeck.git
cd tripdeck
bun install
bun run dev          # http://localhost:3000 (bound to 127.0.0.1)
```

Click the demo trip (**Try ›** on an empty list, **Load demo trip** once you have trips) to explore a seven-day Malta & Gozo dive week. It always starts on the latest Saturday, so it is under way and shows today's column. It uses every card type, travel by car, on foot, by bus, scooter and bicycle, has three stays with check-in and check-out times, a five-day rental car, a scooter picked up at the Gozo ferry and returned at the farmhouse, a boat tour to Comino that picks you up at the harbour and visits three places, bookings with prices and statuses (one dive day still waiting for confirmation, one still to book), a dive prepared and one with something to check, against a €1,500 budget, the entry rules for its Polish passports (Malta is in the EU: no visa, but a European Health Insurance Card to get before you go), opening hours, AI tips and an AI-suggested idea. The flights from and to Kraków and both Gozo ferries know where they land, the hotel is reached before check-in, and the way into Valletta is the TD13 bus with its real stops (shown even without a Google key). It also contains three deliberate problems: a cathedral visit on a Sunday when it is closed, a late arrival for the noon gun, and a flight home less than 18 h after diving.

Everything else is configured in the app under **⚙ Settings**, with no `.env` editing needed. Settings are stored in `~/.tripdeck/config.json` on your machine.

### 1. Plan with Claude or ChatGPT (MCP, no API key)

Settings shows the exact commands for your machine. Typically:

```bash
# Claude Code (Claude Pro/Max)
claude mcp add --scope user tripdeck -- ~/.bun/bin/bun /path/to/tripdeck/mcp/server.ts

# Codex CLI (ChatGPT Plus/Pro)
codex mcp add tripdeck -- ~/.bun/bin/bun /path/to/tripdeck/mcp/server.ts
```

For Claude Desktop, add the same command to `mcpServers` in its config. The MCP server reads and writes the same trips as the web app, so keep the app open to watch changes arrive.

| MCP tool | What it does |
|---|---|
| `list_trips`, `get_trip` | Trips, and the full plan with times, legs, bookings and warnings |
| `get_item` | One card in full, with the whole of its notes (`get_trip` shows only their first 200 characters) |
| `create_trip`, `update_trip` | New trip, also without dates as an early plan (rough `timing`); rename, change or open the dates (`start_date`, `end_date`, `dates_open`) or interests, add days, set a day's start time, set the budget currency and limit (`budget_currency`, `budget_limit`), the `travellers` who share the costs and the `main_payer`, their `passports` |
| `add_item`, `update_item` | Cards of any type; `place_query` finds the location; stays take `stay_nights`, `stay_check_in`, `stay_check_out`; rentals take `rental` (vehicle, days, return time and place); flights, ferries and trains take `transport.to_place_query` for where they arrive and `transport.arrival_time` (local, as on the ticket), flights also `transport.airport_min` for the time at the airport (120 minutes when not set) and `transport.exit_min` for getting out of it after landing (45); organised tours take `tour_stops` (the card's place is the pick-up); `start_time: ""` removes a fixed time; `booking.price` is written with its currency and `booking.paid` marks it paid; `booking.on_site` is what is still paid at the place (`booking.cash` when only cash is taken); `booking.status` is `confirmed`, `pending` or `todo`; `update_item` changes part of the notes with `notes_edit` (`old` → `new`, each matching once) or adds a line with `notes_append`, keeping the rest – `notes` replaces them all |
| `move_item`, `remove_item`, `move_day`, `reorder_day` | Rearrange the plan |
| `set_cover` | The trip's picture on the trip list: the TripDeck logo in a scene of the region (a chedi and a long-tail boat for Thailand). Claude draws it when it creates a trip, or along with the next change to one without (never for just a question); until then the trip shows the logo. It syncs to the phone with the trip |
| `set_outline` | The route in broad strokes – regions or towns and the days in each – located on the map; `make_days` adds the days and labels them (`update_trip day_label` names a single day) |
| `set_leg` | Travel mode between two cards that follow each other in the plan (incl. ferry/boat/flight minutes) |
| `search_places`, `nearby_places` | Find places by name, or notable places around a card |
| `optimize_day` | Real travel-time matrix and the fastest order, keeping the ferry, boat and flight legs you entered; Claude decides and calls `reorder_day` |
| `save_dive_prep` | The coach of [DiveDeck](https://github.com/Torgh/divedeck) shows on a dive card how ready you are (prepared, or something to check), with a summary, a link to the full preparation and its text (`details`), which the phone shows offline |
| `add_expense`, `remove_expense` | Money spent during the trip, with its currency, who paid (`paid_by`) and for whom (`shared_by`); `get_trip` shows spent against planned and who owes whom |
| `audit_trip` | The whole plan checked in one call: notes that contradict the booking status, missing booking numbers, arrival places and locations, travel times that are only estimates, prices without a currency, timing, dive and clock warnings, nights without a bed, entry rules – each with the call that fixes it |
| `trip_summary` | The trip in numbers: days, nights, places, dives, journeys, kilometres, countries, cost |
| `update_packing` | Add things to the packing list, tick them off or remove them |
| `write_journal` | Add to or replace the journal's note on a day |
| `climate` | Typical weather month by month in each region of the trip, to choose when to go |
| `save_entry_check`, `set_entry_done` | Claude researches visas, passport rules and arrival forms for the trip's passports on the web and saves them (links only to the official sites it used as sources); tick formalities off. The board shows them under *Entry* in the list under the days |

`get_trip` also lists the public-transport lines the board found for a leg (`via 12:24 🚆 ARL: Suvarnabhumi → Phaya Thai (7 stops) → …`), so Claude can tell you where to change. It starts with **To sort out** (visas and forms to apply for, with deadlines; bookings to make or confirm; nights without a bed) and ends every day with where you sleep – and, on a day with time to spare, the ideas nearby. Its budget lists the cash to bring.

Every change to the plan answers with what it did: when the days end now, warnings that are new or read differently (closed days, late arrivals, flying too soon after a dive), nights left without a bed, and how many warnings went away. Dates and times that do not exist, and calls that would change nothing, are refused with the reason.

Nested details change field by field: `update_item` with `transport: { kind, to_place_query }` keeps the ferry's from, to and number (`""` clears one). After TripDeck is updated (`git pull`) while Claude Code keeps the old MCP server running, every answer says so and asks to reconnect it (`/mcp` → tripdeck → Reconnect).

Prompts: `/mcp__tripdeck__plan-day`, `/mcp__tripdeck__import-bookings` and `/mcp__tripdeck__entry-requirements`. Booking import works best with the Gmail connector enabled in Claude.

### 2. Store trips in OneDrive or on Google Drive (optional)

*Settings → Where your trips are stored* lets you choose **This PC**, **OneDrive** or **Google Drive**. Switching copies your trips to the new place; per trip the newer version wins.

**OneDrive** puts trips in the *TripDeck* folder inside your OneDrive folder on this PC (on Windows `%OneDrive%\TripDeck`, on macOS under `~/Library/CloudStorage/OneDrive-…`). The OneDrive app syncs that folder to your other devices and to the OneDrive phone app. No Microsoft sign-in or app registration is needed. If TripDeck doesn't find OneDrive, set its folder in Settings or with `TRIPDECK_ONEDRIVE_FOLDER`. When two PCs edit the same trip offline, OneDrive keeps both files and TripDeck uses the newer one.

**Google Drive** puts trips in *My Drive › TripDeck*. It needs a one-time setup, and Settings walks you through it:

1. In Google Cloud, enable the **Google Drive API**.
2. Under *Google Auth Platform*, set the audience to *External* and **publish the app**. Apps left in testing mode get logged out every 7 days. TripDeck only requests the `drive.file` scope (files it created itself), which needs no Google review.
3. Create an OAuth client of type *Web application* with the redirect URI `http://localhost:3000/api/auth/google/callback`.
4. Paste the client ID and secret into Settings and click **Connect Google Drive**.

Connected Google before this version? Your trips are still in Drive's hidden app folder. Click **Reconnect** in Settings and TripDeck copies them into the visible folder.

### 3. Google Maps and in-app AI (optional)

- **Google Maps:** a server key for Places API (New), Routes API, Elevation API and Time Zone API (for clock changes on journeys and for planning public transport at the times in your plan), plus a browser key for the Maps JavaScript API restricted by HTTP referrer.
- **Anthropic API key:** turns on the in-app AI features (billed per use). It defaults to `claude-opus-5-5`; override it with the `ANTHROPIC_MODEL` environment variable. If the API declines a harmless request, it is retried on Anthropic's recommended fallback model; set `AI_FALLBACKS=off` to turn that off.

Environment variables still work and take precedence over Settings: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TRIPDECK_ONEDRIVE_FOLDER`, `GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAP_ID`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `AI_FALLBACKS`, and `TRIPDECK_HOME` (data directory).

### 4. TripDeck on your Android phone (optional)

`mobile/` is a small Android app for the road: it shows your trips offline and lets you plan and edit them, with nothing to host and no account needed; connect your Google Drive and it stays in sync with the PC. It shares the trip logic in `lib/` and the dialogs in `components/` with the desktop app.

![TripDeck on the phone: the trip list, each trip with a picture of its region, today with the next card and its Navigate and Voucher buttons, the next day with its map in dark mode, and the trip's menu](docs/phone.png)

- **Sync with the PC through Google Drive (optional):** tap the cloud at the top of the trip list and connect the Google account TripDeck on the PC stores its trips in (section 2). Changes are uploaded moments after you make them; changes from the PC, or from Claude on the PC, arrive while the app is open, checked every 30 seconds. What was edited on both sides is merged, also when the phone was offline. A trip deleted on one side goes from the other. Vouchers stay on the phone unless you switch their sync on there. It needs the setup under *Google Drive on the phone* below.
- **Getting a trip onto the phone:** start a new one there with **New trip** under the trip list, or in a trip on the PC choose **Export → JSON**, then on the phone tap **Import a trip** beside it and pick the `.tripdeck.json` from OneDrive, Google Drive, Downloads or an email. Importing a newer export of the same trip updates it and keeps the changes made on the phone. The trips are listed soonest first under *Coming up*, each with the days left, the ones that are over under *Earlier*. Hold a trip to open it, send it to the PC or remove it from the phone.
- **Planning and editing on the phone:** the round **+** in the corner of the plan adds a card to the day on the screen or to Ideas, with place search; during a trip and after it, it asks whether to add a place or a booking, an expense, or a journal note or photos. The **+** makes way while the plan scrolls down and comes back when you scroll up; *Budget* has its own *New expense*. On a card, **⋯** edits it, moves or copies it to another day, deletes it or shows what's nearby; hold a card to drag it to another place in the day. The day's own **⋯** finds the best order, moves or removes the day, and the **+** after the last day adds one. The start of the day and how you get from card to card are changed right in the plan. Everything you edit, delete or move can be undone. **⋯** in the trip's header has *To sort out*, *Find in the trip* and *Ask Claude* on top, then three groups: during the trip (journal, reminders, packing list, summary), planning (trip settings, route outline, climate, map without internet) and send and copy (read-only copy, send to the PC, calendar file, copy the trip).
- **Sending changes to the PC as a file (without Google Drive):** *Send to the PC* in the trip's **⋯** menu shares a `.tripdeck.json` through Android's share sheet (Google Drive, OneDrive, email, Quick Share…). Import it on the PC's home page: it is merged into the trip there, so changes made on both sides are kept; if both changed the same detail of a card, the later edit wins.
- **Ask Claude on the phone:** *Ask Claude* in the trip's or a day's **⋯** menu shares your question and the plan as text with the Claude app (or any other app; *Copy* puts it on the clipboard). Choose the whole trip or one day; notes are included unless you untick them, prices and booking numbers only when you tick them. Claude only advises there – it cannot change the plan on the phone.
- **The map without internet:** *Map without internet* in the trip's menu keeps the map of its places and the roads between them on the phone (up to about 50 MB, from OpenFreeMap). Without a connection the app says so and shows that map.
- **What needs the PC or internet:** the in-app AI features, public-transport routes and the PDF are on the PC only. Search, nearby places, new routes, elevations, time zones, climate and exchange rates are looked up online, without keys: the phone sends the search text (as you type it), the trip's destination or coordinates to OpenStreetMap services (Photon, Nominatim, Overpass, OSRM), Open-Meteo, Wikipedia and – for three-letter airport codes – Wikidata, and only the currency to frankfurter.dev. An app built with your Google Maps key (below) runs the full place search through Google; the suggestions as you type still come from Photon. Offline you can still edit; missing routes are filled in later.
- **Day view:** opens on today's day during the trip; its day is marked *Today* and a *Today* button brings you back from any other day. Swipe left or right to change days. It shows times, travel between stops (with the public-transport lines, stops and departure times, offline too), clock changes on flights, where you wake up and sleep, rentals in use and when they go back, booking status, references and prices, opening-hours and dive-safety warnings, plus the Ideas list (the light bulb before the days). During the trip the next card is marked *Next*, with big *Navigate* and *Voucher* buttons; when today is over, tomorrow's first card says when to set off, and from 18:00 the day asks how it was. An ended trip opens on *After the trip*.
- **Budget, Entry and Reminders:** *Budget* and *Entry* are buttons in the trip's header, on every day; *Reminders* is under **⋯**. *Budget* shows the totals, who owes whom, what is still to pay and the spend per day, and adds or corrects an expense; *Entry* (with the number still to do, in yellow) shows the visas, arrival forms and other formalities Claude saved on the trip, deadlines first, with the official links – or, for a trip not checked yet, what to ask Claude on the PC.
- **Keep the app and the file in step:** the phone works the plan out with its own copy of `lib/`. After updating TripDeck, build and install the phone app again before importing newer exports – an older app doesn't know, for example, where a flight lands.
- **Vouchers & tickets offline:** a booking has a *Voucher* button (a big one on the next card), any other card has it in its **⋯** menu: add the voucher, ticket, boarding pass or QR code – a screenshot, a photo or the PDF from the confirmation e-mail – and open it full screen on a white background at the pier or the gate, without internet. A PDF is turned into pictures of its pages when you add it, so no PDF viewer is needed. They stay on the phone only, unless you switch on *Vouchers and tickets on Drive too* under the cloud: then they are also in *My Drive › TripDeck › Vouchers*, open on the PC, and those added on the PC open offline on the phone. They are never in the trip file, and they go when the trip is deleted.
- **Reminders:** turn on *Remind me on this phone* and the phone reminds you, even with the app closed, of online check-in 24 h before each flight (in the airport's time zone), half an hour before you have to leave for a flight, a train, a meeting point or something booked, the evening before a day with fixed times – pick-ups, dives, ferries – and the cash it needs, a rental to take back two hours before it is due, bookings still to make or confirm a week before their day, and visas or arrival forms three days before their deadline. Tapping one opens the trip on its day. They come on time, to the minute, and follow the plan: editing it or importing a newer export moves them.
- **Show on map and Navigate:** every card with a place has both at its right edge (on the next card, *Navigate* is the big button). The pin shows the place in Google Maps; the arrow opens directions to it, in the leg's travel mode (a rented scooter only while you have it).
- **Map:** upright, the plan comes first and the map is a *Show map* bar with the day's stops and time on the road; tap it for the map above the plan, or open it full screen. Tapping a pin finds its card and the other way round. Routes are saved with the trip, so without network you still see pins and routes on a plain background.
- **Tablet or phone held sideways:** the days run down the left edge, the plan is in the middle and the map beside it, like on the desktop; a tablet shows each day with a line about it, and on a short screen the header slims down so more of the plan fits.

  ![TripDeck on a tablet held sideways: the days with a line about each down the left, the plan and the map beside it](docs/tablet.png)
- **Google or free map tiles:** when you build the APK with `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env.local` (and the Map Tiles API enabled for that key), the map shows Google's tiles, and the place search uses Google when the key also allows the Places API (New); otherwise OpenFreeMap and the free search. The key is then inside the APK, so keep such a build to yourself and don't publish it.

#### Google Drive on the phone

Google recognises the app by its package name and signing certificate, so nothing secret goes into the APK. Register it once, in the **same Google Cloud project** as the PC's OAuth client – in another project the phone would not see the PC's files:

1. Print the fingerprint of the certificate your builds are signed with (debug builds use `~/.android/debug.keystore`; each computer has its own):

   ```bash
   keytool -list -v -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey
   ```
2. In *Google Auth Platform → Clients*, create an OAuth client of type **Android** with the package name `io.github.torgh.tripdeck` and that **SHA-1** fingerprint. There is nothing to copy back.
3. On the phone, tap the cloud, then **Connect Google Drive**, and allow access to the files TripDeck creates.

*Reconnect*, under the cloud, signs in to Google again when the sync gets stuck; the trips stay as they are. *Disconnect* on the phone only makes the phone forget the account; the PC stays connected.

It runs on Android 8.0 or newer. To build it you need Node.js 24 or newer, JDK 21 and Android Studio 2026.1.4 or newer (Android SDK 37 and an emulator); it is built with Capacitor 9 (Gradle 9.8, Android Gradle Plugin 9.4). Start an emulator or connect a phone with USB debugging, then:

```bash
bun run android    # build the web part, copy it into mobile/android, ask which device, install and start
```

`bun run dev:mobile` serves the same UI on http://localhost:5173 for quick work in a desktop browser (device mode in DevTools). The APK for sideloading is at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Security model

TripDeck is a **personal, local app**:

- The server binds to `127.0.0.1`.
- Settings, tokens and trip endpoints only accept requests addressed to `localhost`, which defeats DNS rebinding.
- These endpoints require a JSON content type, which blocks cross-site form posts.
- The Google refresh token is stored in `~/.tripdeck/google-token.json` and can only reach files TripDeck created (its TripDeck folder). OneDrive needs no token: TripDeck writes to the synced folder on this PC.

Do not expose this app to the internet as-is.

## How it works

```
app/
  page.tsx, trip/, settings/   UI (Next.js 16, React 19, dnd-kit, MapLibre / Google Maps)
  trip/print/                  printable itinerary (Export → PDF)
  api/trips/                   trip storage (this PC, OneDrive folder or Google Drive) used by the browser sync
  api/storage                  switch storage and copy the trips over
  api/config, api/auth/[provider]  settings + Google OAuth (PKCE)
  api/places|route|elevation|timezone  maps facade: Google when configured, OSM otherwise
  api/ai/*                     optional in-app AI (Claude API)
mcp/server.ts                  MCP server (stdio) – same storage and maps facade
mobile/
  src/                         Android app UI (Vite + React); trips from Google Drive, a JSON export or made on the phone
  android/                     Capacitor's Android project (capacitor.config.ts at the repo root)
  scripts/icons.mjs            launcher icons and splash screens from the logo (public/icon.svg)
lib/
  tripOps.ts                   pure trip operations (shared by browser and MCP)
  timeline.ts, diveSafety.ts   arrival times, when to leave, time at the airport, opening hours, no-fly / altitude rules
  stays.ts                     where each night is spent, stay colours
  rentals.ts                   rental days, and a rented vehicle as the default only while you have it
  money.ts, expenses.ts        prices and currencies, the budget, what was spent on the way
  split.ts                     who paid, who owes whom
  journal.ts                   the journal, its page to send, when to ask about the day
  vouchers.ts, photo.ts        vouchers and journal photos, kept beside the trips
  widget.ts                    the stops the Android widget shows
  todo.ts                      formalities to apply for, bookings to make or confirm, nights without a bed
  entry.ts                     entry checks: countries, when a check is out of date, which links to keep
  itinerary.ts                 today's day, the trip list's order and countdown, Google Maps directions links
  ideaFit.ts                   days with time to spare and the ideas near them
  placeSearch.ts, mapsLink.ts  place search near the trip, places from Google Maps links
  reminders.ts                 what the phone reminds you of, and when
  optimize.ts                  travel-time matrix, exact (≤ 8 stops) or 2-opt day ordering
  transit.ts                   when to plan a public-transport leg, line labels
  clock.ts                     clock changes, real journey times and jet lag on flights, ferries and trains
  tripCover.ts                 the trip's picture: the logo in the scene Claude drew, and which shapes a scene may have
  colors.ts                    day, stay and rental colours on dark; both apps' palette is app/palette.css
  mapLayers.ts                 map pins, routes and zoom, shared by the desktop and the phone
  sync.ts, merge.ts            browser ⇄ server sync (polls every 15 s); edits made in both places are merged per card and leg
  server/osm.ts, google.ts     map providers
  server/cache.ts              Google answers (routes, elevations, time zones) kept in ~/.tripdeck/cache, so none is paid for twice
  driveStore.ts                trips on Google Drive, shared by the PC and the phone app (mobile/src/drive.ts)
  server/tripStore.ts          local / OneDrive folder, Google Drive; server/cloudAuth.ts – OAuth tokens
  server/tripLock.ts           one save at a time per trip across the web app and the MCP server
```

## Scripts

```bash
bun run dev        # development server on http://localhost:3000
bun run build      # production build
bun run start      # serve the production build
bun run mcp        # run the MCP server manually (normally Claude/Codex starts it)
bun run dev:mobile # phone app UI in a desktop browser on http://localhost:5173
bun run build:mobile
bun run android    # build the phone app and run it on the emulator or a connected phone
bun run icons:mobile # regenerate the Android icons and splash screens after changing public/icon.svg
bun run typecheck
bun run lint       # ESLint (Next.js + TypeScript rules), no warnings allowed
bun run test       # unit, API and MCP integration tests
bun run test:coverage
bun run check      # everything CI runs on a pull request: typecheck, lint, tests with coverage, both builds
```

`bun run typecheck` uses TypeScript 7 (the `@typescript/native` package, with the `tsc` command). ESLint and `next build` still need the TypeScript API, which 7.0 doesn't have, so the `typescript` package is the TypeScript 6 compatibility release (`@typescript/typescript6`), as Microsoft recommends until typescript-eslint supports 7.

CI runs the same steps as `bun run check` on every pull request and on every commit to `main`, plus the tests on Windows, and on a pull request a dependency review that fails when a new dependency has a known high or critical vulnerability; a pull request can only be merged when they pass. The jobs live in `.github/workflows/bun-app.yml`, which [DiveDeck](https://github.com/Torgh/divedeck) calls too, so a change there applies to both apps; Bun's package cache is kept between runs. It fails when coverage drops below the thresholds in `vitest.config.mts`. CodeQL scans the code on every pull request, on `main` and weekly (`.github/workflows/codeql.yml`); it builds the phone app first, so its Java is analysed with Android and Capacitor in view. Dependabot opens grouped update pull requests every Monday, and security fixes as soon as they are published. Tests never touch your real trips: each suite uses its own temporary `TRIPDECK_HOME`, and the OneDrive folder is replaced with a temporary one.

`bun install` points git at the hooks in `.githooks/`: they refuse a commit or push that contains the value of any key, secret, token or password from your `.env.local`.

## Disclaimer

The dive-safety checks follow DAN's published, conservative guidance. They are planning hints only and **not a substitute for your dive computer, your training or medical advice**. Place data comes from OpenStreetMap or Google and may be out of date, so check opening hours and prices before you go.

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
