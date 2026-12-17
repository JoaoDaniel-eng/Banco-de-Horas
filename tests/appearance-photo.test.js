import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appearanceDefaults, isThemePhotoVisible, normalizeAppearance, themeKeys, themeLabels, themePhotos } from '../shared/appearance.js';
import { appearanceSchema } from '../server/services/appearance.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const oldAppearance = {
  colorMode: 'dark', theme: 'christmas', animations: false,
  decorationIntensity: 40, snow: true, accentColor: '#B23A48',
};

test('appearance antiga (sem foto) ganha padrões seguros sem perder o resto', () => {
  assert.deepEqual(normalizeAppearance(oldAppearance), {
    ...oldAppearance,
    photoEnabled: true, photoOpacity: 65, photoPlacement: 'dashboard',
  });
  assert.deepEqual(normalizeAppearance(null), appearanceDefaults);
  assert.deepEqual(normalizeAppearance(undefined), appearanceDefaults);
  assert.deepEqual(normalizeAppearance('lixo'), appearanceDefaults);
});

test('valores inválidos de foto caem no padrão e a intensidade é limitada', () => {
  const normalized = normalizeAppearance({
    ...oldAppearance, photoEnabled: false, photoOpacity: 250, photoPlacement: 'parede',
  });
  assert.equal(normalized.photoEnabled, false);
  assert.equal(normalized.photoOpacity, 100);
  assert.equal(normalized.photoPlacement, 'dashboard');
  assert.equal(normalizeAppearance({ photoOpacity: -5 }).photoOpacity, 0);
  assert.equal(normalizeAppearance({ photoOpacity: 'muito' }).photoOpacity, 65);
  assert.equal(normalizeAppearance({ theme: 'carnaval' }).theme, 'default');
});

test('foto só aparece ligada e com intensidade maior que zero', () => {
  assert.equal(isThemePhotoVisible({}), true);
  assert.equal(isThemePhotoVisible({ photoEnabled: false }), false);
  assert.equal(isThemePhotoVisible({ photoOpacity: 0 }), false);
  assert.equal(isThemePhotoVisible({ photoEnabled: true, photoOpacity: 30 }), true);
});

test('zod aceita payload antigo, completa os padrões e persiste os novos', () => {
  const fromOld = appearanceSchema.safeParse(oldAppearance);
  assert.equal(fromOld.success, true);
  assert.deepEqual(fromOld.data, normalizeAppearance(oldAppearance));

  const complete = { ...oldAppearance, photoEnabled: false, photoOpacity: 35, photoPlacement: 'background' };
  const fromNew = appearanceSchema.safeParse(complete);
  assert.equal(fromNew.success, true);
  assert.deepEqual(fromNew.data, complete);
});

test('zod recusa foto fora do contrato', () => {
  for (const patch of [
    { photoOpacity: 101 }, { photoOpacity: -1 }, { photoOpacity: 50.5 },
    { photoPlacement: 'off' }, { photoPlacement: 'parede' },
    { photoEnabled: 'sim' }, { theme: 'carnaval' },
  ]) {
    assert.equal(appearanceSchema.safeParse({ ...oldAppearance, ...patch }).success, false, JSON.stringify(patch));
  }
});

test('cada tema tem foto própria leve, com alt, em public/themes', async () => {
  assert.deepEqual(Object.keys(themePhotos).sort(), [...themeKeys].sort());
  let total = 0;
  for (const key of themeKeys) {
    const photo = themePhotos[key];
    assert.match(photo.src, /^\/themes\/[a-z-]+\.svg$/, key);
    assert.ok(photo.alt.length > 20, `alt curto: ${key}`);
    const file = path.join(root, 'public', photo.src);
    const [info, head] = await Promise.all([stat(file), readFile(file)]);
    assert.match(head.toString(), /^<svg [^>]*><image [^>]*href="data:image\/webp;base64,/, key);
    assert.ok(info.size < 200_000, `${key} pesado: ${info.size}`);
    total += info.size;
  }
  assert.ok(total < 1_500_000, `total pesado: ${total}`);
  assert.deepEqual(Object.keys(themeLabels).sort(), [...themeKeys].sort());
});

test('interface: miniaturas clicáveis, prévia, controles e banner no Dashboard', async () => {
  const app = await readFile(path.join(root, 'client/app.jsx'), 'utf8');
  const routes = await readFile(path.join(root, 'server/routes.js'), 'utf8');
  for (const piece of [
    'theme-grid', 'aria-pressed={selected}', 'loading="lazy"', 'ThemeBanner preview',
    'id="photo-placement"', 'id="photo-opacity"', 'Mostrar a foto do tema',
    'Só na faixa do Dashboard', 'fundo geral sutil', 'photoEnabled, photoOpacity, photoPlacement',
  ]) assert.ok(app.includes(piece), `faltando na tela: ${piece}`);
  assert.ok(routes.includes('appearanceSchema.safeParse(req.body)'));
  assert.ok(routes.includes("row.key === 'appearance' ? normalizeAppearance(row.value)"));
});
