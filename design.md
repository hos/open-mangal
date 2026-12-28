# Open Mangal — concept design v0.2

Date: 2026-11-27; v0.2 brought in line with the 3D simulator (`sim/`) on 2026-11-29. On 2026-12-01
the exhaust fan and duct became the restaurant's: our hood ends at a collar (§11), and our own airflow
switch on that collar holds every fire when their exhaust stops (§7). Status: concept
for discussion, nothing built or tested; use it at your own risk (`DISCLAIMER.md`). Market survey of existing machines is in `research.md`.

Goal: a fully automatic, modular **charcoal** mangal. Every skewer has its own
cooking profile (rotation speed and mode, height, time), all settings adjustable. An automatic
coal unit feeds, lights, holds heat and cleans itself into an ash container — a person only swaps
containers. Modules combine into mangals of different sizes. Raw skewers wait in a store sorted
by lanes (meat, vegetables); the machine recognises them, puts them on the fire and takes them off
when done. Orders come in through an API, e.g. "3 pork + 2 veg".

---

## 1. What we learned before designing

### 1.1 How people actually cook shashlik / khorovats
| Practice | Typical values | What the machine must copy |
|---|---|---|
| Burn charcoal down before cooking | Coals covered in white ash, no flame | **Pre-burn fresh fuel away from the meat**, only push finished embers under it |
| Distance meat → coals | ~15 cm general advice, 10–12 cm Caucasian style | Per-skewer height **125–250 mm** range (lowest = skewer just over the firebox rim) |
| Piece size | 3–5 cm | Profiles keyed to piece size |
| Turning | every 1–3 min by hand; or continuous | Continuous (1–6 rpm) **and** step-and-dwell modes |
| Time | pork 15–30 min, chicken 10–25, lamb up to 40–50 (sources disagree), veg ~10–15 | Profiles are phases, finish on doneness, time is a cap |
| Flare-up handling | Splash water/wine/marinade on coals, lift skewers, shift them aside | Flame detection → lift + fast spin + water mist at the spot |
| Boosting heat | Fanning (веер, hair-dryer) | Under-grate fan with PWM |
| Doneness check | Cut a piece, look at juice colour; probe | Thermal + colour model, probe for calibration |

Sources: meduza.io/cards/myaso-na-shampurah-kak-eto-delaetsya, lifehacker.ru/kak-zharit-shashlyk,
vokrugsveta.ru (chef tips), aif.ru/food/pro/5_sekretov_vkusnogo_shashlyka.

### 1.2 Lessons from existing machines (details and links in research.md)
- **Electric skewer makers** (Kitfort, Endever, Redmond; vertical coil, ~3 rpm, 3–6k ₽): no
  char, no smoke flavour — the reason to stay with charcoal.
- **Clip-on rotators and motor mangals** ($40–400): rotation alone is not valued; cheap motors stall.
  → use geared steppers with stall detection.
- **Restaurant rotating mangal GGM KHGE15H** (15 skewers, one 40 W motor, ~€2.5–3k): all
  skewers share one speed and height. → our per-skewer drive is the real difference.
- **Cypriot foukou rack**: skewer ends sit in notched wheels of a gear train. → we borrow the
  notched wheel as the drive coupling, so a robot can drop a skewer in from above.
- **Masterbuilt Gravity / pellet grills**: hopper + fan + PID + app works; jams come from
  irregular fuel. → **uniform fuel only** (coconut-shell cubes or extruded briquettes).
- **Pellet boilers** (Rika, Edilkamin AshKontrol): timed cleaning — stop, cool, tilt/sweep grate,
  ash auger to bin, relight. Hot-surface ceramic igniters + fan. → our coal unit is a slow
  pellet burner for charcoal.
- **Josper mangal**: ~22–24 kg charcoal/day for 1.3 m → ~2–3 kg/h. → ~0.6–0.8 kg/h per 36 cm module.
- **E-Mangal (Habr)**: jam detection + water tank + coal thermocouple, but no heat control.
- **Yari Club yakitori robot, conveyor kebab grills**: commercial robots exist but load by hand.
- **HeaterMeter / PiFire (MIT)**: open PID fan code to reuse.

---

## 2. Concept in one picture

```
            ┌─── hood + filters + signal tower + collar to the restaurant's duct ───┐
            │      thermal + colour cameras (air-purged windows)                    │
  ══════════╪══════ gantry rails (X, rack & pinion, one piece per module) ══════════╪═══
            │   [fork gripper Z]                                                    │
 ┌──────────┴┐ ┌───────────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌───────┐ ┌──────────────┐
 │ FRIDGE F1 │ │ FRIDGE F2 │ │GRILL │ │GRILL │ │GRILL │ │FLAME │ │ PASS  │ │ TOPPINGS (T) │
 │ meat│veg  │ │ meat│veg  │ │  G1  │ │  G2  │ │  G3  │ │GRILL │ │12 warm│ │ strip, tray, │
 │ 2 snake   │ │ 2 snake   │ │4 slot│ │4 slot│ │4 slot│ │  G4  │ │places │ │ toppings,    │
 │ racks =156│ │ racks =156│ │coal  │ │coal  │ │coal  │ │+flame│ │screen │ │ sauces,      │
 │ skewers   │ │ skewers   │ │unit  │ │unit  │ │unit  │ │ kit  │ ├───────┤ │ label        │
 │           │ │           │ │ash ▭ │ │ash ▭ │ │ash ▭ │ │ash ▭ │ │ctl bay│ │              │
 │compressor │ │compressor │ │fuel ▭│ │fuel ▭│ │fuel ▭│ │fuel ▭│ │water  │ │              │
 └───────────┘ └───────────┘ └──────┘ └──────┘ └──────┘ └──────┘ └───────┘ └──────────────┘
  E-stop 2                      front drawers: ash (upper), fuel (lower)     E-stop 1
```

The line is built from **modules bolted side by side**, left to right: fridges → grills (flame
grills last, next to the pass) → pass → add-ons. Each module brings a link plate (bolts, power + CAN
connectors, a water quick-coupling), levelling feet and its own piece of the robot rail and hood.

| Module | Width | Contents |
|---|---|---|
| **F — fridge** | 800 mm | Insulated stainless cabinet 800 × 1000 × 1330 mm (up to just under the robot rail). Two sealed chambers (meat / veg) with an insulated divider, a **snake-chain rack of 78 cradles** in each (156 per fridge), a 130 mm sliding pick hatch per chamber, one compressor in the plinth plus an evaporator, fan and valve per chamber — §3.5 |
| **G — grill** | 360 mm | 4 skewer slots (own turning + own lift each); every slot drive sits below the bed line in a closed, fan-cooled drive box under the front lip, so the operator sees the whole bed from the front; coal unit: front fuel drawer (~15 kg), fuel lift, feeder ram, pre-burn chamber, igniter, plough, shaker grate, blower + damper, ash funnel into a front ash drawer; mist and emergency water nozzles; module controller — §3.2, §3.3 |
| **G — flame grill** | 360 mm | A grill plus the flame kit: pellet compartment in the fuel drawer, pellet gate, level sensor and pellet thrower — §3.3a |
| **P — pass** | 360 mm | 2 tiers × 6 = **12 heated places** with LEDs, kept at 60–70 °C by heater pads; output port to the add-ons. Its base is the **control bay**: water tank, pump and pressure tank (a second one is optional) at the bottom, electronics on a sealed shelf with a filtered fan, E-stop on the front, touch screen on a post — §3.5, §3.7 |
| **T — toppings** (add-on) | 1200 mm | Strips cooked skewers into trays and adds toppings, spices and sauces by weight — §3.6 |
| **Gantry** | spans all | 2 HGR20 rails, M1.5 rack (one piece per module), closed-loop NEMA23 for X, ball-screw Z, fork gripper — §3.4 |
| *C — cabinet* | *300 mm* | *First design only (Versions tab): a separate cabinet at the left end for computer, power and water. The default puts all of it under the pass instead, so the line is 30 cm shorter.* |

Sizes (module lengths; the hood and rails overhang a little):

| Line | Skewers on the fire | Raw skewers stored | Length | Materials (§8) |
|---|---|---|---|---|
| 2G + 1 fridge (home / terrace) | 8 | 156 | 1.88 m | $25,536 |
| 4G + 2 fridges (café) | 16 | 312 | 3.40 m | $47,087 |
| **4G + 2 fridges + toppings** | **16** | **312** | **4.60 m** (outer 4.76 × 1.30 × 2.54 m, to the top of the exhaust collar) | **$54,317** |
| 8G + 2 fridges (restaurant) | 32 | 312 | 4.84 m | $73,648 |
| 8G + 2 fridges + toppings | 32 | 312 | 6.04 m | $80,790 |

Throughput at ~20 min a skewer: 8 → ~24/h, 16 → ~45/h, 32 → ~90/h. Two fridges hold ~7 h of
service for a 4G line.

