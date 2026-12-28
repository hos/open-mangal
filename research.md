# Open Mangal — phase 1 research

Date: 2026-11-27. Web research only; nothing bought or tested. Prices are retailer snapshots
found in search and change often; check the link before relying on one.

## TL;DR

- **Skewer rotation is solved and cheap.** Clip-on rotators («саможар», «ленивый шашлычник»)
  cost ~4–5k ₽ / $40–60; whole mangals with a built-in motor cost $150–400 (home) and
  €2.4–3.2k (restaurant, 15 skewers, GGM KHGE15H). Conveyor kebab grills: ~$5.7k+ (Angaar).
- **Temperature control is solved — but only for closed cookers.** Fan controllers (BBQ Guru,
  FireBoard Drive, Masterbuilt Gravity, Kamado Joe Konnected Joe) and pellet augers (Traeger)
  all assume a lid and a sealed firebox. An open mangal has neither.
- **Nobody sells a mangal that closes the loop**: sense the coals + the meat, then act by
  changing heat (height/air) and stopping when done. The pieces exist separately; the system
  does not. That is the gap.
- Height-over-coals automation exists only as a student project (Cal Poly "Elevate Grill"),
  a patent application, and an actuator-vendor case study.
- Doneness for kebab chunks is unsolved commercially: probes are made for roasts; camera/IR
  doneness exists in ovens (June, Brava, KitchenAid) and in research, not for skewers over coals.

## 1. Commercial rotating-skewer mangals and grills

### Home / portable
| Product | What it is | Price | Link |
|---|---|---|---|
| Clip-on rotator «Саможар»/«Волчок»/«Ленивый шашлычник» | Sits on the mangal rim, gear train turns 5–7 skewers at 1–4 rpm | ~3,950 ₽ (5) / 4,500 ₽ (7) | https://market.yandex.ru/cc/BFJPHf · review https://www.iphones.ru/iNotes/veshch-umnyy-mangal-04-22-2021 |
| Motorised skewer sets (AliExpress/eBay/Alibaba) | 6–10-skewer gear frames, battery or 220 V | $47–220; wholesale ~$99 ×10 | https://ebay.com/itm/293800889425 · https://www.alibaba.com/product-introduction/BBQ-Motorized-AutoSkewers-Rotating-Shish-Kabob_60836731364.html · https://www.fruugo.us/automatic-rotating-skewer-grill-set-torque-gear-design-motorized-rotation-outdoor-camping-bbq/p-428720990 |
| Bruzzzler mangal | Charcoal mangal, battery motor turns up to 8 skewers | not found | https://www.desertcart.vn/products/240238847-bruzzzler-mangal-barbecue-charcoal-barbecue-for-shashlik-kebabs-and-vegetable |
| Flaming Coals stainless hibachi (AU) | 20 auto-rotating skewers, battery motor (13 kg rating) | A$299–399 | https://www.bbqspitrotisseries.com.au/stainless-steel-hibachi-bbq-with-20-kebab-skewers |
| Cypriot foukou + motor | 3 souvla + 11 souvlaki skewers, gear rack, mains/car-battery motor | €90–250 (motor often extra), £190–220 with motor | https://electroline.cy/en/products/garden/grills/foukou-charcoal-crills/charcoal-grill-cypriot-foukou-deluxe-black-80ch36-cm/ · https://www.ebay.co.uk/p/1676427684 |
| Outdoven motor attachment (TR) | D-cell motor + 10 skewers for their mangal | 3,180 TL | https://www.idefix.com/outdoven-motorlu-mangal-sis-cevirme-aparati-m1-uyumlu-p-21226322 |
| Ukrainian «Степ» etc. | Mangals for 8–10 skewers with motor + battery; standalone motors | see site | https://prom.ua/Shampura-motor.html |
| Grill motors | 50 kg, 2.5 rpm, square shaft | — | https://ampul.eu/en/grill-motors/5112-grill-motor-up-to-50-kg-25rpm-m-round-shaft-with-pin |
| Electric vertical «электрошашлычницы» | Kitfort, Endever, Redmond, Polaris — electric coil, no charcoal, auto-rotate ~3 rpm | 3.6–6k ₽ | https://www.detmir.ru/product/index/id/5078490/ |

