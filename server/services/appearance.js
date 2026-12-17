import { z } from 'zod';
import { appearanceDefaults, normalizeAppearance, photoPlacements, themeKeys } from '../../shared/appearance.js';

export { normalizeAppearance };

// Validação da aparência salva. Os campos de foto têm padrão: um cliente
// antigo (ou uma appearance salva antes das fotos) continua aceito e volta
// completo, sem migration. Valores fora do intervalo são recusados.
export const appearanceSchema = z.object({
  colorMode: z.enum(['light', 'dark']),
  theme: z.enum(themeKeys),
  animations: z.boolean(),
  decorationIntensity: z.number().int().min(0).max(100),
  snow: z.boolean(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  photoEnabled: z.boolean().default(appearanceDefaults.photoEnabled),
  photoOpacity: z.number().int().min(0).max(100).default(appearanceDefaults.photoOpacity),
  photoPlacement: z.enum(photoPlacements).default(appearanceDefaults.photoPlacement),
});