The interactive 3D in `sim/` is the reference drawing for every size and position in this document.
The PNG diagrams in `diagrams/` show the first concept (rear fuel cartridge, ash screw, one magazine)
and are **out of date**.

---

## 3. Mechanics

### 3.1 The skewer (a standard part — everything depends on it)
- Flat stainless (AISI 430/304) blade 10×2 mm — meat cannot spin around it. Overall ~620 mm.
- Meat zone 400 mm in the middle; bare 50 mm at each end for the gripper hooks.
- **Handle end**: 8 mm square section (sits in the drive wheel notch) + stainless collar + flat tab
  with a **laser-engraved DataMatrix** (skewer ID; survives fire and dishwasher). Colour silicone
  ring optional for humans.
- **Tip end**: round 6 mm section resting in the rear V-notch.
- ~340 skewers for a 4G line with 2 fridges (312 in the fridges + 16 on the fire + 12 spare), plus a
  washing round.

### 3.2 Skewer slot (×4 per module)
**Open front (changed 2026-12-01).** The operator has to see the meat and step in at any time, so
nothing of the slot drives stands between the operator and the bed any more. All lift and turning
drives sit **below the bed line** in a closed **drive box** under the front lip (y 535–850 mm, 136 mm
deep, behind a removable service panel). Above the box the front is open up to the glass doors; the
only parts there are the four skewer heads.

- **Mast and head**: each slot has a 20 × 20 × 1.5 mm 304 square-tube mast (250 mm) that rises
  through a PTFE-wiped slot in the box top. On top, a welded 2 mm head plate carries the **notched
  Ø60 mm drive wheel** (module 2, 28 T, foukou idea) on a stub shaft, a 14 T brass pinion that drives
  it (2:1), and a 1:1 stainless bevel pair (KHK SUMA1-20) in a small housing.
- **Lift**: inside the box each mast rides an MGN12 rail (250 mm) on an 18 mm backing bar, held 6 mm
  off the box's back wall, and is lifted by its own NEMA17 under the motor deck through a **Tr8×2**
  lead screw (250 mm, KFL08 bearing at the top). Travel 125–250 mm above the bed at 25 mm/s (~5 s end
  to end); 125 mm is the lowest because the skewer then lies just over the firebox rim (below).
- **The lift is self-locking.** The screw is a single-start Tr8×2 (304 stainless, 2 mm lead, ~5°
  lead angle, under the ~9° friction angle of its brass nut), so the skewer's weight cannot turn it:
  on a power cut or an E-stop every skewer stays at its height. (Changed on 2026-11-29 from a T8×8,
  whose 8 mm lead back-drives.)
- **Rotation**: a NEMA17 with a 1:27 planetary gearbox hangs under the mast foot and rides with it.
  A 6 mm shaft runs up inside the mast to the bevel pair, and from there to the pinion on the wheel:
  0–10 rpm, any angle. Before load/unload the wheel parks **notch-up**, so the skewer drops in from
  above.
- **Deep pit (changed 2026-12-01, replaces the comb).** The firebox is a closed pit: the coal top
  sits **110 mm under the rim on all four sides** (rim at 970 mm, coal top at 860 mm), and the front
  wall is **solid up to the rim** with a rolled, inward-turned top edge. Nothing passes through any
  wall, so no coal can roll, slide or be pushed out toward the operator. The back baffle and the
  pre-burn roof also end at the rim. The price is the lowest cooking height: the skewer has to lie
  over the rim, so the lowest is **125 mm** over the coals (was 60 mm with the comb), which is still
  the 10–12 cm of the Caucasian style (§1.1). Sparks and popping embers can still jump the rim, as on
  any open mangal.
- **Carriage**: a 6 mm 304 bar welded under the head plate, bent as a **crank**: it runs under the
  drive wheel, steps up over the front rim beside the skewer (outside the wall at z 300 mm, inside at
  266 mm), drops back into the pit and runs under the food to the rear V-notch that holds the skewer
  tip. It is carried only at the front, so it is a cantilever. At the lowest height the skewer rod
  clears the rim, the baffle and the pre-burn roof by ~9 mm (checked in the 3D).
- **Jam detection**: TMC2209 StallGuard on the turning and lift motors (it works only in the quiet
  StealthChop mode, so it has to be tuned per motor and speed) + skewer-present via torque.
- **Drive box**: an 80 mm 24 V fan behind a louvre in the service panel blows filtered room air into
  the box, so air leaks *out* of the four mast slots and keeps ash and smoke out. A 12 mm
  ceramic-fibre strip on the firebox front wall faces the box's back wall. The box also holds the
  module board and drivers. Only the 8 slot motors live here. The ram, plough and fuel-lift motors
  sit at the **uncooled rear** outside the back wall, and the grate motor under the bed (§3.3, open
  risk in §10).
- **What it costs**: per slot +$55 for the mast and +$110 for the head drive, so **+$660 per grill**
  and +$2,640 on the 4G line (§8).

### 3.3 Coal unit (one per grill module — the "automatic coal module")
Works like a slow pellet burner for charcoal. Everything a person touches is at the front.

1. **Fuel drawer** (front, bottom): a 304 stainless tray ~300 × 820 × 180 mm on full-extension
   slides, with a sight glass and a ToF level sensor. Holds **~15 kg** of uniform fuel (coconut-shell
   cubes 25 mm or extruded briquettes) — about 20 h at ~0.7 kg/h. Staff pull it out and tip a bag in,
   in place: nothing hot to lift, nothing to reach behind. On a flame grill the left quarter is the
   pellet compartment, leaving ~11 kg.
2. **Fuel lift**: a small bucket elevator in a sealed casing at the back-left of the module. Its boot
   sits behind the drawer's rear gate; it carries cubes ~1 m up and drops them down a short chute into
   the ram channel's inlet hopper. NEMA17 gearmotor at the head. **As drawn the casing is only
   70 × 80 mm, too narrow for real buckets on both chain runs (~100 × 180 mm needed), and a wider one
   does not fit beside the ram channel** — open (§10).
3. **Feeder ram**: NEMA23 + Tr12 screw at the rear push a metered charge along a 210 × 60 mm channel
   into the pre-burn chamber. When extended, the ram plate closes the inlet → **no burn-back into the
   lift** (the Masterbuilt failure).
4. **Pre-burn chamber** (rear of the firebox, ~310 × 180 mm behind a baffle, 310S 3 mm): **ceramic
   hot-surface igniter** (Si₃N₄, ~300 W) + air from the module blower. Fresh fuel lights in ~5–8 min
   and burns 10–15 min until it is ash-covered — the human "wait for white coals" step. One of the
   three thermocouples sits here.
5. **Spreader plough**: a 310S blade on a rod through the back wall, moved by a NEMA17 + T8 400 mm
   screw outside the wall. Pushes ready embers from the pre-burn chamber onto the **cooking bed** and
   levels it. Its stroke ends near the middle of the bed.
6. **Cooking bed**: **shaker grate** of 9 cast-iron triangular bars (~24 mm across, 450 mm long)
   filling the ~310 × 450 mm bed under all 4 slots. A NEMA17 + crank under the bed (left side) rocks
   the bars → ash and fines fall through.
7. **Air**: 24 V blower low in the module → duct → servo damper → riser into the firebox under the
   grate. Blower PWM raises heat; closing the damper dims the coals (the open top can't be sealed, so
   the down-lever is weaker — height does the fine control).
8. **Ash**: a funnel under the grate drops the ash into a **front ash drawer** (304 tray
   ~260 × 460 × 130 mm, ~3 kg of ash) with a ToF level sensor, one per grill, directly above the fuel
   drawer. Staff empty it from the front when it is cold. There is no ash screw and no shared bin.
   The two drawers are ~65 mm apart with no steel shield between them. Instead (decided Nov 2026):
   - the **blower's intake** is a louvred slot in the frame cross-member between the two drawer fronts,
     so its air runs back through the gap under the ash drawer to the blower at the rear and carries
     the drawer's floor heat back into the fire (~15–20 W per grill — small, see §11);
   - a **hot-ash alarm** per grill: a Littelfuse 59140 reed switch on the right frame wall with its
     magnet on the drawer (tells the controller the drawer is out), and a 100k glass-bead NTC probe
     (rated 300 °C) in a 4 mm 304 sleeve, pressed on the drawer's back wall by a small leaf spring.
     Above 80 °C the tower turns amber; if the drawer is pulled while hot, the buzzer sounds.
   The ash drawer's radiation down onto the fuel drawer is not blocked (§10 risk 7).
9. **Water at the fire**: a mist manifold with 4 nozzles over the bed for flare-ups (24 V solenoid
   at the back) and a full-cone **emergency nozzle** at the back wall. In the default pressure version
   each emergency nozzle also has its own pipe from the red hand valve, so stored water reaches the
   fire with no power at all. How much each bed gets depends on the pressure tanks (§3.7).
10. **End of shift**: burn-off → blower off → cool → shake the grate empty into the ash drawer.