Known weakness: cheap battery motors are too weak (buyer: "VERY WEAK MOTOR CANNOT OPERATE
ROTISSERIE"). Commenters call clip-on rotators "dust collectors" — rotation alone is not
the hard part of shashlik.

### Restaurant / commercial
| Product | What it is | Price | Link |
|---|---|---|---|
| GGM Gastro KHGE15H | Charcoal mangal 1120 mm, 15 auto-rotating skewers, 40 W motor, 215 kg | €2,450 net / ~€2,915 gross (DE) | https://www.ggmgastro.com/en-de-eur/mangal-charcoal-grill-1120mm-for-adana-und-shish-kebab-15-automatic-rotating-skewers-with-cabinet-base-khge15h |
| GGM KHGE15G | Same, gas, 8 burners 36 kW | — | https://www.ggmgastro.com/en-lt-eur/commercial-gas-adana-und-shish-kebab-skewer-grill-15-auto-rotating-skewers-8-burners-36-2-kw-khge15g |
| Angaar SKG-5/7/9 | Gas conveyor seekh-kebab grill, skewers rotate while travelling | SKG-5 $5,749 | https://celebratefestivalinc.com/products/angaar-skg-5-5-conveyor-seekh-kebab-grill-automatic-rotating-skewer-grill |
| Rotoquip (UK) | Conveyor shish/koobideh grill, 25 skewers | quote | https://www.nishienterprise.com/products/rotoquip-automatic-conveyor-seekh-kebab-grill |
| Makina Türkiye / Firinmak | Turkish charcoal conveyor grills 40×100…200 cm | quote | https://www.makinaturkiye.com/en/40x100-cm-conveyor-grill-v-14891 |
| Shineho | Automatic rotating yakitori grill | $4,171–4,300 | https://www.alibaba.com/showroom/automatic-rotating-yakitori-grill-machine.html |
| Chinese 全自动烧烤机 | Rotating charcoal/gas/electric skewer machines, some "smokeless" | Alibaba, varies | https://b2bwiki.baidu.com/en/encyclopedic/charcoal-automatic-kebab-machine |

### Doner / kebab robots (adjacent)
- Atalay ADR doner robots (auto-slicer that follows the meat surface): ~608–663k TL; GGM 5-burner with auto-slicer €7,494. https://www.ciceksepeti.com/atalay-adr-10e-doner-robotu-elektrikli-10-radyanli-kcm60572479 · https://www.ggmgastro.com/en-be-eur/electric-automatic-doner-kebab-grill-5-burner-up-to-120kg-8kw-with-auto-slicer-incl-1-skewer-und-drip-tray-drat5e
- Patents: US9675207 / EP2814363 (Atalay, surface-following slicer, free-spin fallback on power cut), US11877691 (4-axis cooking+cutting robot). https://patents.google.com/patent/US9675207 · https://patents.google.com/patent/US11877691

### Robots in restaurants
- **Yari Club, London (2024)**: robotic yakitori — staff load skewers, machine grills, turns and dips in sauce, ~5 min. https://www.restaurantonline.co.uk/Article/2024/08/29/Yari-Club-will-be-London-s-first-robotic-yakitori-restaurant
- **Kko Chi Bar, Singapore**: Korean skewer bar, auto-rotating machines at the table. https://sethlui.com/kko-chi-bar-korean-bbq-singapore/
- **Miso Robotics Flippy**: 6-axis arm next to a grill, ~150 burgers/h, ~$60k (2018). https://www.therobotreport.com/flippy-robot-gets-to-work-at-caliburger/
- **Skewer loading** is industrial, not restaurant: Stäubli robots with vision, up to 1,500 kebabs/h (Beltaste); Kojima Giken ~90% of Japan's yakitori-skewering machines (mould + tray). https://www.staubli.com/be/en/robotics/industries/food/protein-processing/high-speed-kebab-production.html · https://www.jetro.go.jp/en/mjcompany/kojima_giken_kogyo.html

## 2. Smart grills (temperature control, fuel, app)

| Product | Mechanism | Price | Link |
|---|---|---|---|
| Masterbuilt Gravity 600/800/1050/XT | Charcoal hopper gravity-feeds a firebox; fan holds temp; Wi-Fi app | $650–1,800 | https://www.walmart.com/ip/5487139806 |
| Kamado Joe Konnected Joe | Auto firestarter (button lights charcoal) + Kontrol fan + app | ~$1,500+ | https://www.bbqguys.com/i/3104957/kamado-joe/konnected-joe-digital-18-inch-charcoal-kamado-grill |
| Weber Performer Smart Charcoal (2026) | First Weber Wi-Fi charcoal grill; Kettle Smart Ring add-on $280 | from $449 | https://www.engadget.com/home/kitchen-tech/webers-2026-smart-grill-lineup-includes-the-companys-first-wi-fi-equipped-charcoal-grill-150000097.html |
| Traeger (Pro, Woodridge, Timberline) | Auger feeds pellets to a hot-rod igniter; PID adjusts feed; WiFIRE app | $760–1,400+ | https://www.traeger.com/learn/set-it-and-forget-it-explained |
| Weber Searwood | Pellet, "RapidReact" PID | — | https://www.engadget.com/weber-reveals-its-more-affordable-more-versatile-searwood-smart-grill-at-ces-2024-150053207.html |
| BBQ Guru UltraQ | Add-on blower + pit probe + app | $225 controller, $400+ bundle | https://www.bbqguru.com/product/ultraq-bundle-pit-viper-fan-and-ceramic-adapter/ |
| FireBoard 2 Drive | Thermometer + fan control cable + 20 CFM blower | ~$190 + $79 cable + $59–69 fan | https://www.atbbq.com/products/fireboard-drive-blower-20cfm |
| Looftlighter | 1500 W superheated-air charcoal lighter, ~1 min | $70–80; battery X $300 | https://www.bbqguys.com/i/2652884/looftlighter/looftlighter-classic-electric-charcoal-starter |
| Wireless probes: Combustion, Meater | 8 / 6 sensors in a probe; predictive "done in X min" | $149 / $130 | https://amazingribs.com/best-wireless-thermometers-a-comparison/ |
| Grillbot | Brush robot for grates (grill must be < 120 °C) | $115–145, mixed reviews | https://www.trustedreviews.com/reviews/grillbot |
| Camera ovens: June, Brava, KitchenAid | Camera recognises food; doneness mostly via probe | $600–1,100 | https://www.tomsguide.com/us/brava-smart-oven,review-6582.html |

Lesson from June/Brava: an oven bricked when its maker shut servers down
(https://www.iphones.ru/1389356) — keep the mangal fully usable offline.

## 3. DIY and open source

- **E-Mangal (Habr, ~2018)** — the closest prior art to this project. Battery-driven skewer
  rotation through a panel with holes, gear-jam detection that stops and alerts, a 0.5 L water
  tank to put out flames, a thermocouple in the coals, Wi-Fi app, voice "almost ready" at ~30 min.
  No closed-loop heat control. https://habr.com/ru/articles/409411/ · https://hackaday.com/2018/01/20/tricked-out-barbecue-will-make-you-do-a-spit-take/
- **HeaterMeter** — open-source (MIT) AVR + Raspberry Pi BBQ controller: PID fan/servo damper,
  probes, web UI. https://github.com/CapnBry/HeaterMeter
- **PiFire** — open-source Raspberry Pi pellet-grill controller (auger, igniter, fan, fuel-level
  sensor via ToF/ultrasonic, lid-open detection). https://nebhead.github.io/PiFire/
- **ESP32 BBQ** projects: BBQMaster https://github.com/hansaya/BBQMaster, PitmasterIOT
  https://github.com/RyanOC/PitmasterIOT; overview https://www.pistack.xyz/posts/2026-06-06-self-hosted-bbq-smoker-controllers-heatermeter-pifire-esp32/
- **Hackaday (Aug 2026)**: reverse-engineered grill controller with open firmware. https://hackaday.com/2026/08/18/reverse-engineered-grill-controller-gets-open-firmware/
- **Tiny Wi-Fi shawarma machine** (ESP + stepper). https://www.hackster.io/roni-bandini/tiny-wifi-controlled-desk-shawarma-machine-0dd235
- **Elevate Grill (Cal Poly)** — motorised grate lift driven by several thermocouples. https://digitalcommons.calpoly.edu/mesp/885
- **Actuator fire grill** (Progressive Automations / Firgelli case study): linear actuator
  lifting a grate, needed heat shielding + IP54 + side-load column. https://progressiveautomations.com/blogs/stories/bring-your-food-closer-to-the-flames-than-ever-before-automated-fire-grill
- Russian video builds exist on RuTube/YouTube (wiper-motor and gear drives); none found with
  closed-loop control. https://rutube.ru/video/bac796e862c8ea85cdc912cbfcc7359c/

## 4. Patents (starting points, not a freedom-to-operate check)
- US6439109 — barbecue with many rotating skewers **and height-adjustable charcoal tray**; closest overall. https://patents.google.com/patent/US6439109
- US5715744 — worm drive turning cogs on each skewer handle. https://patents.google.com/patent/US5715744
- US5410950 — rotisserie raised/lowered while rotating. https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/5410950
- US20230255403 — grill with **automatic temperature-dependent height adjustment** (application). https://patents.justia.com/patent/20230255403
- US11051652 — automatic rotating grill machine; US11445854 — rotating charcoal bowl.
- US20170332841 — grill temperature sensing with a thermal camera, doneness scale. https://uspto.report/patent/app/20170332841
- US5947013 — inverted-V louvred flare-up shield keeping fat off coals. https://uspto.report/patent/grant/5947013
- Many of the old ones (1990s) have expired; the 2017+ ones may be live.

## 5. Process step by step — what exists, what's missing

| Step | Exists | Gap / notes |
|---|---|---|
| Lighting | Looftlighter hot air; Kamado Joe auto-firestarter; pellet hot-rod; Japanese charcoal speed igniters for yakiniku | No mangal has it built in. A fixed hot-air or ceramic igniter under the coal bed is straightforward. |
| Charcoal feeding | Masterbuilt gravity hopper; pellet auger | Lump charcoal doesn't auger. For a ~30–40 min shashlik cook, feeding may be unnecessary; for commercial, a hopper/drawer is needed. |
| Heat control: air | Fans (Guru, FireBoard, Gravity) | Built for sealed boxes. Open mangal: a fan under the grate raises heat but can't cut it much. |
| Heat control: height | Manual Santa Maria cranks; Cal Poly project; patent apps | **No product.** The traditional mangal knob is distance + rotation speed + fanning; motorising height is the most natural "auto" lever. |
| Rotation | Everywhere, 1–4 rpm | Cheap ones stall. Round skewers let meat slip; flat/square skewers or clamping fixes it. Variable speed / dwell (stop meat side-down) is rare. |
| Doneness | Probes (roasts), camera ovens, IR research | **Unsolved for kebab chunks.** Probe in one piece per skewer, IR surface temp, camera browning colour, time-temp model — likely a mix. |
| Flare-ups | V-shields, drip pans, E-Mangal water tank | Nobody detects flame and reacts automatically (lift, stop on side, mist, cut air). Mangal fat falls straight onto coals. |
| Loading/unloading | Industrial skewering robots; Yari Club loads by hand | For home: a removable rack holding all skewers. Commercial: conveyor. |
| Cleaning | Grillbot (grates); ash drawers | Ash tray and dishwasher-safe skewers are enough; a robot isn't worth it. |
| App | Every smart grill | Must work offline; app as remote, not as requirement. |

## 6. Ideas worth borrowing
1. **Rack of skewers on a motorised lift** (Santa Maria crank → actuator/screw) with rotation
   gear on the rack — combines US6439109's idea with modern control.
2. **Masterbuilt-style gravity hopper** for long sessions (commercial only).
3. **Kamado Joe one-button ignition** under the coal bed.
4. **Fan under the coal bed with PID** (HeaterMeter/PiFire code is open, MIT) — for boosting.
5. **E-Mangal**: jam detection on the drive, water mist for flare-ups, voice/notification when near done.
6. **Combustion-style predictive doneness**, but from IR/camera rather than a probe.
7. **Conveyor grills**: continuous flow for a restaurant — skewers enter raw, exit cooked.
8. **Atalay's fallback**: when power fails, everything must work by hand.

## 7. Hard problems
1. **Open fire can't be throttled well.** No lid → no airflow control. The real levers are
   height, how much charcoal, and turning speed/dwell.
2. **Sensing the coals** — coal-bed temperature/heat flux falls over a cook; needs a sensor
   that survives 600–900 °C (thermocouple K) or a radiant-heat sensor at meat level.
3. **Doneness of small pieces** — every skewer differs (pork vs lamb, fat, piece size).
4. **Flare-ups** — detect (IR/flame sensor/camera) and react within seconds.
5. **Heat on electronics** — motors, actuators, camera must be shielded/cooled; grease and smoke foul optics.
6. **Torque and balance** — 8–15 loaded skewers, uneven; meat slipping on skewers.
7. **Safety** — open fire + automation unattended; tip-over, overheat, fire-out detection.
8. **Taste** — automation must not lose what makes khorovats good (char, fat dripping onto coals, smoke).
