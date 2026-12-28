# Contributing

Issues and pull requests are welcome: corrections, better parts, real test results, or reasons why
something will not work. Two rules keep the design useful.

## 1. The 3D never pretends

The simulator shows only what the designed machine would physically do.

- Every visible effect needs a real part that causes it, at that part's real reach, speed and timing.
- If the design cannot do something, the 3D shows it failing.
- If the 3D and `design.md` disagree, fix whichever is wrong in the same change.

## 2. Every part is real

A new or changed part in `sim/parts.js` needs:

- its material and grade, size in mm, and weight in kg;
- a source you checked: a product listing with a price, or a named way to have it made;
- how it is mounted, what must be fitted first, and the tools needed.

If you could not confirm something, mark the part as unconfirmed and say why. That is more useful than a
guess.

## Before you send a change

- Run `node sim-server.mjs` and check the page in a browser, on a desktop and at phone width.
- If you edit a file in `sim/`, change its `?v=` value where it is loaded, so browsers fetch the new one.
- Send only work you have the right to share. It will be published under the project's licenses:
  [MIT](LICENSE) for software and [CERN-OHL-P-2.0](LICENSE-DESIGN) for the machine design.
- If you know of a patent that covers part of the design, please say so in an issue.