Daily human tasks: fill the fuel drawers, empty the ash drawers, load the fridges, wash skewers.

Heat-control hierarchy:
- **Module level** (slow, minutes): bed temperature setpoint by blower + damper + feed rate.
- **Skewer level** (fast, seconds): height and rotation per profile.
- **Emergency**: water mist + lift; drench nozzle; hand valve with no power.

### 3.3a Flame grill — open flame on demand (two module types)
There are two grill module types: the normal grill (coals only) and the **flame grill**. A line takes any
mix; the sim's default is one flame grill, next to the pass (View → Flame: none / 1 / 2 / all).

The flame grill is the normal grill plus a **flame kit** (~$174 with the pellet thrower, ~$58 without):
- **Pellet compartment** in the left quarter of the front fuel drawer (~4 kg of 6 mm wood pellets,
  ≈ 25 bursts), behind a divider, so the drawer holds ~11 kg of charcoal instead of 15. Refilled
  from the front with the charcoal — nobody reaches over the hot grill. ($25)
- **Pellet gate + servo** at the back of the compartment, opening into the existing fuel lift's boot.
  It lets ~75 g/s through, so a 150 g dose takes ~2 s; the level sensor counts the dose off. ($18)
- **ToF level sensor** over the pellets. ($15)
- **Pellet thrower** (new design, ~$116): a **flap + micro servo** in the lift head ($16) that sends a
  pellet dose down its own **stainless chute** ($12, 23° fall) instead of into the ram channel, and a
  **Ø60 mm paddle disc** with 4 vanes ($50, a custom 310S part) just above the back baffle, between the two middle
  skewers, spun by a **24 V brushless motor in a heat hood** ($38) about 14 cm over the coals.

**Getting the pellets under the whole skewer is the hard part.** A skewer's food runs from z ≈ −0.135
to +0.25 m (the bed is −0.16 … +0.29).

*First design — plough only.* The gate drops the dose into the lift → the ram pushes it into the
pre-burn chamber → the plough tips it onto the hot coals at once. The plough stroke ends near the
middle of the bed (blade face at z ≈ +0.05), and the ram channel sits right of centre, so the pellets
end up as a ridge across the **back half, mostly on the right**. The front half of every skewer gets
no flame, only the coals (the sim measures and shows this: ~0 % flame under the front half).

*New design — pellet thrower.* For a burst every skewer place on that grill first rises to the top
(250 mm, ~6 s), so the carriages are above the pellets' flight (apex ≤ ~1.02 m, carriage bars at
~1.035 m). The flap swings, the gate opens, and the pellets slide down the chute onto the paddle,
which ramps from ~0.4 to ~2.3 m/s tip speed over the ~2 s the dose takes: the first pellets land near
the back, the last ones at the front, over a ±45° fan. What really happens (sim, each pellet on its
own ballistic path): landing is **uneven** — thin in the two back corners next to the paddle and in a
strip just in front of the baffle; the slowest pellets hit the baffle and fall into the pre-burn
chamber; pellets pile up along the side walls and against the front wall. With the deep pit (rim
110 mm over the coals) none clears the front wall even at full speed (sim: 0 of 20,000 throws; with
the comb ~0.9 % did). Every burst costs the food up to ~5 s up and ~5 s back down. The motor in the heat
is the most likely part to fail; it needs the hood and a little blower air. Clearances to the middle
skewers' carriages are tight (~1–1.5 cm).

**Catching.** A pellet catches only if the coals under it are glowing: ~20 s at a 650 °C bed with
the blower at 100 % (it runs at 100 % while pellets wait to catch), longer on a weaker bed, faster
next to a pellet already burning, and **never below ~330 °C** — on a cold or dead bed the pellets just
lie there dark until it is hot again. Each burning pellet gives ~3 min of flame, then chars out; the
flame stands only over the patches where pellets burn, so each skewer gets only the flame under its
own food. More is dosed only while a skewer still needs flame. The burnt pellets leave ~20 % of their
weight as embers, which join the coal bed (the coal ram is held back while pellets ride the lift and
while a burst runs or is due within 4 min, so the leftover heat is used, not wasted).

Flame and the flare-up mist: the mist stays off for food in its flame phase (dripping fat just feeds
the wanted flame); food on that grill that does not want flame is lifted out (250 mm) while it burns.
The emergency water and its lever work exactly as on a normal grill and cancel any burst.

### 3.4 Robot (one gantry per line)
- **X**: rack and pinion on an aluminium beam along the back top edge + guide on the front, so
  the line can be any length (rack sections bolt on per module). NEMA23 closed-loop, ~0.5 m/s.
- **Z**: ball screw, 400 mm travel.
- **Fork gripper**: a beam parallel to the skewer with **two hooks** that lift the skewer under
  its bare ends, plus a servo clamp that holds it down during moves. No wrist needed — skewers
  are always parallel to the depth axis. One pick-place cycle ~10–15 s.
- Parks over the fridges (cool) when idle; rails sit outside the hot plume.
- **Front glass doors** with interlocks; the robot only moves at full speed when closed.

### 3.5 Fridge modules and pass
- **Fridge module**: an insulated stainless cabinet 800 × 1000 × 1330 mm, just under the robot's
  carry height, split into **two sealed chambers** (meat / veg) by a 36 mm insulated divider with a
  drip tray under each rack. Each chamber is set to meat or vegetables on the screen (switch it when
  the chamber is empty), so raw meat never drips on vegetables. **One DC compressor in the plinth**
  feeds an evaporator, fan and solenoid valve in each chamber, so each holds its own temperature.
- **Snake-chain rack** (default): in each chamber two stainless 06B roller-chain loops (~4.4 m each)
  run down and up the chamber twice round 10 small 9 cm sprockets, with **78 cradles** hanging level
  between them, so cradles fill the whole chamber, not just its edge. One cradle holds one skewer by
  its bare ends. 2 chambers = **156 skewers per fridge**. The top turns sit on short stub axles, so a
  hanging skewer passes over them. *First design* (Versions tab): one big loop round two 28 cm wheels,
  42 cradles per chamber, 84 per fridge.
- **Pick hatch**: the robot reaches in through a 130 mm hatch per chamber that slides sideways on a
  24 V linear actuator (nothing swings up into its path, and little cold escapes). It opens only for
  picks.
- **Any cradle takes any product of its chamber's kind.** Staff load whatever mix sells through the
  front glass door into any empty cradle. The camera over each fridge reads each handle's code and
  checks the product as it goes in, so the controller knows what sits in every cradle.
- **Picking**: the rack turns the shortest way until the wanted skewer is at the top, under the hatch
  — up to ~16 s for the furthest one on the snake rack (8 s on the big loop). The rack starts turning
  while the robot is still travelling, so the wait is usually hidden. The planner takes whichever
  skewer of the right product the racks reach fastest.
- **Drive**: a NEMA23 (76 mm, 2.8 A) + NMRV30 1:20 worm gearbox per rack, an inductive home sensor for
  the zero; cradle position is counted in steps and re-checked by the camera at each pick. **The worm
  is not self-locking at 20:1** — the rack holds still only while the motor is powered — and the
  2.8 A motor needs a stronger driver than a TMC2209 (§10).
- **Cradle spacing is too tight** (open, §10): 78 cradles on ~4.4 m of chain is ~56 mm apart, about
  the width of a loaded skewer (50–60 mm of meat), and the hanging skewers swing closer at each 9 cm
  turn, so pieces may touch or jam.
- **Restock suggestion**: from recent sales the screen proposes what to load into the empty cradles
  ("load 9 pork, 2 veg"); `/v1/menu` reports stock per product.
- **Food safety**: raw meat stays ≤ 4 °C; the time each skewer spent in the fridge is logged.
- More stock: bolt on another fridge module (+156); the gantry reaches it like any module.
- **Pass**: a heated stainless shelf on **2 tiers × 6 = 12 places**, each with a V cradle; silicone
  heater pads (with NTC) under the tiers keep it at 60–70 °C. LEDs show which order is
  complete. The pass end wall is the **output port** to the add-ons. With the toppings module fitted,
  skewers for plated orders go straight to that module's own heated 3-place input shelf; the pass
  keeps the skewers-only orders and takes plated ones only when that shelf is full. If the pass is
  full, finished skewers wait on the grill (and the signal tower goes red).

### 3.6 Add-on modules after the pass — first one: toppings

The pass ends in an **output port**. Anything that finishes a plate bolts on there, one module after
another, left to right. The first is the **toppings module** (1.2 m): it takes cooked skewers off the
pass and puts out a filled, labelled tray with the plate a guest expects in Armenia, Turkey,
Azerbaijan or Georgia.

**What it does, in order**
1. **Strip.** The gantry drops a cooked skewer for a plated order on the module's own heated
   **input shelf** (3 places, §3.5); a walking beam steps it into a cradle that holds it by both
   ends. The tip drops onto a rest, a pusher plate slides along the blade, and the pieces fall into a
   tray below in a neat row. The empty skewer goes into a bin (40) for washing. No commercial
   de-skewering machine exists (the closest is patent US8495952), so this one is ours to build; it is
   the simplest part of the module.
