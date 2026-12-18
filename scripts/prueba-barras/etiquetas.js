import {
  centavosDesdeDecimal,
  formatearDinero,
  formatearKilogramos,
  totalesRenglones,
} from '@simce/dominio';
import { etiqueta, generarCodigo, muestras } from './muestras.js';

const porId = (id) => document.getElementById(id);
const pesos = muestras.map((m) => m.gramos);
const dinero = (valor) => '$' + formatearDinero(valor);
const kg = (valor) => formatearKilogramos(valor) + ' kg';
const selector = porId('selector');
const peso = porId('peso');
const hoja = porId('hoja');
let seleccion = 0;

// EAN-13 para el prefijo 2. El lector necesita márgenes blancos en ambos lados.
function dibujar(svg, codigo) {
  const L = [
    '0001101',
    '0011001',
    '0010011',
    '0111101',
    '0100011',
    '0110001',
    '0101111',
    '0111011',
    '0110111',
    '0001011',
  ];
  const derecha = (d) => L[d].replace(/[01]/g, (bit) => (bit === '0' ? '1' : '0'));
  const izquierda = [...codigo.slice(1, 7)]
    .map((d, i) => ('LLGGLG'[i] === 'L' ? L[d] : [...derecha(d)].reverse().join('')))
    .join('');
  const bits = '101' + izquierda + '01010' + [...codigo.slice(7)].map(derecha).join('') + '101';
  for (const tramo of bits.matchAll(/1+/g)) {
    const x = tramo.index;
    const guarda = x < 3 || (x >= 45 && x < 50) || x >= 92;
    const barra = document.createElementNS(svg.namespaceURI, 'rect');
    barra.setAttribute('x', 11 + x);
    barra.setAttribute('y', 2);
    barra.setAttribute('width', tramo[0].length);
    barra.setAttribute('height', guarda ? 74 : 69);
    svg.append(barra);
  }
}

function ficha(datos) {
  const nodo = porId('plantilla').content.firstElementChild.cloneNode(true);
  const poner = (selector, valor) => {
    nodo.querySelector(selector).textContent = valor;
  };
  poner('.clave', 'PLU ' + datos.plu);
  poner('h2', datos.nombre ?? 'Código manual');
  poner(
    '.descripcion',
    datos.especie ? datos.especie + ' · ' + datos.presentacion : 'Prueba por importe',
  );
  poner('.kg', datos.gramos ? kg(datos.gramos) : '—');
  poner('.precio', datos.precioKg ? dinero(datos.precioKg) : '—');
  poner('.importe', dinero(datos.centavos));
  poner('output', datos.codigo);
  dibujar(nodo.querySelector('svg'), datos.codigo);
  return nodo;
}

function actualizar() {
  const error = porId('error');
  const total = porId('total');
  const vista = porId('vista');
  try {
    const etiquetas = muestras.map((m, i) => etiqueta(m, pesos[i]));
    const suma = totalesRenglones(etiquetas);
    const importe = document.createElement('span');
    importe.textContent = dinero(suma.centavos) + ' MXN';
    total.replaceChildren(kg(suma.gramos), importe);
    vista.replaceChildren(ficha(etiquetas[seleccion]));
    vista.style.visibility = 'visible';
    hoja.replaceChildren(...etiquetas.map(ficha));
    error.hidden = true;
  } catch (e) {
    hoja.replaceChildren();
    vista.style.visibility = 'hidden';
    error.textContent = e.message;
    error.hidden = false;
    total.textContent = 'Revisa el peso';
  }
  peso.setAttribute('aria-invalid', String(!error.hidden));
  porId('imprimir').disabled = porId('imprimir-todas').disabled = !error.hidden;
}

function elegir(i) {
  if (!porId('error').hidden) pesos[seleccion] = muestras[seleccion].gramos;
  seleccion = (i + muestras.length) % muestras.length;
  selector.selectedIndex = seleccion;
  peso.value = pesos[seleccion];
  porId('posicion').textContent = 'Etiqueta ' + (seleccion + 1) + ' de ' + muestras.length;
  [...porId('lista').children].forEach((b, n) =>
    b.setAttribute('aria-pressed', String(n === seleccion)),
  );
  actualizar();
}

muestras.forEach((m, i) => {
  const boton = document.createElement('button');
  boton.textContent = m.nombre;
  for (const dato of [m.plu, dinero(m.precioKg)]) {
    const columna = document.createElement('span');
    columna.textContent = dato;
    boton.append(columna);
  }
  boton.onclick = () => elegir(i);
  porId('lista').append(boton);
  selector.add(new Option(m.nombre + ' · ' + m.plu, m.plu));
});

selector.onchange = () => elegir(selector.selectedIndex);
porId('anterior').onclick = () => elegir(seleccion - 1);
porId('siguiente').onclick = () => elegir(seleccion + 1);
peso.oninput = () => {
  pesos[seleccion] = peso.valueAsNumber;
  actualizar();
};
porId('menos').onclick = () => {
  peso.stepDown();
  peso.oninput();
};
porId('mas').onclick = () => {
  peso.stepUp();
  peso.oninput();
};
porId('restaurar').onclick = () => {
  muestras.forEach((m, i) => {
    pesos[i] = m.gramos;
  });
  elegir(seleccion);
};

function imprimirUna(id) {
  hoja.replaceChildren(porId(id).firstElementChild.cloneNode(true));
  window.print();
}
window.addEventListener('afterprint', actualizar);
porId('imprimir').onclick = () => imprimirUna('vista');
porId('imprimir-todas').onclick = () => {
  actualizar();
  window.print();
};
porId('imprimir-manual').onclick = () => imprimirUna('control');

const manual = porId('manual');
const control = porId('control');
const errorManual = porId('error-manual');
manual.oninput = () => {
  control.hidden = porId('imprimir-manual').hidden = errorManual.hidden = true;
};
manual.onsubmit = (evento) => {
  evento.preventDefault();
  manual.oninput();
  try {
    const plu = porId('plu').value.trim();
    const centavos = centavosDesdeDecimal(porId('importe').value.replace(',', '.'));
    const codigo = generarCodigo(plu, centavos);
    control.replaceChildren(ficha({ plu, centavos, codigo }));
    control.hidden = porId('imprimir-manual').hidden = false;
  } catch (e) {
    errorManual.textContent = e.message;
    errorManual.hidden = false;
  }
};
porId('panel').hidden = location.protocol === 'file:';
elegir(0);
