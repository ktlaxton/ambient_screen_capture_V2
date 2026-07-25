// Epic 11 enforcement gate (Story 11.7, architecture AC6).
//
// The determinism rules are only worth as much as their enforcement: any of them can be undone by
// one plausible-looking line in a future effect. This suite reads every effect module's source and
// fails the build on a violation, so the epic cannot silently regress.
//
// Source text is imported with vite's `?raw` (web/ has no @types/node, so `fs` is unavailable).
import { describe, expect, it } from 'vitest';

// --- effect sources (every module under web/src/effects/<id>/) -------------------------------
import plasmaIndex from '../plasma/index.ts?raw';
import plasmaShaders from '../plasma/shaders.ts?raw';
import auroraIndex from '../aurora/index.ts?raw';
import auroraShaders from '../aurora/shaders.ts?raw';
import nebulaIndex from '../nebula/index.ts?raw';
import nebulaShaders from '../nebula/shaders.ts?raw';
import rainIndex from '../rain/index.ts?raw';
import rainShaders from '../rain/shaders.ts?raw';
import fireIndex from '../fire/index.ts?raw';
import fireShaders from '../fire/shaders.ts?raw';
import particlesIndex from '../particles/index.ts?raw';
import particlesShaders from '../particles/shaders.ts?raw';
import particlesPopulation from '../particles/population.ts?raw';
import rippleIndex from '../ripple/index.ts?raw';
import rippleShaders from '../ripple/shaders.ts?raw';
import barsIndex from '../audio-bars/index.ts?raw';
import barsShaders from '../audio-bars/shaders.ts?raw';
import barsSpectrum from '../audio-bars/spectrum.ts?raw';
import waveformIndex from '../waveform/index.ts?raw';
import waveformShaders from '../waveform/shaders.ts?raw';
import kaleidoIndex from '../kaleidoscope/index.ts?raw';
import kaleidoShaders from '../kaleidoscope/shaders.ts?raw';
import edgeGlowIndex from '../edge-glow/index.ts?raw';
import edgeGlowShaders from '../edge-glow/shaders.ts?raw';

interface EffectSource {
  id: string;
  index: string;
  shaders: string;
  /** Extra modules that belong to the effect and must obey the same rules. */
  extra?: Record<string, string>;
}

/** The ten effects unified by Epic 11. Edge Glow is handled separately (it is the reference). */
const MIGRATED: EffectSource[] = [
  { id: 'plasma', index: plasmaIndex, shaders: plasmaShaders },
  { id: 'aurora', index: auroraIndex, shaders: auroraShaders },
  { id: 'nebula', index: nebulaIndex, shaders: nebulaShaders },
  { id: 'rain', index: rainIndex, shaders: rainShaders },
  { id: 'fire', index: fireIndex, shaders: fireShaders },
  { id: 'particles', index: particlesIndex, shaders: particlesShaders, extra: { 'population.ts': particlesPopulation } },
  { id: 'ripple', index: rippleIndex, shaders: rippleShaders },
  { id: 'audio-bars', index: barsIndex, shaders: barsShaders, extra: { 'spectrum.ts': barsSpectrum } },
  { id: 'waveform', index: waveformIndex, shaders: waveformShaders },
  { id: 'kaleidoscope', index: kaleidoIndex, shaders: kaleidoShaders },
];

const ALL_EFFECTS: EffectSource[] = [
  ...MIGRATED,
  { id: 'edge-glow', index: edgeGlowIndex, shaders: edgeGlowShaders },
];

function allModulesOf(e: EffectSource): { name: string; src: string }[] {
  return [
    { name: 'index.ts', src: e.index },
    { name: 'shaders.ts', src: e.shaders },
    ...Object.entries(e.extra ?? {}).map(([name, src]) => ({ name, src })),
  ];
}

