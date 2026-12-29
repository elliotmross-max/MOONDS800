# MOON DS800 — Remote UI implementation plan

**Status:** The panel is built (`web_ui.html`); see the README. This plan predates it, and the engine has no ring modulator, symmetry or panning.  
**Repository:** https://github.com/elliotmross-max/MOONDS800  
**Instrument:** MOON DS800, four-voice analogue polysynth for Ableton Move / Schwung.

## Product goal

Add a rich browser Remote UI as an additive surface. Preserve the working Move hardware UI, its ten pages, and all existing DSP behavior. The browser interface should make the DS800's oscillator wavefolders, ring modulation, per-voice ladder filters, envelopes, LFOs, sample-and-hold, six-slot modulation matrix, and stereo voice panning easier to explore.

The browser UI must never be required for audio rendering. Closing or disconnecting it must not interrupt sound.

## Source of truth

- Repository README reports version 0.1.8, working on hardware, four voices, ten hardware pages, and 60 parameters.
- `module.json` declares module ID `moonds800`, API v2, and `sound_generator`.
- `src/moons800_meta.h` declares the parameter schema and on-device UI hierarchy.
- `src/moons800_all_meta.h` and the merged metadata declarations must stay consistent with the authoritative page definitions.
- `src/schwung_moons800.c` is the plugin wrapper and uses the host's plugin API v2 contract.
- `src/moons800.c`, `src/moons800.h`, and the supporting LFO, S&H, and modulation sources are the DSP authority.
- Presets and tests must remain consistent with the real engine and schema.

Do not maintain a second independent hand-written list of the 60 parameters. Generate or derive browser controls from the canonical schema after verifying the supported host-side discovery mechanism.

## Proposed browser information architecture

These are proposed browser groupings, not new DSP features or claims that every control already has a telemetry feed:

1. **OVERVIEW** — performance controls, active preset, voice count/status if genuinely exposed.
2. **OSCILLATORS** — oscillator 1/2 waveform, pulse width, octave, level.
3. **FOLD + RING** — fold depth, symmetry and ring behavior; expose matrix-only destinations through their actual modulation routes.
4. **FILTER** — per-voice ladder cutoff/resonance, contour and key tracking.
5. **ENVELOPES** — amp and filter ADSR, velocity response.
6. **MODULATION** — LFO 1/2, sync, sample-and-hold, six modulation slots with source/destination/depth.
7. **VOICES + STEREO** — mono/poly mode, voice allocation and pan only where real status or controls exist.
8. **PRESETS** — browse and recall only through verified Schwung-supported operations.

Do not duplicate a control in multiple pages unless the host contract and UX justify it. Avoid placeholder controls.

## Visualization policy

Potential useful displays, conditional on adding or confirming real data publication:
- oscillator waveform previews based on actual selected waveform and pulse-width/fold state;
- filter response curve calculated from the actual ladder filter coefficients/state, if meaningful and computationally cheap;
- LFO and S&H traces from the actual modulator state;
- modulation routing matrix based on the six real source/destination/depth slots;
- per-voice envelope/pressure/pan activity only if the DSP publishes bounded snapshots.

A static mathematical preview of a known parameterized waveform may be labeled as a preview, not as a live oscilloscope. Do not fabricate live per-voice signals or claim to visualize the audio output without a real audio/data feed.

## Schwung contract gate

Before writing browser code, inspect the exact supported Schwung revision and establish:
- how `http://move.local:7700/remote-ui` serves and selects a module;
- the supported browser-to-host command/parameter transport;
- parameter schema discovery and current-value synchronization;
- preset listing/recall/save operations;
- optional custom data-feed declaration, payload schema, cache limits and update cadence;
- origin/security, reconnect, teardown and stale-state behavior.

TinyHouse is a reference implementation, not proof that every Schwung version exposes the same protocol. Do not invent endpoints, message names, WebSocket paths or feed keys.

## Performance and safety

- No browser dependency in the audio callback.
- No allocation, I/O, locks, logging, or blocking work added to DSP render callbacks.
- Do not add high-rate visualization telemetry to the host parameter cache without measuring impact.
- Prefer bounded snapshots and low-rate updates, cached geometry, and requestAnimationFrame only while visible.
- Pause or reduce visualization work when the page is hidden or disconnected.
- Parameter writes must preserve the existing wrapper's base-value and automation semantics.
- Preset recall must remain deterministic and must not retrigger notes unexpectedly.

