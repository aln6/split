/** Graphics built into the processor, as in most laptops and phones: slow at filling pixels. */
function detectIntegrated(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/nvidia|geforce|quadro|rtx|radeon (rx|pro)|arc\b.*\b[ab]\d{3}|apple m\d/i.test(name)) return false;
    return /intel|uhd|iris|radeon|vega|mali|adreno|powervr|swiftshader|basic render|llvmpipe/i.test(name);
  } catch {
    return true;
  }
}

export const isIntegratedGpu = typeof document !== 'undefined' && detectIntegrated();
