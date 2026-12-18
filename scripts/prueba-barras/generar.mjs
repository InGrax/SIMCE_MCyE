import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'vite';

export const carpetaPrueba = resolve(import.meta.dirname, '../../tmp/prueba-fisica-barras');

// Un solo archivo para abrir desde el Explorador sin red ni servidor.
export async function generarPagina() {
  const [bundle] = await build({
    root: import.meta.dirname,
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: join(import.meta.dirname, 'etiquetas.js'),
        formats: ['iife'],
        name: 'Etiquetas',
      },
    },
  });
  const plantilla = await readFile(join(import.meta.dirname, 'index.html'), 'utf8');
  const css = await readFile(join(import.meta.dirname, 'etiquetas.css'), 'utf8');
  const pagina = plantilla
    .replace('<link rel="stylesheet" href="./etiquetas.css" />', () => '<style>' + css + '</style>')
    .replace(
      '<script type="module" src="./etiquetas.js"></script>',
      () => '<script>' + bundle.output[0].code + '</script>',
    );
  await mkdir(carpetaPrueba, { recursive: true });
  await writeFile(join(carpetaPrueba, 'index.html'), pagina);
  return pagina;
}

if (import.meta.main) await generarPagina();