/** Strips line and block comments so a rule cannot be tripped by prose that merely mentions it. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
}

describe('banned wall clocks and sequential randomness (architecture D1/D3)', () => {
  // Every one of these makes an effect's output depend on something not shared between windows:
  // Math.random draws from a per-window sequence; the clocks tick per window.
  // Each pattern also covers bracket access (`Math['random']`) and destructuring, because a rule
  // that only matches the obvious spelling is a rule a future edit walks straight past.
  const BANNED = [
    { name: 'Math.random', re: /\bMath\s*(?:\.\s*random\b|\[\s*['"`]random['"`]\s*\])|\{[^}]*\brandom\b[^}]*\}\s*=\s*Math\b/ },
    { name: 'Date.now', re: /\bDate\s*(?:\.\s*now\b|\[\s*['"`]now['"`]\s*\])/ },
    { name: 'performance.now', re: /\bperformance\s*(?:\.\s*now\b|\[\s*['"`]now['"`]\s*\])/ },
    { name: 'THREE.Clock', re: /\bnew\s+(?:THREE\s*\.\s*)?Clock\s*\(/ },
  ];

  for (const effect of ALL_EFFECTS) {
    for (const mod of allModulesOf(effect)) {
      for (const banned of BANNED) {
        it(`${effect.id}/${mod.name} does not use ${banned.name}`, () => {
          expect(stripComments(mod.src)).not.toMatch(banned.re);
        });
      }
    }
  }
});

describe('migrated effects consume the shared scene (FR1/FR2)', () => {
  for (const effect of MIGRATED) {
    it(`${effect.id} samples the scene rather than its own canvas`, () => {
      // Comments are stripped FIRST. Every migrated shader's header comment names these helpers, so
      // matching un-stripped source let a shader whose body had been fully reverted to vUv still
      // pass — the epic's headline invariant was being enforced by a comment. (Found in review.)
      const code = stripComments(effect.shaders);
      // Either the fragment shader maps local uv into scene space, or (particles) the vertex
      // shader remaps scene clip space into this window's clip space.
      const usesSceneSpace =
        /sceneUvFromLocal\s*\(/.test(code) ||
        /uSceneViewport/.test(code) ||
        /uSceneBounds/.test(code);
      expect(usesSceneSpace).toBe(true);
    });

    it(`${effect.id} drives any time uniform from shared scene time`, () => {
      // Whatever an effect calls its time uniform, the value assigned must come from scene seconds —
      // a window that re-derived its own clock would drift from its neighbours. Particles has no
      // time uniform at all (its motion is computed CPU-side into phase uniforms), so the rule only
      // applies where such a uniform exists.
      const src = stripComments(effect.index);
      const assignments = [...src.matchAll(/u(?:Time|Clock)\s*\.\s*value\s*=\s*([^;]*)/g)];
      for (const [, rhs] of assignments) {
        expect(rhs, `${effect.id} time uniform must come from scene time`).toMatch(/sceneSeconds/);
      }
    });

    it(`${effect.id} does not key noise on this window's pixels`, () => {
      // gl_FragCoord restarts at 0 per window, so any pattern keyed on it breaks at a bezel.
      // Edge Glow legitimately still uses it and is excluded from this list.
      expect(stripComments(effect.shaders)).not.toMatch(/hash\w*\s*\(\s*gl_FragCoord/);
    });

    it(`${effect.id} is wired to the shared scene uniforms`, () => {
      expect(effect.index).toMatch(/createSceneUniforms\s*\(/);
      expect(effect.index).toMatch(/sceneViewOf\s*\(\s*ctx\s*\)/);
    });

    it(`${effect.id} eases on shared scene time, not the local frame delta`, () => {
      const src = stripComments(effect.index);
      expect(src).toMatch(/sceneDelta\s*\(/);
      // The local dt argument must be explicitly unused (renamed with a leading underscore).
      expect(src).toMatch(/render\s*\(\s*timeMs\s*:\s*number\s*,\s*_dtMs/);
    });

    it(`${effect.id} integrates no rate into stored state (D1 determinism rule)`, () => {
      // The defect shape is `this.<field> += dt * <rate>` — integrating a rate, so the field's
      // value depends on the history of frames THIS window happened to render. That is what the
      // audit found in 7 effects and what the analytic phases replaced.
      //
      // Deliberately NOT flagged: `this.<field> += (target - field) * k`, i.e. exponential easing.
      // It converges on the latest shared payload instead of remembering everything, which the
      // audit classified as bounded-window-equivalent (and is the pattern Edge Glow already uses).
      // Scanned statement by statement, because the discriminator is subtle: a time delta appearing
      // anywhere in the right-hand side is not the defect — `easeFactor(dt, tau)` is exactly that
      // and is allowed. The defect is a delta used as a MULTIPLICATIVE RATE. So each accumulating
      // statement has its function-call arguments stripped first; a surviving delta is a violation.
      // (A first draft matched only the literal `+= dt *`; a review defeated it with the operand
      // order swapped, with `x = x + dt * r`, and with bracket access. A second draft that matched
      // any `dt` in the RHS produced false positives on every eased value.)
      const src = stripComments(effect.index);
      const ACCUMULATE =
        /this\s*(?:\.(\w+)|\[\s*['"`](\w+)['"`]\s*\])\s*(?:\+=|=\s*this\s*[.[][^=]{0,40}?[+-])([^;\n]*)/g;
      // A delta named directly, or produced inline by sceneDelta(...).
      const DELTA = /\b(?:dt|delta|sceneDt|dtSec)\b|\bsceneDelta\s*\(/i;
      const violations: string[] = [];
      for (const m of src.matchAll(ACCUMULATE)) {
        // Strip ONLY easing calls (the allowed use of a delta). Stripping every call would also
        // erase an inline `sceneDelta(...)` used as a rate, which is the defect itself.
        const rhsWithoutEasing = m[3].replace(/\bease\w*\s*\([^()]*\)/gi, '');
        if (DELTA.test(rhsWithoutEasing)) {
          violations.push(`this.${m[1] ?? m[2]} += ${m[3].trim()}`);
        }
      }
      expect(violations).toEqual([]);
    });

    it(`${effect.id} does not branch on its monitor's relation to the source (FR8)`, () => {
      // A per-window flip renders the same scene value as two different colors across a bezel.
      // All four relation values, not just 'left': particles keyed on left||right and aurora on
      // all four, so the original 'left'-only rule did not cover the regressions it was written for.
      const src = stripComments(effect.index);
      expect(src).not.toMatch(/relation\s*(?:===|!==|==|!=)\s*['"`](?:left|right|above|below)['"`]/);
      // Stronger and name-independent: a migrated effect has no business reading `relation` from
      // the payload at all. Comparing against a differently-named local would slip past the rule
      // above, but the value still has to be read from windowConfig to be compared.
      expect(src).not.toMatch(/windowConfig\s*[?.]*\s*\.\s*relation/);
    });
  }
});

describe('Edge Glow remains the untouched reference', () => {
  it('still projects per-monitor relations and was not migrated', () => {
    // Epic 11 deliberately leaves Edge Glow alone: it was already position-aware, and it is the
    // behavioural reference the other ten were measured against.
    expect(edgeGlowIndex).toMatch(/projectMonitors|projectionFromRelation/);
    expect(edgeGlowShaders).not.toMatch(/sceneUvFromLocal/);
  });
});
