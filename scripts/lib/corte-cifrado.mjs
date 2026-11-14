import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const cabecera = Buffer.from('SIMCEOP1');
const validarClave = (clave) => {
  if (!Buffer.isBuffer(clave) || clave.length !== 32)
    throw new Error('El corte requiere una clave independiente de 32 bytes.');
};
export function cifrarCorte(corte, clave) {
  validarClave(clave);
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', clave, iv);
  cifrador.setAAD(cabecera);
  const cifrado = Buffer.concat([
    cifrador.update(gzipSync(Buffer.from(JSON.stringify(corte)))),
    cifrador.final(),
  ]);
  return Buffer.concat([cabecera, iv, cifrador.getAuthTag(), cifrado]);
}
export function abrirCorte(archivo, clave) {
  validarClave(clave);
  if (
    archivo.length < 37 ||
    archivo.length > 256 * 1024 * 1024 ||
    !archivo.subarray(0, 8).equals(cabecera)
  )
    throw new Error('Archivo de recuperación incompatible.');
  try {
    const descifrador = createDecipheriv('aes-256-gcm', clave, archivo.subarray(8, 20));
    descifrador.setAAD(cabecera);
    descifrador.setAuthTag(archivo.subarray(20, 36));
    const datos = Buffer.concat([descifrador.update(archivo.subarray(36)), descifrador.final()]);
    return JSON.parse(gunzipSync(datos, { maxOutputLength: 512 * 1024 * 1024 }).toString('utf8'));
  } catch {
    throw new Error(
      'No se pudo verificar el corte. Comprueba la clave y la integridad del archivo.',
    );
  }
}
