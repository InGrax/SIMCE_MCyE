import { consultarApi } from '../servicios/sesion.js';
import { useConsultaPanel } from './useConsultaPanel.js';

const previsualizar = (datos) => consultarApi('/cms/vista-previa', { metodo: 'POST', datos });

export function useVistaPrevia() {
  return useConsultaPanel(previsualizar, { alMontar: false });
}