2. **Tray.** A tray drops from a stack of 60 and gets an order label. It holds 3 skewers.
3. **Toppings.** Six chilled toppings over the belt — onion rings, parsley + cilantro, pickled
   cucumbers, pickled peppers, tomato + cucumber, pomegranate seeds — each with a doser that
   **pushes** the food out rather than waiting for it to fall: a chilled trough with a slow screw
   and a spinning comb for the sticky ones (onion, both pickles), a short cleated belt and a comb
   for the herbs, and a paddle drum for tomato + cucumber and pomegranate. Each stops when the
   scale under the tray reads the target. (*First design*: a drum doser for all six.)
4. **Spices.** Two shakers: sumac, chilli flakes.
5. **Sauces.** One six-way nozzle fed by six pumps from 5 L bags: ketchup, mayonnaise, garlic
   yoghurt (matsun), spicy tomato (adjika / ezme), pomegranate (narsharab), sour plum (tkemali).
6. **Check and hand-out.** A camera checks the plate, the pickup display shows the order number, and
   the tray waits at the far end — or goes on through the next port.

**Recipes** are data the order carries, not machine settings. Presets: Armenian (onion, greens,
pickles, sumac), Turkish with ezme, Azerbaijani (pomegranate + narsharab), Georgian (tkemali), street
box (ketchup, mayo, garlic), or skewers only. The API takes a preset or any custom mix per order.

**The add-on standard.** Every later module (lavash wrap, lidding, bagging, a second sauce bank)
follows the same five rules, so the line grows without redesign:
- **Same shell and link plate** as every other module, carrying its own piece of the robot rail.
  Its own controller board on the line's CAN bus; the module is self-contained.
- **Standard tray in, standard tray out** through the output port, at the same belt height
  (860 mm) and the same side. A module that does not touch a tray lets it pass.
- **Every station works the same way:** stop the tray, lift it onto a load cell, dose until the
  target weight, confirm, lower, release. Weight is the proof each step happened; it is logged per
  order.
- **The order carries its plan as a list of steps** (`strip`, `dose onion 40 g`, `sumac 1.5 g`,
  `adjika 30 ml`, later `wrap`, `lid`). Each module does the steps it knows and passes the rest on.
- **The tray label and camera follow the tray**: any module can read which order it holds and
  check its own work.

**Hard parts, honestly**
- Wet foods (raw onion, pickles) clump and stick; they are the hardest to dose by weight. Expect
  a wider spread per dose than dry items; augers with a vibrating chute and a short re-dose are the plan.
- Adjika, tkemali and narsharab do not come in pump-ready bags; they have to be decanted into
  bag-in-box liners each day.
- Greens wilt; the hopper well is chilled (evaporator + fan), and stock is checked by weight.
- Hygiene: hoppers and the strip cradle must come out without tools for daily washing.

Prior art for automatic ingredient dosing: Chowbotics Sally (salad canisters), Hyphen and Sweetgreen's
Infinite Kitchen (bowls on a conveyor, dosed by weight), Picnic (pizza toppings), Karakuri. None of
them takes food off a skewer.

**Cost:** about **+$7,142** in materials (sourced in `sim/`; the cabinet at $2,000, the three
screw-trough dosers and six sauce pumps at $660 each and the eight weighing stops at $520 are the
biggest items; the custom-built prices are the least certain, and five of its parts are still
unconfirmed, §10). A 4G line with 2 fridges and toppings is **$54,317**, or ≈ $70,612 with a 30 %
reserve.

### 3.7 Water, control bay and signal tower
- **Water** (in the bay under the pass): a 22.7 L food-grade tank (ICON WT2474, 203 × 305 × 406 mm,
  standing on its end at the back) and a 24 V diaphragm pump with a pressure switch feed every grill
  through the module link couplings: the mist nozzles for flare-ups and the emergency nozzle over
  each bed.
