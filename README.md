# Open Mangal: an open-source robotic charcoal grill

An open design for a robotic mangal, the charcoal grill used for kebab, shashlik, khorovats and other
barbecue on skewers. It stores raw skewers, lights and feeds its own coal, turns and lifts every skewer
on its own recipe, and hands the food out when it is done.

![Open Mangal, an automatic charcoal kebab grill, in the 3D simulator](sim/img/open-mangal-robotic-charcoal-grill.jpg)

**[Open the live 3D](https://hos.github.io/open-mangal/)**. It runs in the browser, on a phone too.
New here? Read [how it works](https://hos.github.io/open-mangal/about.html).

> [!WARNING]
> **This is a concept. Nobody has built or tested it.** It involves burning charcoal, carbon monoxide,
> hot moving metal, mains power and food. Patents have **not** been checked. Everything here comes as
> is, with no warranty, and **you use it entirely at your own risk**. Read [DISCLAIMER.md](DISCLAIMER.md)
> before you build, sell or copy any of it.

## What is here

| | |
|---|---|
| [`design.md`](design.md) | The full design: mechanics, electronics, software, safety, costs, heat plan and known risks |
| [`sim/`](sim/) | The 3D simulator, and the reference for every size and position |
| [`sim/sources.json`](sim/sources.json) | Where each part comes from, what it costs and how it is fitted |
| [`research.md`](research.md) | Existing machines, DIY projects and related patents |
| [`diagrams/`](diagrams/) | Early sketches of the first concept, now out of date |

The default line has 4 grill modules (16 skewers on the fire), 2 fridges (312 raw skewers) and a
toppings module. It is 4.6 m long, and its parts cost about $54,000 at prototype quantities. That is
an estimate for materials only.

## Run the 3D

You need [Node.js](https://nodejs.org). There is nothing to install or build.

```sh
node sim-server.mjs
```

Then open <http://127.0.0.1:8765>. The page loads three.js and its fonts from the internet.

It also runs from any plain file host. `.github/workflows/pages.yml` publishes `sim/` to GitHub Pages on
every push to `main`. Only the list of other viewers needs `sim-server.mjs`.

The simulator shows what the designed machine would physically do, including where it fails. If fuel
does not reach a corner, that corner stays cold.

![Kebab skewers turning over charcoal in the simulator](sim/img/kebab-skewers-over-charcoal.jpg)

## Where help is needed

- **34 of the 118 parts are unconfirmed.** We could not verify that they can be bought or made at the
  size, material and temperature needed. They are marked "suspicious" in the 3D and listed in
  [`design.md`](design.md), section 10.
- **The coal unit is the riskiest mechanism.** The first thing to build is one grill module on a bench,
  without the robot ([`design.md`](design.md), section 9).
- **The heat figures are estimates** and need checking against a real fire.

See [CONTRIBUTING.md](CONTRIBUTING.md) before you send a change.

## License

Anyone may use, change, build and sell this, commercially or not.

- **Software** (`sim-server.mjs` and the code in `sim/`): [MIT](LICENSE)
- **Machine design** (`design.md`, `research.md`, `diagrams/`, `sim/sources.json`, and the part data and
  geometry in `sim/`): [CERN-OHL-P-2.0](LICENSE-DESIGN)

Both are permissive: keep the license and copyright notices when you pass it on. Neither gives you
rights to patents held by other people.
