// Aparência compartilhada entre cliente e servidor: temas, foto de cada tema
// e os padrões seguros para quem já tinha a aparência salva antes das fotos
// (appearance antiga, sem os campos novos, ganha os padrões abaixo sem
// precisar de migration — a aparência continua sendo um JSON em app_settings).

export const themeKeys = ['default', 'christmas', 'halloween', 'easter', 'new-year', 'valentines', 'brazil-independence'];

export const themeLabels = {
  default: 'Padrão',
  christmas: 'Natal',
  halloween: 'Halloween',
  easter: 'Páscoa',
  'new-year': 'Ano-Novo',
  valentines: 'Dia dos Namorados',
  'brazil-independence': 'Independência do Brasil',
};

// Ilustrações próprias (scripts/generate-theme-images.py), sem texto e sem
// pessoas. O alt descreve a cena para leitores de tela.
export const themePhotos = {
  default: { src: '/themes/padrao.svg', alt: 'Ilustração discreta de amanhecer verde-azulado com sol, arcos de relógio e colinas' },
  christmas: { src: '/themes/natal.svg', alt: 'Ilustração de Natal com árvore decorada, presentes, pinheiros, neve e lua' },
  halloween: { src: '/themes/halloween.svg', alt: 'Ilustração de Halloween com casa mal-assombrada, abóboras, morcegos e lua cheia' },
  easter: { src: '/themes/pascoa.svg', alt: 'Ilustração de Páscoa com coelhinho, ovos decorados, flores e colinas verdes' },
  'new-year': { src: '/themes/ano-novo.svg', alt: 'Ilustração de Ano-Novo com fogos de artifício coloridos sobre a cidade à noite' },
  valentines: { src: '/themes/namorados.svg', alt: 'Ilustração do Dia dos Namorados com balões em forma de coração e rosas' },
  'brazil-independence': { src: '/themes/independencia.svg', alt: 'Ilustração da Independência do Brasil em verde, amarelo e azul, com sol e folhas tropicais' },
};

// Onde a foto aparece: só no banner do Dashboard ou também como fundo geral
// bem sutil. Desligar de vez é o interruptor photoEnabled.
export const photoPlacements = ['dashboard', 'background'];

export const appearanceDefaults = {
  colorMode: 'light',
  theme: 'default',
  animations: true,
  decorationIntensity: 20,
  snow: false,
  accentColor: '#146C70',
  photoEnabled: true,
  photoOpacity: 65,
  photoPlacement: 'dashboard',
};

const clampPercent = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : fallback;
};

// Completa uma appearance salva (inclusive a antiga, sem os campos de foto)
// com os padrões e descarta valores inválidos, sem quebrar quem já usava.
export function normalizeAppearance(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    colorMode: source.colorMode === 'dark' ? 'dark' : 'light',
    theme: themeKeys.includes(source.theme) ? source.theme : appearanceDefaults.theme,
    animations: source.animations !== false,
    decorationIntensity: clampPercent(source.decorationIntensity ?? appearanceDefaults.decorationIntensity, appearanceDefaults.decorationIntensity),
    snow: Boolean(source.snow),
    accentColor: /^#[0-9a-fA-F]{6}$/.test(source.accentColor || '') ? source.accentColor : appearanceDefaults.accentColor,
    photoEnabled: source.photoEnabled !== false,
    photoOpacity: clampPercent(source.photoOpacity ?? appearanceDefaults.photoOpacity, appearanceDefaults.photoOpacity),
    photoPlacement: photoPlacements.includes(source.photoPlacement) ? source.photoPlacement : appearanceDefaults.photoPlacement,
  };
}

// A foto só aparece no banner quando está ligada e com alguma intensidade.
export function isThemePhotoVisible(appearance) {
  const normalized = normalizeAppearance(appearance);
  return normalized.photoEnabled && normalized.photoOpacity > 0;
}
