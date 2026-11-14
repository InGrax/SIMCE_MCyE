import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { AlmacenCmsArchivo, AlmacenCmsMysql } from '../packages/api/src/cms/almacen.js';
import { crearAlmacenCatalogo } from '../packages/api/src/catalogo/almacen.js';
import {
  exportarCorteOperativo,
  conciliarCorteOperativo,
} from '../packages/api/src/operacion/recuperacion.js';
import { conectarBase } from './respaldo-mysql.mjs';
import { abrirCorte, cifrarCorte } from './lib/corte-cifrado.mjs';

const [accion, archivo, ...opciones] = process.argv.slice(2);
if (accion === 'restaurar-archivo') {
  const destino = opciones[0];
  if (!archivo || !destino)
    throw new Error(
      'Uso: recuperar-operacion.mjs restaurar-archivo instantanea.json nuevo-estado.json',
    );
  const existe = await access(resolve(destino)).then(
    () => true,
    (error) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    },
  );
  if (existe)
    throw new Error('Selecciona un archivo de destino nuevo para conservar el estado existente.');
  const anterior = JSON.parse(await readFile(resolve(archivo), 'utf8'));
  if (!Array.isArray(anterior.usuarios) || !Array.isArray(anterior.entradas))
    throw new Error('La instantánea de estado no es válida.');
  const almacen = new AlmacenCmsArchivo(resolve(destino), anterior);
  // El marcador queda persistido antes de que el destino pueda abrirse como instancia activa.
  await writeFile(resolve(destino), JSON.stringify(await almacen.leer()), {
    flag: 'wx',
    mode: 0o600,
  });
  console.log(
    'Instantánea restaurada. La operación permanece bloqueada hasta conciliar el corte completo.',
  );
} else {
  if (
    !['exportar', 'conciliar'].includes(accion) ||
    !archivo ||
    !/^[a-f0-9]{64}$/i.test(process.env.RESPALDO_CLAVE ?? '')
  )
    throw new Error(
      'Uso: recuperar-operacion.mjs exportar|conciliar corte.simceop [--confirmar-corte-completo motivo]. Configura STORAGE y RESPALDO_CLAVE.',
    );
  if (!['archivo', 'mysql'].includes(process.env.STORAGE))
    throw new Error('Configura STORAGE=archivo o STORAGE=mysql.');
  if (process.env.STORAGE === 'archivo')
    await access(resolve(process.env.CMS_DIR ?? '.local/cms', 'estado.json'));
  else if (!process.env.DATABASE_NAME)
    throw new Error('Configura DATABASE_NAME con la base existente.');
  const db = process.env.STORAGE === 'mysql' ? conectarBase(process.env.DATABASE_NAME) : null;
  const almacen = db
    ? new AlmacenCmsMysql(db)
    : new AlmacenCmsArchivo(resolve(process.env.CMS_DIR ?? '.local/cms', 'estado.json'));
  const clave = Buffer.from(process.env.RESPALDO_CLAVE, 'hex');
  try {
    if (accion === 'exportar') {
      const corte = await exportarCorteOperativo(almacen, crearAlmacenCatalogo(almacen, db));
      await writeFile(resolve(archivo), cifrarCorte(corte, clave), { flag: 'wx', mode: 0o600 });
      console.log(
        `Corte cifrado conservado con ${corte.operacion.registros.remisiones.length} remisiones.`,
      );
    } else {
      const corte = abrirCorte(await readFile(resolve(archivo)), clave);
      const resultado = await conciliarCorteOperativo(almacen, corte, {
        confirmarCorteCompleto: opciones[0] === '--confirmar-corte-completo',
        motivo: opciones.slice(1).join(' '),
      });
      console.log(JSON.stringify(resultado));
    }
  } finally {
    await db?.destroy();
  }
}
