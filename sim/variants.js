// Switchable versions of some modules, to compare two designs on the same line (Versions tab).
// VAR holds the current choice: build.js shapes the 3D model from it, parts.js prices it, main.js runs the sim with it.
// The new design of every module is the default; the first designs (cheaper overall) are one tap away.
export const VAR = { rack: 'snake', water: 'pressure', ctl: 'none', pass: 'shelf', doser: 'push', spread: 'thrower' };
export const VAR_DEFAULT = { ...VAR };
export const VAR_FIRST = { rack: 'loop', water: 'basic', ctl: 'cabinet', pass: 'shared', doser: 'drum', spread: 'plough' };
// raw skewers one fridge chamber holds with each rack
export const RACK_N = { loop: 42, snake: 78 };
// Emergency water with no power. PRESS: one pressure tank (Water Worker HT-4B, 16.7 L) gives 8.2 L from the pump's restart
// pressure (3.9 bar) down to its 1.5 bar air charge: 16.7 x (1 - 2.51 / 4.91). NEED = litres that put one full bed out:
// an estimate, not measured on a real bed. PUMP = the 24 V pump's flow; NOZZLE = one nozzle fed by the pressure tanks,
// PIPE = all of them together through the shared red pipe (both estimates). Flows in L/s.
export const PRESS = { vol: 16.7, use: 8.2 }, NEED = 3, FLOW = { pump: 4.2 / 60, nozzle: 5.3 / 60, pipe: 21 / 60 };
export const hasPress = () => VAR.water === 'pressure' || VAR.water === 'pressure2';
export const pressTanks = (nG) => (VAR.water === 'pressure2' ? 2 : VAR.water === 'pressure' ? Math.min(2, Math.ceil(nG / 4)) : 0); // the bay holds two at most

