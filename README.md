# Open Space Duel

A browser game with solo play, a duel on one device, and online duels between
two browsers through a private link or a friend invite. This branch contains a release candidate. The public
workflow qualifies both flight models and the exact built artifact before release.

## Build and try the game

Use Node.js 22 or later, npm, and a current browser.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npx --no-install vitest run tests/steering-energy.test.ts
npm run build
npm run preview
```

Open the local URL printed by Vite. For source development, run `npm run dev`.
The static build is in `dist/` and uses the project path `/open-space-duel/`.
Solo and same-device play work without a backend, account, token, or AI tool.

## Play

Choose solo play, a local duel, or ONLINE for a private-link duel or friend invite.
Select a ship and either arcade or inertial flight before starting. Inertial
flight keeps angular momentum until counter-thrust slows the turn. Steering,
thrust, weapons, and shields share an energy budget.

For a duel on one device:

| Action | Pilot 1 | Pilot 2 |
|---|---|---|
| Thrust | W | Up |
| Turn | A / D | Left / Right |
| Primary fire | Space / F | Enter / M |
| Secondary fire | X / R | K / comma |
| Shield | Left Shift / Q | L / period |
| Pause | Escape | — |

For solo play or each pilot's own browser in an online duel, use W / Up for
thrust, A / Left and D / Right to turn, Space / J for primary fire, X / L for
secondary fire, Shift / K for shields, and Escape to pause.

For a private-link duel, the host sends an offer to the other player; the other
player sends a reply back. Use the offer/reply controls shown in the game.
Browser and network restrictions can prevent a connection. Treat the exchanged
links as private; do not include them in a bug report. Private-link duels support
the selected arcade or inertial flight model.

For a friend duel, open ONLINE and exchange full pilot IDs. Each pilot uses
Add Friend to add the other pilot, then waits for the friend to appear ONLINE.
Choose INVITE for that pilot; the other pilot chooses ACCEPT. Copy, share, and
QR controls use the full pilot ID, even when the screen shows a shortened ID.
Friend duels use arcade flight.

The menu supports keyboard navigation, responsive layouts, and reduced-motion
preferences. Automated browser checks do not establish conformance for every
assistive technology or physical input device.

## Project resources

- [Play the published game](https://mark-e-deyoung.github.io/open-space-duel/)
- [Report a bug](https://github.com/mark-e-deyoung/open-space-duel/issues)
- [Inspect public CI evidence](https://github.com/mark-e-deyoung/open-space-duel/actions)

Include the version, browser, reproduction steps, and expected and observed
behavior when reporting a problem. Omit credentials, invite links, and personal
information.

## License and notices

Project-owned source uses the [ISC License](LICENSE), with the existing
copyright notice for Open Space Duel Team. Third-party components retain their
own terms. [Third-party notices](public/THIRD_PARTY_NOTICES.txt) include the
rendered runtime dependencies and generated browser helpers. The distribution
contains `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` alongside the game.
