import { invoke } from '@tauri-apps/api/core';

export interface CompatibilityReport {
  score: number;
  conflicts: Array<{ mod_a: string; mod_b: string; reason: string; severity: string }>;
  missing_deps: Array<{ mod_slug: string; missing_dep: string; dep_slug: string | null }>;
  warnings: Array<{ mod_slug: string; message: string }>;
}

export const modpackApi = {
  checkModCompatibility: (
    mods: Array<{ slug: string; version_id: string; source: string }>,
    gameVersion: string,
    loaderType?: string,
  ) =>
    invoke<CompatibilityReport>('check_mod_compatibility', {
      mods,
      gameVersion,
      loaderType,
    }),
};