- **Pressure tank + hand valve** (default; Versions tab "Emergency water"): a 16.7 L pre-charged
  diaphragm pressure tank (Water Worker HT-4B, Ø279 × 391 mm, 5.3 kg with its stand, 1.5 bar air)
  stands in a steel ring on legs over a ¾" stainless pipe along the bay floor, connection down.
  While there is power the pump keeps it at 3.9–4.8 bar. If the power or the software dies, staff
  pull the **red hand valve** on the front of the pass (brass ball valve, 0–6 bar gauge, check valve
  so the pump never drains it): the stored **~8.2 L** (16.7 L × (1 − 2.51 / 4.91), counted from the
  lowest pressure, 3.9 bar) goes to every grill through its own stainless pipe, with no electricity
  at all. A **relief valve** (½", 5.2 bar) sits on the same pipe with no shut-off between it and the
  tank; the tank's maker requires one. Yearly air-pressure check.
- **Second pressure tank** (option, **+$170, +5.3 kg**; Versions tab "Two pressure tanks"): the same
  tank in the free place next to the first, joined by a tee and a union on the same pipe. Nothing
  else changes, so it can be added later. It doubles the stored water to ~16.4 L.

  | Line, power cut, valve pulled | One tank (default) | Two tanks (option) |
  |---|---|---|
  | 2 grills | ~4 L each: fires out | up to ~8 L each: fires out |
  | **4 grills** | **~2 L each: partly wet, still smouldering** | **~4 L each: fires out** |
  | 8 grills | has two tanks already: ~2 L each, still smouldering | the same; no place for a third |

  A bed is counted as out after **3 L. That number is an estimate, never tested** (§10 risk 22). A
  bed that got less stops cooking but keeps smouldering for hours and gives off carbon monoxide; the
  machine will not restart it until it has been flooded fully. After a power cut the pump refills
  the pressure tanks from the water tank (~2 min for one, ~4 min for two).
- *First design*: tank + pump only. The E-stop still stops everything and with no blower the beds
  fall below cooking heat in a few minutes, but they smoulder for hours, and nobody can put them out
  with the machine's own water during a power cut.
- **Control bay** (default; no separate cabinet): the computer, power supplies, switchgear and safety
  relay sit on a sealed stainless shelf above the water, with a filtered fan and an insulation sheet
  under the warm pass. The 10" touch screen is on a post on the pass, the **E-stop** on the pass
  front, and a **second E-stop** at the fridge end of the line, wired into the same safety relay. The
  bay depends on its fan and filter staying clean (it lives next to the grills).
- **Signal tower**: a 24 V red / amber / green stack light with an 85 dB buzzer on a short pole on the
  hood, so staff see it across the kitchen. Green = running fine; amber = something needs doing soon
  (fuel or pellets low, ash drawer full, stock low); flashing red + buzzer = act now (pass full, fire
  out, flare-up with no water). The screen says what to do. It runs on the 24 V supply, so a power cut
  turns it off too: an outage is not announced by sound (a battery-backed buzzer would fix that).

---

## 4. Sensors

| What | Sensor | Where | Used for |
|---|---|---|---|
| Coal bed temperature | 3× type K mineral-insulated thermocouple + MAX31856 | Each grill: 2 in the bed, 1 in the pre-burn chamber | Module heat loop, ignition done, burn-out |
| Heat at meat level | Blackened copper-disc heat-flux gauge (thermocouple) | Each grill, at mid height | Real "heat on the meat", input to doneness model |
| Meat surface, flames | **Thermal camera** FLIR Lepton 3.5 (1 per 2 grills) | Hood, air-purged window | Per-skewer surface temp, flare-ups. It reads only up to ~400–450 °C, so a 650 °C bed saturates: it **cannot map the coals** as first planned (§10) |
| Browning, assortment, occupancy | Colour camera (Pi Camera 3 Wide): 1 per 2 grills on the hood, 1 over each fridge, 1 on the gripper, +1 with toppings | Hood, fridges, gripper | Browning index, meat/veg check, empty/odd skewers |
| Skewer ID | Same cameras read the DataMatrix on the handle | Fridge door + gripper | Which skewer is in which cradle; tracking each skewer |
| Rack position | Inductive home sensor + step count | Each rack | Which cradle is at the top |
| Rotation/lift jam | TMC2209 StallGuard | Slot motors | Jam → stop, alarm |
| Fuel level | ToF VL53L1X | Each fuel drawer | Refill warning |
| Pellet level | ToF | Each flame grill's pellet compartment | Counts each dose off, refill warning |
| Ash level | ToF VL53L0X behind a heat shield | Over each ash drawer | Empty warning. Unconfirmed: ash dust and heat will foul it; a load cell under the drawer is the suggested fix |
| Hot ash | Glass-bead NTC 100k (300 °C) on the drawer's back wall + Littelfuse 59140 reed switch | Each ash drawer | Amber over 80 °C; buzzer if the drawer is pulled while hot |
| Emergency water | Pressure switch (pump) + 0–6 bar gauge | Water bay | Pressure tank charged |
| Fridge | Temperature probe per chamber | Each fridge chamber | HACCP log, ≤ 4 °C |
| Safety | CO sensor, smoke, door interlocks, 2 E-stops, electronics-bay temperature | Control bay, pass front, fridge end | Shut-down chain |
| Calibration | Wireless probe (Combustion/Meater type) | Inserted by hand in test runs | Fit and validate the doneness model (needs a high-temperature model, §10) |

**Doneness without a probe in every skewer**: a per-skewer model estimates core temperature from
piece size (from the profile), measured heat flux, the surface temperature history from the
thermal camera and time on the fire (1-D heat equation for a 3–4 cm piece). Colour gives the
browning index. A skewer is done when its phases are over **and the estimated core ≥ target**. If the
profile's time cap comes first, it is **not served**: it parks at 250 mm, the red alarm goes off, staff
throw it away and the order gets a fresh one. In the 3D's model pork is through in ~24 min and chicken
(74 °C) in ~27 min, so both caps are 35 min; the earlier 25 min cap was too short for chicken to get
there. None of this is tried on real meat: it must be calibrated against probes per product, and a
staff probe spot-check stays part of the routine for food safety. Browning is shown but does not hold
a skewer back yet.

---

## 5. Electronics

Block diagram: `diagrams/electronics.png` (v0.1, out of date; the lists below are current).
In the API below, "magazine" means the fridge modules.

- **Main computer**: Raspberry Pi 5 8 GB + Hailo-8L AI HAT+ (vision) + SSD. Runs everything that is
  not real-time: API, planner, profiles, vision, logging, web UI. The Pi 5 has one PCIe lane and
  the AI HAT+ takes it, so the SSD has to be USB, not NVMe (§10).
- **Bus**: CAN-FD daisy-chained through every module (one cable + 24 V in each module
  connector). Plug a new module in, it announces itself with its position and slot count.
- **Module board** (custom PCB, same in every G): STM32G4 + CAN-FD transceiver,
  **12× TMC2209** (4 turning, 4 lift, ram, plough, grate, fuel lift — one per stepper), blower PWM,
  damper servo, 3× MAX31856, igniter SSR, mist and emergency-water solenoids, 2 ToF (fuel, ash), local
  E-stop input; on a flame grill also the pellet gate servo, the thrower flap servo, the thrower
  motor driver and the pellet ToF. **The NEMA23 ram motor takes 2.8 A, more than a TMC2209 gives
  (~2 A)**, so that axis needs a stronger driver (e.g. TMC5160 or an external DM542) — open, §10.
  **Safety lives here**: if the host is silent for 2 s, it raises all skewers to max height,
  stops feed, closes the damper and turns the igniter off.
- **Gantry board**: same MCU family, 2 closed-loop steppers + servo + end stops.
- **Fridge board** (one per fridge): 2 rack motors (NEMA23 2.8 A — they need stronger drivers than a
  TMC2209 too) + home sensors, 2 hatch actuators, compressor, each chamber's evaporator fan and valve,
  chamber temperatures.
- **Pass**: heater pads (with NTC) and the order LEDs, run from the control bay under it.
- **Power**: 230 V in → RCD + contactor (E-stop chain) → 24 V 600 W PSUs (2 for 4G + 2 fridges, 3 for
  8G) for motors, fans, the DC fridge compressors and logic, + switched 230 V for igniters and pass
  heaters (the exhaust fan is the restaurant's, §11). Peak ~2.5 kW for 4G (igniters only run a few minutes at a time).
- **Wiring in heat**: PTFE/silicone wire, ceramic terminal blocks near the firebox,
  thermocouple extension cable.

---

## 6. Software

```
 POS / delivery app / web UI
          │ REST + WebSocket (API keys)
 ┌────────▼─────────────────────────────── Raspberry Pi 5 ──────────────┐
 │ api      → orders, menu, profiles, status, events                    │
 │ planner  → which slot, when to start, robot job queue                │
 │ cook     → runs each skewer's profile, doneness model                │
 │ fire     → per-module heat loop, feeding, ignition, ash cycles       │
 │ robot    → pick/place sequences, collision-free paths                │
 │ vision   → thermal + colour: assortment, browning, flare-ups, IDs    │
 │ store    → SQLite: orders, skewer log, HACCP, alarms                 │
 │ internal bus: MQTT        hardware link: CAN-FD gateway              │
 └────────┬─────────────────────────────────────────────────────────────┘
          │ CAN-FD: setpoints down (height, rpm, mode, fan %), telemetry up
   module MCUs (real-time motion + safety)
```

- Language: Python 3 (asyncio) on the host; C on the MCUs. A **simulator** of the whole line
  (fake modules on the same bus protocol) comes first, so API and planner are developed before
  hardware exists.
- Works **fully offline**; cloud is optional (lesson from the June oven that died when its
  maker switched servers off).

### 6.1 Cooking profiles — every parameter adjustable
A profile is a list of phases. Each skewer gets a copy at load time and can be overridden live.

```json
{
  "id": "pork-neck-4cm",
  "product": "pork",
  "piece_cm": 4,
  "target": { "core_c": 71, "browning": 0.65, "max_min": 28 },
  "phases": [
    { "name": "sear",   "until": { "min": 3 },
      "height_mm": 90,  "rotation": { "mode": "step", "step_deg": 90, "dwell_s": 25 } },
    { "name": "cook",   "until": { "core_c": 64 },
      "height_mm": 140, "rotation": { "mode": "continuous", "rpm": 3 } },
    { "name": "finish", "until": { "core_c": 71, "browning": 0.65 },
      "height_mm": 110, "rotation": { "mode": "continuous", "rpm": 4 } }
  ],
  "on_flare": { "lift_mm": 60, "rpm": 8, "mist": true },
  "flame": { "mode": "off", "min": 2, "height_mm": 130 },
  "bed": { "preferred_c": 650 }
}
```

`flame.mode`: `off`, `always` (e.g. vegetables), or `order` (only when the order item asks with
`"flame": true`). On a flame grill the flame phase replaces the first phase; on a normal grill the
profile runs as written.

Line-wide flame settings: **no free flame place** → `wait` for one, or `coals` (cook on the coals);
**other food on flame grills** → `avoid` (only when the other grills are full) or `never`;
**pellets per burst** (g).

Rotation modes: `continuous` (rpm), `step` (angle + dwell — imitates hand turning),
`oscillate` (±angle), `hold` (stop at angle, e.g. fat side up). Starter profiles: pork, lamb,
chicken thigh, chicken wings, lula kebab, vegetables (pepper, eggplant, tomato), mushrooms,
potatoes with fat.

### 6.2 Planner
- An order should come out **all at once**: start times are scheduled backwards from the ready
  time (pork 20 min starts first, veg 12 min starts 8 min later).
- Slot choice: free slot, module bed temperature closest to the profile's `bed.preferred_c`,
  same products grouped in one module, shortest robot travel.
- Robot jobs are prioritised: unload done > flare-up evacuation > load.
- Flame food goes to a free place on a flame grill (one already flaming first). The burst is
  dosed when the robot sets off, so the flame is up as the skewer arrives; the skewer waits high
  (200 mm) until it is.
- Fuel: the fire loop pre-burns new charges ahead of demand (known from the order queue), and
  modules with no orders drop to an idle "keep-alive" bed to save fuel.

### 6.3 API (v1)
REST + JSON, auth by API key per client (POS, aggregator), `Idempotency-Key` header on POSTs.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/menu` | Products, how many raw skewers of each are free in the magazine, current ETA |
| `POST` | `/v1/orders` | Place an order |
| `GET` | `/v1/orders/{id}` | Order status + each skewer's state |
| `DELETE` | `/v1/orders/{id}` | Cancel (only skewers not yet on the fire) |
| `GET` | `/v1/status` | Modules: bed °C, fuel %, ash %, alarms; magazine °C |
| `GET/PUT` | `/v1/profiles/{id}` | Read/edit cooking profiles |
| `PATCH` | `/v1/skewers/{id}` | Live override (height, rotation, finish now) |
| `GET` | `/v1/magazine` | Every cradle: product, skewer ID, time in fridge; suggested mix to load |
| `POST` | `/v1/magazine/loaded` | Staff finished loading; camera results are confirmed |
| `POST` | `/v1/maintenance/{action}` | Start/stop shift, burn-off, ash cycle, swap mode |
| `WS` | `/v1/events` | Live events |

```http
POST /v1/orders
Idempotency-Key: 7f3c...
{ "items": [ { "product": "pork", "qty": 3 }, { "product": "veg", "qty": 2, "flame": true } ],
  "ready_at": "asap", "ref": "table-12" }

202 Accepted
{ "order_id": "ord_8K2", "status": "queued", "eta": "2026-11-27T19:42:00Z",
  "skewers": [ { "id": "sk_041", "product": "pork", "profile": "pork-neck-4cm" }, ... ] }

409 Conflict   (not enough raw skewers)
{ "error": "insufficient_stock", "available": { "pork": 1, "veg": 6 } }

422 Unprocessable   (more skewers than the pass holds: send smaller orders)
{ "error": "order_too_big", "max": 12 }
```

Every skewer of an order waits on the pass until its last one is off the fire, so an order starts using
pass places only when there is room for all of it. That way two half-finished orders cannot block each other.

Events: `order.accepted`, `skewer.loaded`, `skewer.phase`, `skewer.flare`, `skewer.done`,
`order.ready`, `order.collected`, `fuel.low`, `ash.full`, `alarm.*`.

### 6.4 Recognising the assortment
1. **At loading**: the camera at the fridge door reads the handle code and classifies the
   product (pork / lamb / chicken / lula / veg / malformed); staff confirm on the screen. The
   controller stores product + ID per cradle.
2. **Camera check at each pick**: the same classifier on the Hailo chip; mismatch → skewer goes
   to a reject spot and staff are told.
3. **DataMatrix** on the handle gives each physical skewer an ID for tracking and the HACCP log.

---

## 7. Safety and compliance (must-haves)
- **Never left alone.** A trained operator is always on site while the line runs. They watch rather
  than cook, and may step away for up to ~30 min, so the machine must make every fault safe by itself
  and call them back (signal tower + buzzer) — it cannot count on someone seeing smoke.
- Indoors: our hood ends at one exhaust collar; the **exhaust fan, duct, make-up air and fire
  suppression are the restaurant's**, built by their ventilation contractor to local code and to our
  published requirement (§11, "What the restaurant must provide"). We add a **CO detector**. Charcoal
  indoors is regulated in many cities — check before choosing the café version.
- **Exhaust airflow switch** (ours, $133 each, one per collar: one up to 4G, two on 8G): a Cleveland
  Controls AFS-222 differential pressure switch on a stand-off bracket beside its collar, with a ¼" probe facing into the collar's
  flow and a flush static tap, so it reads the air actually moving (a clogged filter or a stopped fan
  both drop it). If the reading stays under its set point **for 10 s** (0.05" WC on a 10" collar,
  0.10" on a 12": about two thirds of the required airflow, ~490 CFM for 2G, ~1,000 for 4G, ~2,000
  for 8G) the controller holds every fire: all blowers go to the
  5 % idle trickle, no feeding, no igniting, no new food, red tower + buzzer. It stays latched until
  the airflow is back 0.02" above the set point and staff reset it, also across a power cut. A broken wire reads as
  no airflow. **It cannot stop the smoke**: beds already lit keep smouldering (~350 °C after a few
  minutes, ~16 kW instead of ~35 kW for 4G) and with the exhaust off ~92 % of that smoke still
  spills until the beds burn down or the operator floods them (Emergency water). The CO detector is
  what senses the smoke in the room.
- Watchdog chain: host → module MCU → hard thermal fuses on igniters.
- Interlocked glass front; robot slows/stops when opened; two E-stops (pass front, fridge end).
- Hot ash: a stainless drawer per grill, emptied from the front only when cold. A probe on its back
  wall turns the tower amber over 80 °C and a switch sounds the buzzer if it is pulled out hot. It
  sits ~65 mm over the fuel drawer with no steel shield (§10 risk 7).
- Fire with no power: in the pressure-tank version, a red hand valve sends stored water to every bed
  with no electricity. One tank fully puts out 2 grills; on 4 grills it takes the optional second
  tank, and 8 grills are not fully covered by either (§3.7, §10 risk 22). Keep a fire extinguisher
  suited to charcoal and grease within reach whatever the version.
- Food: chilled fridges (≤ 4 °C), time-in-fridge limit, logged estimated core temperatures, probe
  spot-checks. Doneness model is **not** a food-safety certificate on its own.
- CE marking (Machinery, Low Voltage, EMC) if sold.

---

## 8. Cost estimate (materials, prototype quantities, USD)

Every number here comes from the sourced parts list in `sim/` (`sim/parts.js` + `sim/sources.json`,
Nov 2026 prices; the 3D shows the same totals), for the default design choices (snake racks,
pressure-tank water, no cabinet, add-on input shelf, push dosers, pellet thrower) and one flame grill.
34 of the 118 parts are still **unconfirmed** (§10), so treat those prices as a floor.

### Per grill module (G) — own parts
| Item | $ |
|---|---|
| Body + frame (with the drive box), firebox liner, insulation, ash funnel, drive-box fan | 1,865 |
| 4 slots: masts + head drives, carriages, drive wheels, lift + turning steppers, Tr8×2 screws, MGN12 rails, bearings | 1,300 |
| Coal unit: fuel drawer, fuel lift, ram, pre-burn chamber, igniter, plough, grate + motor, blower, damper | 1,558 |
| Electronics: module board, 12 drivers, 3 thermocouples + amplifiers, heat-flux disc, SSR, heat-proof wiring | 565 |
| Ash drawer, level sensor, hot-ash alarm | 174 |
| Mist and emergency nozzles + valves, hand-valve pipe | 123 |
| **Own parts per grill** | **5,585** |
| With its share of hood, doors, cameras, link kit, feet, power and skewers: **each extra grill** (average over the next two on a 4G line, with the second pressure tank and airflow switch a longer line needs) | **6,718** |
| Flame kit on a flame grill (pellet compartment, gate, level sensor, thrower) | +174 |

### Per fridge module (F)
| Item | $ |
|---|---|
| Insulated two-chamber cabinet with glass doors | 2,400 |
| Snake-chain racks, 2 × 78 cradles | 2,800 |
| DC compressor unit + 2 chamber evaporators, fans, valves | 1,140 |
| Divider + drip trays, 2 pick hatches + actuators | 440 |
| 2 rack drives, 2 home sensors, fridge board | 284 |
| **Own parts per fridge** | **7,064** |
| With its share of skewers (156), camera, link kit and feet: **each extra fridge** | **8,358** |

### 4G + 2 fridges + toppings, by group
| Group | $ |
|---|---|
| Grill bodies (4) | 7,460 |
| Skewer slots (16) | 5,201 |
| Coal units (4) | 6,232 |
| Flame kit (1 flame grill) | 174 |
| Water (tank, pump, pressure tank, relief valve, hand valve, nozzles) | 855 |
| Ash (4 drawers + hot-ash alarms) | 696 |
| Grill electronics (4) | 2,258 |
| Robot (gantry, gripper) | 1,209 |
| Fridges (2) | 14,128 |
| Pass | 935 |
| Hood (to the exhaust collar), airflow switch, cameras | 2,521 |
| Control (computer, screen, power, safety, doors, link kits, feet, signal tower) | 3,625 |
| Toppings module | 6,883 |
| Skewers (340) | 2,140 |
| **Total** | **54,317** |

### Totals (materials only)
| Line | Materials | With 30 % reserve | Weight |
|---|---|---|---|
| 2G + 1 fridge | $25,624 | $33,311 | 521 kg |
| 4G + 2 fridges | $47,175 | $61,328 | 970 kg |
| **4G + 2 fridges + toppings** | **$54,317** | **$70,612** | **1,153 kg** |
| 8G + 2 fridges | $73,806 | $95,948 | 1,462 kg |
| 8G + 2 fridges + toppings | $80,948 | $105,232 | 1,645 kg |

The optional second pressure tank adds $170 and 5.3 kg to a 2G or 4G line (4G + 2 fridges + toppings:
$54,487, 1,158 kg). An 8G line already includes two.

The first design (big-loop racks, tank + pump only, separate cabinet, shared pass, drum dosers,
plough-only flame) is cheaper — 4G + 2 fridges + toppings $50,594 — but holds 168 raw skewers instead
of 312 and has no water during a power cut. The old hand estimate in v0.1 (~$13–16k for 4G) was far
too low: the commercial hood, the two-chamber fridges and the checked fabrication prices make up
most of the difference.

Not included: engineering time (largest cost — rough guess 6–12 months for 2–3 people:
mechanical, firmware, software/vision), certification, and the restaurant's exhaust fan, duct and make-up air (theirs, §11). For
comparison: a non-automated 15-skewer rotating restaurant mangal is ~€2.5–3k; a doner robot
€7.5k; a burger robot was ~$60k.

These are **build costs, not selling prices**.

---

## 9. Recommended build order
1. **Bench module** (~$5k): one G module + controller, no robot. Proves the hard parts — coal
   feeding without jams, ignition, bed temperature control, ash removal, per-skewer
   height/rotation, and the doneness model against probes. Cook real batches.
2. **Robot + fridge**: gantry over the bench module, fork gripper, one fridge module,
   camera recognition. Simulator + API in parallel from day one.
3. **2G or 4G pilot** with the API wired to a real POS; run a few weeks of real service.

## 10. Open risks

The first five are the original risks; the rest were found by building the design in the 3D and
pricing every part (Nov 2026).

1. Coal unit: fuel jams, uneven bed, ash bridging — highest-risk mechanism, test first.
2. Doneness accuracy without probes — needs a calibration campaign per product, and a calibration
   probe that survives the heat (the MEATER Plus is rated only to 275 °C ambient).
3. Grease and smoke on cameras and rails — purged windows, scheduled wipe, rails outside plume.
4. Taste vs. lump charcoal: uniform fuel is required for automation; blind-taste against a
   traditional mangal early.
5. Regulations for indoor charcoal: listed commercial hoods are rated for gas and electric, not
   solid fuel; a solid-fuel hood has its own code (separate duct, spark arrest).
6. **Motors in the heat.** The ram, plough and fuel-lift motors sit at the uncooled rear, outside
   the back wall; the grate motor is under the bed; the thrower motor hangs ~14 cm over a 650 °C bed
   (~40 kW/m² of radiant heat) and its flap servo is rated only to 55 °C. Only the 8 slot motors
   have the cooled drive box. They need their own shields and air, or a move to the front.
   The heat model (§11) puts the thrower motor at ~300 °C and the flap servo at ~59 °C (both fail),
   and the rear and grate motors at 51–71 °C against ~80 °C.
7. **Ash drawer over the fuel drawer.** The ash drawer sits ~65 mm above the fuel drawer, and its
   slides are rated ~80 °C. Decided (Nov 2026): no steel shield. The blower now draws its air through
   the gap between the drawers, and a probe + drawer switch warn of hot ash (§3.3 item 8, ~$12 per
   grill). The heat model (§11) puts the ash drawer at ~56 °C, its slides at ~50 °C and the fuel
   drawer at ~27 °C in normal running, so the alarm stays quiet. **Still open:** the intake air
   takes only ~15–20 W, so a full drawer of hot ash at shutdown still radiates onto the fuel drawer
   and the slides unblocked; the alarm only warns staff, it does not cool anything. The sim has no
   end-of-shift hot shake-out yet, so that case is not shown.
8. **Fuel lift too narrow as drawn.** Its casing is 70 × 80 mm; buckets on both chain runs need
   ~100 × 180 mm, and a wider casing does not fit beside the ram channel. Needs a layout change.
9. **Motor drivers too weak for the big motors.** The NEMA23 ram motor and the two fridge rack
   motors take 2.8 A; a TMC2209 gives ~2 A. Those axes need a stronger driver (TMC5160 or DM542).
   The listed ram motor is also the wrong model (1.26 Nm, not 1.9 Nm), and the grate motor is too
   weak for an undesigned crank.
10. **Fridge rack drive not self-locking.** The NMRV30 1:20 worm can be back-driven; the rack holds
   still only while its motor is powered. A brake or a higher ratio is needed if a power cut must not
   let a loaded rack swing.
11. **Snake rack pitch.** 78 cradles on ~4.4 m of chain is ~56 mm a cradle, no wider than a loaded
   skewer (50–60 mm of meat): pieces may touch. Fewer cradles or a longer path.
12. **Fridge cooling and cabinet underpriced.** The compressor is too small for two chambers held at
   ≤ 4 °C with a hatch opening every pick; the cabinet price is far too low for its size; no listing
   was found for the chamber evaporators.
13. **Thermal camera saturates.** The Lepton 3.5 reads only up to ~400–450 °C, so it cannot map a
   650 °C bed; coal temperature comes from the thermocouples only.
14. **Computer.** The Pi 5 has one PCIe lane, already used by the AI HAT+, so NVMe has to become a
   USB SSD; the listed CAN-FD adapter has no confirmed Linux driver.
15. **Glass doors** of ordinary tempered glass facing a 650 °C bed: needs ceramic glass or a check.
16. **Signal tower** goes dark on a power cut: the outage itself is not announced by sound.
17. **Toppings module**: needs ~18 stepper axes (the board as priced has fewer), no confirmed label
   printer or sauce pump, and the chilled hopper well cannot be a bolt-on to the cabinet's own
   refrigeration.
18. **Only materials are costed.** The ~$54k for a 4G line leaves out engineering, assembly labour,
   testing and certification, so the real cost of a first machine is well above it.
19. **The exhaust depends on the restaurant.** Since 2026-12-01 the fan and duct are theirs (§11).
   If their system pulls less than we require, smoke spills: at half the requirement ~14 % of it goes
   into the room, with it off ~92 %. Our airflow switch (§7) now holds every fire within 10 s of
   their exhaust failing, but it cannot stop the smoke already coming off the lit beds: with their
   exhaust off ~92 % of it still spills until the beds burn down or the operator floods them. The
   switch itself is unconfirmed (the -121 model suffix, its 82 °C rating if the hood top heats up with
   the exhaust off). The hood itself is still unconfirmed as a listed solid-fuel hood.
20. **Open front: heat and the skewer heads (2026-12-01).** With the shield gone and the deep pit's
   solid front wall, the bed's radiation reaches the operator only over the rim (front share 15 % of
   the bed's radiation, ~0.46 kW per grill; the comb had let 25 % out). The skewer heads
   (wheel, pinion, bevel pair) sit 125–250 mm over a 650 °C bed, just in front of the rim, and are
   estimated at **~135 °C** at the top and **~175 °C** at the lowest height (kept at the earlier,
   cautious estimate; the rim now shades them partly): the bronze bushings (~220 °C), the gear grease
   and the set-screw threadlocker are near their limits. The drive box's back wall faces the firebox 2 cm away and is
   estimated at **~145 °C** even with the 12 mm fibre strip, which puts the rails at ~65 °C against
   ~80 °C. At the lowest height (125 mm) the carriage bar runs ~87 mm over the coal top, clear of
   the lumps. The open front also means hands can reach the skewers and the bed while
   heads move; the glass doors above do not cover it.
21. **Patents not checked.** Nobody has done a freedom-to-operate search. `research.md` §4 lists
   patents and applications on similar mechanisms (rotating skewers over a height-adjustable coal
   tray, automatic height control, thermal cameras for doneness); some may still be in force.
   Whoever builds, sells or imports a machine from this design has to check that for their own
   country — see `DISCLAIMER.md`.
22. **Emergency water is not proven.** 3 L per bed is our estimate, not a test: flood one real grill
   and measure. On a 4G line one tank gives only about two thirds of it; the second tank is an
   option (§3.7), and an 8G line stays short with two. The real flow with every nozzle open is not
   measured either. Water that does not boil off runs into the ash drawer (350 × 500 × 170 mm),
   which is not checked for holding it. A fire-safety specialist should review the whole system.

**Still unconfirmed parts (34 of 118)** — each is marked "suspicious" in the 3D part panel with the
reason:
- Grill: firebox liner, pre-burn chamber (310S is not on the online fab services' menus), shaker
  grate, grate motor, skewer head drive (shaft grade, bushing listing, brass pinion cutting, heat), feeder ram motor, fuel lift, thrower flap + servo, thrower motor, mist nozzles
  (flow too low), ash drawer, ash level sensor.
- Fridge: cabinet, compressor unit, chamber evaporators, snake rack, loop rack (first design).
- Shared: pressure tank (the tank is a listed product; its ring stand and strap are priced by
  estimate, and our 1.5 bar air charge is far below the maker's rule of 2 psi under the pump restart
  pressure, ~3.7 bar, so a specialist has to accept it), hood (not confirmed as a listed solid-fuel hood), exhaust airflow switch (model suffix,
  82 °C rating on a hood top that heats up when the exhaust stops; bracket and cable priced as
  estimates; collar speed not yet checked with a duct designer), thermal camera, NVMe SSD, CAN-FD adapter, switchgear,
  E-stop + safety relay, CO + smoke sensors, glass doors, module link kit, calibration probe.
- Toppings: cabinet, label printer, sauce pump, hopper-well cooling, controller board.

## 11. Heat and air (thermal plan — estimates)

Every figure here is an **estimate** from the 3D's live heat model (`sim/heat.js`), for the default 4G
line in steady running (650 °C beds, no power cut). Nothing has been measured. The 3D shows the same
model live in **View → Heat & air**.

**Method.** The fire is the sim's own: charcoal burn rate from the bed's energy and blower air, at
29 MJ/kg (pellets 17 MJ/kg). From there, simple balances:
- the bed's radiation (σT⁴ over the bed, with a view factor), split between food, skewer heads, glass,
  front and hood steel;
- the rising smoke as a Heskestad plume (the standard fire-plume correlation) at the hood face, which
  gives how much air the hood must take;
- each enclosure (drive box, ash drawer, rear motors, fridges, pass, electronics) as a lumped box with
  its heat in, its air or wall losses out, and a time lag.

**Per grill** (steady, no skewers): **~6.5 kW** of fire, **0.74 kg/h** of charcoal. With the
restaurant's exhaust at our requirement, about **70 %** goes out the hood and **30 %** into the
kitchen. The food takes **~5 %** of the line's heat with 3
skewers on; a full grill takes more.

**Airflows** (all drawn in the 3D, coloured by temperature):
- primary air: intake slot between the drawers → under the ash drawer → blower → ash pit → under
  the grate;
- smoke plume: bed → skewers → hood → collar → the restaurant's duct and fan;
- spill: the part their exhaust cannot take rolls out under the front lip of the hood;
- room air drawn in under the hood front;
- drive box: louvre → box fan → board and skewer motors → out through the mast slots → up past the
  skewer heads;
- rear: a slow natural draft up the hot back wall, past the lift, ram and plough motors;
- fridges: the evaporator loop in each chamber, warm air in at the pick hatch, and the condenser
  through the plinth;
- pass: warm air off the heated shelves and out of the open front;
- electronics: one fan in, no outlet;
- toppings: the chilled well and its condensing unit.

**Hood and the restaurant's exhaust.** Our hood ends at round collars on its top, each seam-welded
into one 360 mm hood segment, so 12" (305 mm) is the biggest that fits between the bolted joints.
They are sized so the required air moves at ≤ 10 m/s (~2,000 fpm, a usual grease-duct speed —
**not yet checked** with a duct designer): **one 10" (254 mm) for 2G, one 12" (305 mm) for 4G, two
12" for 8G** (over grills 2 and 6). That speed also gives our airflow switch a clear reading (0.12"
WC at the requirement on 10", 0.23" on 12"); the earlier single 14" collar would have read only
0.03" on a 2G line, under the switch's lowest setting, and was wider than one hood segment. The fan, the duct and the make-up air are the restaurant's (decided
2026-12-01: venues are often basements or residential buildings, where only the restaurant's own
ventilation designer can route a duct).
- **Smoke:** the plume needs **~830 CFM** for 4 grills at the hood face.
- **Code:** a listed hood for 700 °F (solid fuel) surfaces is rated **250 CFM/ft**
  ([CaptiveAire ND-2](https://www.captiveaire.com/catalogcontent/hoods/nd-2/)), which is
  **~1,350 CFM** for our 1.64 m hood. An unlisted hood is usually quoted at **550 CFM/ft**
  (~2,960 CFM) under the IMC exhaust table — **not yet checked** in the code text itself.
- **At our requirement (1,500 CFM for 4 grills):** the hood catches **all** the smoke, the air
  entering their duct is **~48 °C**, and **~8.5 kW** goes into the kitchen (plus ~1,500 CFM of make-up air), counting:
  - each grill's walls;
  - the fridge condensers;
  - the pass pads;
  - the electronics;
  - the toppings unit.
- **Below it:** at half (750 CFM) ~14 % of the smoke spills into the room and the duct air is
  ~70 °C; with their exhaust off only ~60 CFM of stack draft is left, **~92 % spills** and the duct
  air reaches ~220 °C.

**What the restaurant must provide:**

| Item | Requirement |
|---|---|
| Exhaust airflow | **≥ 375 CFM (640 m³/h) per grill** pulled through our collar: 750 CFM for 2G, 1,500 for 4G, 3,000 for 8G. Their designer may need more to meet local code for an unlisted hood (up to 550 CFM/ft). |
| Connection | Round collars, 100 mm tall with a 25 mm flange, on the hood top: one 10" (254 mm) for 2G, one 12" (305 mm) for 4G, two 12" for 8G (their duct joins both); their grease duct bolts or welds to each. |
| Duct and fan | Metal, liquid-tight grease duct and a fan rated for **≥ 120 °C** continuous air with grease; no plastic. Solid fuel may need its own duct and a spark arrester (NFPA 96 ch. 14). |
| Make-up air | Matching the exhaust (~1,500 CFM for 4G), brought in near the hood. |
| Fire suppression | Over the hood and duct, per local code. |
| Interlock | None needed from them: our own airflow switch on each collar (§7) proves the air moves. Their fan should not be switched off while our beds are lit. |

The 3D draws their duct as a grey see-through "not ours" pipe above the collar, and **Heat & air**
has a setting for their exhaust (Off, Half, Required, Double) so the spill can be seen.

**Hot spots against ratings:**

| Part | Estimate | Rating | Verdict |
|---|---|---|---|
| Thrower motor (14 cm over the bed) | **~300 °C** | 100 °C | **fails** |
| Thrower flap servo | **~59 °C** | 55 °C | **fails** |
| Grate motor (under the bed) | ~69 °C | ~80 °C | near the limit |
| Rear motors (lift, ram, plough) | 51–71 °C | ~80 °C | near the limit |
| Ash drawer / its slides | ~56 / ~50 °C | slides ~80 °C; probe alarms at 80 °C | OK in normal running |
| Fuel drawer | ~28 °C | — | OK |
| Drive box (skewer motors, board) | ~31 °C | — | OK |
| Drive-box back wall / rails | ~145 / ~65 °C | rails ~80 °C | near the limit |
| Skewer heads (gears, bushings) | ~135 °C (175 at 125 mm) | ~200 °C | near the limit |
| Glass doors | ~60 °C | — | hot to touch |
| Electronics bay | ~42 °C | — | warm; no outlet vent is drawn |

**Fridges.** Both hold 3 °C. The compressor (170 W cooling at COP ~1.4) runs **~55 %** of the time in
the far module and **~66 %** in the one next to the grills, before door and hatch traffic peaks.
Condenser air leaves at ~31 °C.

**Pass.** Holds 65 °C on ~300 W of its 800 W pads.

**Power cut.**
- If the restaurant's exhaust is on the same supply it stops too; only ~60 CFM of stack draft is
  left. About **92 %** of the smoke goes into the room until staff pull the hand valve.
- The water then turns each bed's stored heat (~1–1.5 MJ) into steam over about half a minute, at
  ~50 kW per grill. With their fan stopped, nearly all of it rises into the room.
- With one pressure tank a 4G line stays partly wet and keeps smouldering, so smoke and carbon
  monoxide go on after the water ends (§3.7).

**Reusing the waste heat.** Most of it is low-grade: the exhaust is ~48 °C.
- **Not worth it:**
  - heating the 65 °C pass from ~48 °C exhaust;
  - sending the blower's primary air past the rear motors. It is only ~4 g/s per grill against
    ~24 g/s of natural draft there, so it cools almost nothing.
- **Done (Nov 2026):** the same ~4 g/s now enters through a slot between the drawers and passes
  under the ash drawer, taking ~15–20 W back into the fire and the drawer down a few °C. Small, but
  it costs no part: the slot is cut in the frame sheet.
- **Worth a look:**
  - venting the fridge condensers (~0.6 kW each) into the hood's draw instead of the kitchen;
  - asking the restaurant to bring the make-up air from outside, right next to the hood.

**Fixes this plan points to** (not yet in the design or the cost; each will be raised as its own
decision):
- moving or shielding the thrower motor, and a flap servo rated ≥ 85 °C;
- an outlet vent for the electronics bay;
- shields for the rear motors.

## 3D simulator (sim/)

`sim/` is the interactive 3D model of the line and the **reference drawing** for this document: every
size, position and part here matches it. It is an honest emulator — fuel, flame, coals, food and parts
only move or change when a designed part does it, at its real reach, speed and timing, and what the
design cannot do shows up as a failure (gaps, cold zones, jams, waits). A sped-up run is the same
process faster, and the speed is shown. Serve it with `node sim-server.mjs` (port 8765).

- **Parts mode**: click any part for its role, quantity, price, **material, size and weight**, where
  it comes from (store listings or fabrication services, `sim/sources.json`), **how it is fitted**, and
  a **suspicious** flag with the reason when its source or rating could not be confirmed.
- **Versions tab**: switch each design choice between the first design and the new one (rack, water,
  control bay, pass, dosers, flame spreading), or add the optional second pressure tank; the cost, weight and size update live.
- **Heat & air** (View rail): every airflow drawn as moving dots coloured by temperature (blue cold,
  grey room air, amber warm, red hot) at ¼ of its real speed. Warm and cold zones are tinted, tags
  compare parts with their ratings, and a card gives the heat budget, hood capture against the code,
  the kitchen load and the fridges. All live from the fire; estimates, see §11.
- **Run mode**: orders go through the fridges, robot, grills, pass and the toppings module; the fire,
  each pellet, each skewer's heat and doneness are simulated, along with the faults (pile-ups, power
  cut, fire out, pass full, exhaust fails) and the signal tower. **Try it → Exhaust fails** switches
  the restaurant's exhaust off and shows our airflow switch trip after 10 s and hold the fires while
  the smouldering beds keep spilling smoke; the alarm's reset works only once their exhaust is back.

The default line in the 3D — 4 grills (one a flame grill), 2 fridges, the toppings module — is
**$54,317 in materials, ≈ $70,612 with a 30 % reserve, 1,153 kg, 4.60 m long** (§8). The toppings
module adds **$7,142** (§3.6).
