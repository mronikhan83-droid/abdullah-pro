#!/usr/bin/env node
/**
 * Build-time guard against worklet crashes (2026-12-04).
 *
 * A worklet that Hermes cannot parse kills the whole app with a native
 * CppException the moment it is scheduled — no try/catch can save it,
 * because the failure happens at parse time, before the code runs. On
 * 2026-12-04 exactly this happened: `useAnimationFpsProbe` assigned to a
 * closure variable (`probed = true`) inside a `useFrameCallback` worklet,
 * which the worklets Babel plugin turns into an assignment to a `const`
 * destructured binding — Hermes rejects it with "invalid assignment
 * left-hand side", and the app died on the first fist grab.
 *
 * This script reproduces that check locally: it runs the project's Babel
 * transform (babel-preset-expo + react-native-worklets/plugin) over every
 * source file, extracts the generated worklet code strings, and parses each
 * one with hermes-parser (the same parser the phone's UI runtime uses).
 *
 * Run: `node scripts/check-worklets.cjs` (or `npm run check-worklets`).
 * Exit 0 = every worklet parses; exit 1 = at least one is broken.
 * If the needed dev packages are not installed, it prints SKIP and exits 0.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function resolveOrNull(name) {
  try {
    return require.resolve(name, { paths: [ROOT] });
  } catch {
    return null;
  }
}

const babelPath = resolveOrNull('@babel/core');
const hermesPath = resolveOrNull('hermes-parser');
const presetPath = resolveOrNull('babel-preset-expo');
const pluginPath = resolveOrNull('react-native-worklets/plugin');

if (!babelPath || !hermesPath || !presetPath || !pluginPath) {
  console.log(
    'check-worklets: SKIP — @babel/core, hermes-parser, babel-preset-expo or react-native-worklets/plugin not installed.',
  );
  process.exit(0);
}

const babel = require(babelPath);
const hermes = require(hermesPath);

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      yield* walk(full);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      yield full;
    }
  }
}

let checked = 0;
let failed = 0;
for (const file of walk(path.join(ROOT, 'src'))) {
  const code = fs.readFileSync(file, 'utf8');
  let out;
  try {
    out = babel.transformSync(code, {
      filename: file,
      presets: [presetPath],
      plugins: [pluginPath],
      configFile: false,
      babelrc: false,
    });
  } catch (e) {
    failed++;
    console.log(`BABEL FAIL ${path.relative(ROOT, file)}: ${e.message}`);
    continue;
  }
  const re = /code:"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(out.code)) !== null) {
    checked++;
    const src = JSON.parse(`"${m[1]}"`);
    const name = (src.match(/function (\w+)/) || [])[1] || 'worklet';
    try {
      hermes.parse(src, { sourceType: 'script' });
    } catch (e) {
      failed++;
      console.log(
        `HERMES FAIL ${path.relative(ROOT, file)} :: ${name}: ${String(e.message).split('\n')[0]}`,
      );
    }
  }
}
console.log(`check-worklets: ${checked} worklet(s) checked, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
