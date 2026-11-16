import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
const carpeta = resolve(raiz, 'artifacts/fase-4');
await mkdir(carpeta, { recursive: true });
const comprobaciones = [
  ['Suite, formato y análisis estático', 'scripts/verificar.mjs'],
  [
    'Cobertura del dominio',
    'node_modules/vitest/vitest.mjs',
    'run',
    '--coverage',
    '--root',
    'packages/dominio',
  ],
  ['Compilación', 'scripts/compilar.mjs'],
  ['MySQL y recuperación', 'scripts/verificar-mysql-local.mjs'],
  ['Navegador: fase 1', 'scripts/verificar-fase-uno.mjs'],
  ['Navegador: fase 2', 'scripts/verificar-fase-dos.mjs'],
  ['Navegador: fase 3', 'scripts/verificar-fase-tres.mjs'],
  ['Navegador: usuarios y auditoría', 'scripts/verificar-usuarios-local.mjs'],
  ['Cola extensa e interrupción', 'scripts/verificar-cola-extensa.mjs'],
  ['Carga MySQL con k6', 'scripts/verificar-mysql-local.mjs', '--carga'],
];
const reporte = {
  inicio: new Date().toISOString(),
  node: process.version,
  resultados: [],
  aprobado: false,
};
try {
  for (const [nombre, ...args] of comprobaciones) {
    console.log(`\nFase 4 — ${nombre}`);
    const inicio = Date.now();
    const codigo = await new Promise((ok, no) => {
      const hijo = spawn(process.execPath, args, {
        cwd: raiz,
        stdio: 'inherit',
        windowsHide: true,
      });
      hijo.once('error', no);
      hijo.once('exit', ok);
    });
    reporte.resultados.push({ nombre, codigo, duracionMs: Date.now() - inicio });
    if (codigo !== 0) throw new Error(`Falló: ${nombre} (${codigo}).`);
  }
  reporte.aprobado = true;
} finally {
  reporte.fin = new Date().toISOString();
  await writeFile(resolve(carpeta, 'ejecucion-local.json'), JSON.stringify(reporte, null, 2));
}