// what the Versions tab shows, default (new) option first. `cam` = camera preset to fly to, `needs` = only matters
// with that add-on fitted.
export const VERSIONS = [
  { id: 'rack', title: 'Fridge rack', cam: 'fridge', q: 'The big loop leaves the middle of each chamber empty. Can the same box hold more?',
    opts: [
      { id: 'snake', name: 'Snake chain', tag: 'new',
        how: 'The chain goes down and up the chamber twice, round small wheels 9 cm across, so the cradles fill the whole chamber, not just its edge. Same box, same robot, same pick hatch at the top.',
        good: '78 skewers per chamber, 156 per fridge: one snake fridge holds almost what two loop fridges hold, so a line can often drop a whole fridge module.',
        bad: 'Longer chain and 10 small wheels instead of 4. The furthest skewer takes up to 16 s to come round (the robot usually starts the turn while it travels, so it rarely waits).' },
      { id: 'loop', name: 'Big loop', tag: 'first design',
        how: 'One tall chain loop per chamber, around two big wheels 28 cm across. Cradles hang only on the outside of the loop, so the middle of the chamber is empty air.',
        good: 'Simple: 4 wheels, short chain. Any skewer reaches the top in 8 s at most.',
        bad: '42 skewers per chamber, 84 per fridge.' },
    ] },
  { id: 'water', title: 'Emergency water', cam: 'water', q: 'Is the tank electric? If the power or the software dies, how do you put the fire out?',
    opts: [
      { id: 'pressure', name: 'One pressure tank + hand valve', tag: 'new',
        how: 'A 16.7 L pressure tank (the kind used on a house well pump) stands next to the water tank. While there is power the pump keeps it charged at 3.9–4.8 bar. If the power or the software dies, pull the red hand valve at the front: the stored water goes to every grill through its own pipe, with no electricity at all. A gauge shows it is charged, and a relief valve opens if the pressure ever gets too high.',
        good: 'About 8 L with no power. That is enough for 2 grills. The place for a second tank is left free, so it can be added later.',
        bad: 'On 4 grills each one gets about 2 L of the 3 L we think it needs, so the fires are only partly out and keep smouldering. A line of 8 grills gets two tanks and has the same gap. The 3 L is an estimate until a real grill is flooded.' },
      { id: 'pressure2', name: 'Two pressure tanks', tag: 'optional',
        how: 'The same system with a second 16.7 L tank in the free place, joined to the first one by a short steel pipe. The pump, the gauge, the hand valve and the relief valve stay the same.',
        good: 'About 16 L with no power: about 4 L for each of 4 grills, enough to put all of them out if the 3 L estimate is right.',
        bad: 'One more tank to buy and check every year. After a power cut the pump needs about 4 minutes to fill both. On 8 grills this changes nothing: that line already has two tanks, and a third has no place yet.' },
      { id: 'basic', name: 'Tank + pump', tag: 'first design',
        how: 'The tank itself is not electric, but the water only moves because of the electric pump and electric valves. Power off = no water at the fire.',
        good: 'Cheapest. The red E-stop still works without software: it cuts all power, the blowers stop, and the beds drop below cooking heat in a few minutes.',
        bad: 'During a power cut nobody can put the fire out with the machine\'s own water. The coals keep smouldering for hours, with smoke and carbon monoxide.' },
    ] },
  { id: 'ctl', title: 'Control cabinet', cam: 'control', q: 'The cabinet is mostly empty. Does it need its own module at all?',
    opts: [
      { id: 'none', name: 'No cabinet (under the pass)', tag: 'new',
        how: 'The same parts move into the empty base under the pass: water at the bottom, electronics above it on a sealed shelf with a filtered fan, insulated from the warm pass above. The screen sits on a post on the pass, the E-stop on its front, and a second E-stop goes at the fridge end.',
        good: 'The line is 30 cm shorter and the cabinet is no longer bought. Screen and E-stop are right where staff pick up orders.',
        bad: 'The electronics live next to the grills, so the bay depends on its fan and filter staying clean.' },
      { id: 'cabinet', name: 'Cabinet at the left end', tag: 'first design',
        how: 'A 30 cm cabinet at the left end holds the computer, power supplies, switchgear, touch screen, E-stop and the water tank.',
        good: 'Far from the heat, and one door to open for service.',
        bad: 'Mostly empty space, and it makes the line 30 cm longer.' },
    ] },
  { id: 'pass', title: 'Pass and add-ons', cam: 'post', needs: 'post', q: 'The pass has to know which add-ons come later, and when it fills, finished skewers get stuck on the grill.',
    opts: [
      { id: 'shelf', name: 'Add-on input shelf', tag: 'new',
        how: 'The toppings module brings its own heated 3-place input shelf. The robot puts a skewer for a plated order straight there, and a small walking beam on the module feeds the skewers into the strip station by itself. The pass keeps the skewers-only orders, and takes plated ones only when the shelf is full.',
        good: 'One robot trip per plated skewer instead of two, 3 more warm places, and the pass never needs to know which add-ons are fitted: each add-on brings its own shelf.',
        bad: 'A small extra mechanism on the add-on.' },
      { id: 'shared', name: 'Shared pass', tag: 'first design',
        how: 'Every finished skewer goes to the pass first. For plated orders the robot then carries each skewer a second time, from the pass into the toppings module.',
        good: 'Nothing extra to build.',
        bad: 'Two robot trips per plated skewer. If plating is slow the pass fills up, and finished skewers have to wait on the grill, blocking new ones.' },
    ] },
  { id: 'doser', title: 'Topping dosers', cam: 'post', needs: 'post', q: 'Sticky toppings (wet onion, pickles, herbs) don\'t fall on their own.',
    opts: [
      { id: 'push', name: 'Push the sticky ones out', tag: 'new',
        how: 'Onion and both pickles lie in a shallow chilled trough: a slow screw drags the pieces to the edge, and a spinning comb knocks them into the tray until the scale says stop. Herbs ride a small belt to a comb instead, because they would wrap round a screw. Tomato + cucumber and pomegranate seeds flow, so they keep the drum.',
        good: 'Every topping is pushed out instead of waiting for it to fall, the way factory weighers handle kimchi and pickles.',
        bad: 'Three kinds of doser to build instead of one.' },
      { id: 'drum', name: 'Drum for all', tag: 'first design',
        how: 'Each topping sits in a 2 L bin with a paddle drum at the bottom. The drum turns until the scale under the tray reads the dose.',
        good: 'One simple part, used six times.',
        bad: 'Works only for pieces that fall by their own weight. Wet onion with sumac, pickles and herbs clump into a bridge over the drum, and nothing comes out.' },
    ] },
  { id: 'spread', title: 'Pellet spreading (flame grills)', cam: 'flame', needs: 'flame', q: 'The plough only pushes the wood pellets half way along the bed. How do they reach under the whole skewer?',
    opts: [
      { id: 'thrower', name: 'Pellet thrower', tag: 'new',
        how: 'A flap at the top of the fuel lift sends the pellet dose down a short steel chute to a small spinning paddle at the back wall of the firebox. The skewer lifts first raise the food out of the way (about 6 s), then the paddle speeds up from slow to fast while the pellets fall on it, so the first ones land near the back and the last ones at the front. Each pellet catches only where the coals under it are hot.',
        good: 'Pellets land along the whole length of the bed, so the flame reaches the whole skewer, not just its back half.',
        bad: 'Landing is uneven: the two back corners next to the paddle get few pellets and some pile up along the side walls. One more motor in the heat, and every flame burst waits about 6 s for the food to rise.' },
      { id: 'plough', name: 'Plough only', tag: 'first design',
        how: 'The ram pushes the pellet dose into the pre-burn chamber and the same plough that spreads the charcoal pushes it onto the bed. The plough stroke ends near the middle of the bed.',
        good: 'Nothing extra to build: the gate, lift, ram and plough are already there for the charcoal.',
        bad: 'Pellets only reach the back half of the bed. The front half of every skewer gets no flame, only the coals.' },
    ] },
];
