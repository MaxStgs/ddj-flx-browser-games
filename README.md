# At the Dock & Granit

**README language** · [English](README.md) · [Русский](README.ru.md)

Two browser games turn a **Pioneer DJ DDJ-FLX4** into a shuttle cockpit. In **At the Dock**, you use short thruster burns to line up with a station and dock under strict contact limits. In **Granit**, you defend the shuttle from waves of enemies by switching between radar, missiles, a machine gun, and a main cannon.

<img width="1792" height="1316" alt="изображение" src="https://github.com/user-attachments/assets/3dbe4cfe-8a33-445a-be83-970dd5d08a03" />

Both games have English and Russian interfaces.

## Play offline

Double-click either HTML file to open it in your browser. Both files include all the code, styles, and sound needed to play offline. Keep them in the same folder to switch modes using the in-game links.

| Game | Open this file |
| --- | --- |
| At the Dock | [At-the-Dock.html](At-the-Dock.html) |
| Granit | [Granit.html](Granit.html) |

Playing the included HTML files requires only a browser. Use desktop Chrome or Edge for MIDI hardware.

## At the Dock

![Mid-approach docking gameplay with the shuttle, station, fuel gauge, and contact checks](output/playwright/docking-flight.png)

1. Use **Thruster check** to learn the controls, then select **Start shift** to fly to the **Open berth**. The shuttle starts moving with your first burn.
2. Use the top-down display and telemetry to correct your lateral position and heading while you still have room to maneuver. Every burn changes velocity or spin. Apply a counter-burn to stop the motion once you are lined up.
3. Watch **Contact limits** during the final approach. Positive closing speed means you are moving toward the station. At contact, you must be moving toward it at up to **0.24 m/s**, with lateral offset within **0.25 m**, lateral drift within **0.15 m/s**, heading error within **5°**, and spin within **1.5°/s**.
4. Use **Restart** to retry the same starting position. The first successful docking unlocks **Container return**, where each burn has half the effect. Start braking earlier on that leg.

| Action | DDJ-FLX4 |
| --- | --- |
| Rotate left or right | Turn the left jog counterclockwise or clockwise |
| Approach or brake | Turn the right jog clockwise or counterclockwise |
| Move left or right | Move the crossfader left or right |

The on-screen thruster buttons also work. With the DDJ-FLX4 connected, move the crossfader and return it to center until the start warning clears. Its position sets lateral velocity directly, with zero velocity at center. The on-screen lateral controls apply individual burns.

Select **Enable sound** to hear the thrusters and the approach beacon. Both DDJ-FLX4 meters show remaining fuel.

## Granit

### Flight setup

![Granit flight setup with the Swarm preset, system toggles, and DDJ-FLX4 control guide](output/playwright/granit-setup.png)

Open **Flight setup**, choose a preset or set **0–12** enemies of each type, and select **Start mission**. The default mission includes one drone, one interceptor, and one ironclad. You win by clearing the mission before your hull reaches zero. **Ship systems** adds weapon heat and cooling. **Fuse failures** lets enemy hits disable radar, belt feed, or the main cannon until repaired.

### In combat

![Granit mid-sortie with several enemies on the scope, hull damage, and weapon heat](output/playwright/granit-combat.png)

| Target | How to engage |
| --- | --- |
| Drone | Turn on the radar, wait for a lock, then launch a missile. Destroying the drone clears its mark, which can amplify an incoming hit. |
| Interceptor | Move the machine-gun firing box onto the interceptor and fire a burst during its attack run. |
| Ironclad | Load the main cannon and aim the crosshair at the target. Fire while the ironclad charges its salvo to pierce its armor and interrupt the attack. |

| Action | DDJ-FLX4 |
| --- | --- |
| Aim main cannon | Left jog for horizontal aim, left channel fader for vertical aim |
| Load / fire main cannon | Left CUE / left PLAY/PAUSE |
| Aim / fire machine gun | Right jog rim and right channel fader to aim, hold the right jog surface to fire |
| Reload machine-gun belt | Right CUE |
| Toggle radar / launch missile | RELEASE FX ON/OFF / right PLAY/PAUSE |
| Cool weapons | Right pad 6 in HOT CUE or BEAT JUMP, or right pad 7 in BEAT JUMP |
| Repair radar / belt feed / main cannon | Right HOT CUE pad 1 / right pad 2 in HOT CUE or BEAT JUMP / left HOT CUE pad 1 |

With **Ship systems** enabled, the controller meters show weapon heat. Repair pads blink when their fuses are blown, and CUE buttons indicate whether their weapons have ammunition.

## MIDI setup and troubleshooting

- Connect the DDJ-FLX4 to its computer USB port using a data-capable cable.
- Open the game in Chrome or Edge, select **Connect DDJ-FLX4** in At the Dock or **Connect MIDI** in Granit, and allow MIDI access when prompted.
- If the browser blocks MIDI for local files, you can serve `dist/` with `node run.mjs` or `python3 run.py` and open the printed loopback address. You can also host `dist/` on an HTTPS static site.

## Project files and tests

- `At-the-Dock.html` and `Granit.html` are the ready-to-play offline editions.
- `dist/` contains the editable HTML, CSS, JavaScript modules, simulation logic, MIDI mappings, and audio code.
- `test/` contains automated tests for the game logic, MIDI handling, and flight audio.
- [Docking design](DESIGN.md) and [game design notes](GAME_DESIGN.md) describe the mechanics and design decisions.

With Node.js installed, run the test suite from the project directory:

```sh
node --test
```

After editing the source in `dist/`, regenerate the offline editions with:

```sh
npx --yes --package esbuild@0.25.0 -- node build-html.mjs
```