## Implementation stages

1. Verify Schwung Remote UI host contract at the exact target revision.
2. Record a small protocol fixture and version assumptions.
3. Build a self-contained responsive DS800 browser shell using shared, dependency-light UI primitives.
4. Bind all 60 parameters and enum labels from the canonical metadata; verify round-trip writes and reads.
5. Implement preset browsing only after the supported host operation is known.
6. Add the modulation matrix visualization from the six actual routes.
7. Add optional DSP visualizations only after the corresponding data is genuinely available.
8. Test desktop browser, Move browser, reload/reconnect, automation, preset recall, audio continuity, and CPU overhead.
9. Package browser assets with the module and document the minimum compatible Schwung version.

## Known issues to keep separate

The README records stale test expectations for several parameter ranges, waveform option counts, and removed keys. Fix and validate those against the current manifest/engine as a separate maintenance task. The Remote UI must reflect the actual current schema; it must not conceal or normalize stale tests.

## Acceptance criteria

- All 60 real parameters are reachable, correctly typed, labeled, ranged, and synchronized.
- Hardware pages and controls remain unchanged.
- Presets browse/recall correctly using the supported host API.
- Every visualization is either explicitly a static preview or backed by real engine data.
- Browser close, reload, and network loss do not affect audio.
- No unverified protocol, dummy control, or fake telemetry.
- Desktop and on-device browser behavior is tested on the documented Schwung version.


## Verified Schwung custom-panel contract

The current source in `elliotmross-max/schwung` confirms that the first custom panel needs no new host endpoint:

- Ship `web_ui.html` at the root of the installed `moonds800` module directory.
- The manager discovers it during slot subscription and embeds it in the Remote UI page through the module-assets route.
- Include `/static/schwung-remote-api.js` in the panel.
- In embedded mode use the injected `window.schwungRemote` API: `getParam`, `setParam`, `onParamChange`, `getHierarchy`, `getChainParams`, and `resubscribe`.
- Use the component-prefixed parameter keys supplied by the manager (normally `synth:<parameter-key>`). Do not create a direct WebSocket connection from an embedded module page.
- `getChainParams()` and `getHierarchy()` are the authoritative runtime metadata. The UI should render from those values and fail visibly but gracefully if metadata is unavailable.
- Parameter writes are sent through the host; updates arrive through `onParamChange`. Keep local controls optimistic but reconcile them with host updates.
- Optional non-cell telemetry is carried through declared `viz.extra_keys` / `extra_keys` entries in `chain_params`. Current manager code caps each declaration at four distinct keys and the union at sixteen per component, with throttled refresh. This is not a waveform/audio streaming channel.
- The public iframe API has no generic preset-list/save methods. Preset support must be implemented only if the DS800's actual parameter schema exposes a tested preset operation.

**Host source inspected:** `schwung-manager/main.go`, `schwung-manager/remote_ui.go`, `schwung-manager/static/schwung-remote-api.js`, `schwung-manager/templates/remote_ui.html`. This verifies current Schwung source, not the version installed on the user's Move.

## Next implementation step

Build the PHANTOM MATRIX custom panel first as the shared visual/interaction reference. Once the browser shell and parameter adapter are proven on-device, port the reusable patterns to this DS800 panel, with DS800-specific oscillator/folder/filter/modulation views. Keep the panel's CSS and JavaScript self-contained in the module package.


## Visual identity

Follow the shared portfolio direction in the PHANTOM MATRIX development plan: an original vintage hi-fi / analog synthesizer catalogue aesthetic inspired by the visual craft of classic Pioneer and Technics brochures and Moog / ARP instrument manuals. Do not copy product logos, trademark graphics, or proprietary layouts.

For MOON DS800, art direction should feel like a premium late-1970s / early-1980s polyphonic synthesizer: brushed silver or warm champagne panel surfaces, charcoal inset control fields, restrained amber indicators, crisp engraved-style legends, calibrated rotary controls, and clear technical typography. Use the layout and visual hierarchy of an elegant instrument manual, with carefully annotated oscillator, filter, envelope, and modulation sections.

Keep the DS800's identity distinct from PHANTOM MATRIX. Share interaction primitives and accessibility standards, not an identical color scheme or skin. Every control must map to a real parameter; every live display must be backed by actual DSP data. Provide matching manual pages with signal-flow diagrams, control callouts, specifications, and clear operation instructions.
