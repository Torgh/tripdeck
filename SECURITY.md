# Security

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately with
[Report a vulnerability](https://github.com/Torgh/tripdeck/security/advisories/new); only the maintainer sees it.

Say what an attacker could do, how to reproduce it, and which version or commit you used. Leave out real
trips, bookings, tokens and API keys.

TripDeck is maintained by one person in their free time. You will get an answer as soon as possible, and
credit in the advisory if you want it.

## Supported versions

Only the latest release and `main` get security fixes.

## What counts

TripDeck is a personal app that runs on your own computer: see the
[security model](README.md#security-model). For example, these are vulnerabilities:

- a website you visit, or a trip file you import, that can read or change your trips, settings or tokens
- a key or token that ends up in an export, a log or the phone app without you choosing it
- a way around the localhost-only checks

Exposing the server to the internet yourself is not supported, so problems that need it are not
vulnerabilities, but a normal issue about them is welcome.
