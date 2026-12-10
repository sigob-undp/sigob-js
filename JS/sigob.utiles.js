/*?********************************LICENSE**************************************** 
 * 
 * Copyright 1992-2016 PROYECTO PNUD-SIGOB
 * 
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 * 
 *   http://www.apache.org/licenses/LICENSE-2.0
 * 
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * *****************************************************************************
 * Developed by:
 * Alejandro Genovesi Calzada (Coordination and development)
 * Arturo Martínez Mardones
 * Romualdo Rijo Disla
 * Alejandro Lamónaca Downes
 * *****************************************************************************
 * Este software utiliza software de terceros y la lista de ellos y sus licencias
 * se incorporan en el directorio "Componentes de terceros"
 ********************************END LICENSE************************************?*/

/**
 * @fileOverview Extensiones de sigob$ para implementar funciones útiles para cualquier otra cosa
 * @namespace sigob$
 * @module sigob.utiles
 */
var sigob$ = (function (sigob$, window, $, moment, undefined) {
  'use strict';

  // Cache de objetos y valores frecuentes para mejorar rendimiento
  const math = Math;
  const objectProto = Object.prototype;
  const hasOwnProperty = objectProto.hasOwnProperty;
  const cachePaises = {};

  /**
   * Formatea una fecha con formato ISO sin zona horaria
   * @param {Date} date - Objeto fecha a formatear
   * @returns {string} - Fecha con formato ISO sin la zona horaria
   */
  const formatearFechaISO = date => moment(date).format().substring(0, 19);

  /// IMPORTANTE: Para evitar que JSON.stringify cambie el valor de los objetos Date quitando la zona
  /// horaria, se sobreescribe el método toJSON del objeto Date. Esto es necesario para mantener
  /// la compatibilidad con el servidor Web API .NET Core.
  Date.prototype.toJSON = function () {
    return formatearFechaISO(this);
  };

  // Si no existe el método structuredClone, se define una versión simple
  if (typeof window.structuredClone === 'undefined') {
    window.structuredClone = (value) =>
      JSON.parse(JSON.stringify(value))
  }

    const
    // criterios de fecha predefinidos para búsqueda rápida
    _periodoFijoFecha = {
      HOY: 0,
      AYER: 1,
      ESTA_SEMANA: 2,
      SEMANA_PASADA: 3,
      ESTE_MES: 4,
      MES_PASADO: 5,
      ESTE_TRIMESTRE: 6,
      TRIMESTRE_PASADO: 7,
      ESTE_ANNO: 8,
      ANNO_PASADO: 9
    },
    // textos de los criterios de fecha predefinidos
    _textoPeriodoFijo = [
      "{{Hoy}}",
      "{{Ayer}}",
      "{{Esta semana}}",
      "{{Semana pasada}}",
      "{{Este mes}}",
      "{{Mes pasado}}",
      "{{Este trimestre}}",
      "{{Trimestre pasado}}",
      "{{Este año}}",
      "{{Año pasado}}"
    ];


  /**
   * @namespace sigob$.Utiles
   * @description Funciones de utilidad general para cualquier módulo o vista. No dependen de ningún módulo específico y no deberían
   * depender de nada más que de librerías genéricas como jQuery o moment.
   */
  sigob$.Utiles = {
    /**
     * Obtener las fechas de inicio y fin para un período fijo dado. Por ejemplo, para el período "Este mes", devuelve la fecha de
     * inicio del mes actual y la fecha de fin del mes actual.
     * @param {*} periodo 
     * @returns {Array} Array con dos elementos: [fechaInicio, fechaFin] para el período fijo dado
     */
    obtenerFechasPeriodoFijo: function (periodo) {
      let _inicio, _fin,
        _hoy = moment();

      // usando la biblioteca moment, obtener las fechas de inicio y fin para el período fijo
      switch (Number(periodo)) {
        case _periodoFijoFecha.HOY:
          _inicio = _hoy.startOf("day");
          _fin = _hoy.clone().endOf("day");
          break;

        case _periodoFijoFecha.AYER:
          _inicio = _hoy.subtract(1, "days").startOf("day");
          _fin = _inicio.clone().endOf("day");
          break;

        case _periodoFijoFecha.ESTA_SEMANA:
          _inicio = _hoy.weekday(1).startOf("day");
          _fin = _hoy.clone().weekday(7).endOf("day");
          break;

        case _periodoFijoFecha.SEMANA_PASADA:
          _inicio = _hoy.subtract(1, "week").weekday(1).startOf("day");
          _fin = _inicio.clone().weekday(7).endOf("day");
          break;

        case _periodoFijoFecha.ESTE_MES:
          _inicio = _hoy.startOf("month");
          _fin = _hoy.clone().endOf("month");
          break;

        case _periodoFijoFecha.MES_PASADO:
          _inicio = _hoy.subtract(1, "month").startOf("month");
          _fin = _inicio.clone().endOf("month");
          break;

        case _periodoFijoFecha.ESTE_TRIMESTRE:
          _inicio = _hoy.startOf("quarter");
          _fin = _hoy.clone().endOf("quarter");
          break;

        case _periodoFijoFecha.TRIMESTRE_PASADO:
          _inicio = _hoy.subtract(1, "quarter").startOf("quarter");
          _fin = _inicio.clone().endOf("quarter");
          break;

        case _periodoFijoFecha.ESTE_ANNO:
          _inicio = _hoy.startOf("year");
          _fin = _hoy.clone().endOf("year");
          break;

        default:// case _periodoFijoFecha.ANNO_PASADO:
          _inicio = _hoy.subtract(1, "year").startOf("year");
          _fin = _inicio.clone().endOf("year");
          break;
      }

      return [_inicio, _fin];
    },

    /**
     * Obtener un título legible para un período fijo dado, incluyendo las fechas de inicio y fin formateadas. Por ejemplo,
     * para el período "Este mes", devuelve "Este mes (01/09/2025 - 30/09/2025)".
     * @param {*} periodo 
     * @returns {string} Título legible para el período fijo dado
     */
    obtenerTituloPeriodoFijo: function (periodo) {
      periodo = Number(periodo);

      // si el período no es un período fijo válido, devolver una cadena vacía
      if (periodo < _periodoFijoFecha.HOY || periodo > _periodoFijoFecha.ANNO_PASADO)
        return "";

      // obtener las fechas de inicio y fin para el período fijo y el texto del período fijo
      let [_inicio, _fin] = this.obtenerFechasPeriodoFijo(periodo);

      let _titulo = _textoPeriodoFijo[periodo];

      switch (periodo) {
        // para hoy y ayer, mostrar solo la fecha de inicio, ya que el inicio y el fin son el mismo día
        case _periodoFijoFecha.HOY:
        case _periodoFijoFecha.AYER:
          return `${_titulo} (${_inicio.format("L")})`;

        default:// para el resto de los períodos fijos, mostrar las fechas de inicio y fin como un rango
          return `${_titulo} (${_inicio.format("L")} - ${_fin.format("L")})`;
      }
    },

    periodoFijoFecha: _periodoFijoFecha,
    textoPeriodoFijo: _textoPeriodoFijo,

    /**
     * Obtener la lista de países según la cultura actual del sistema.
     * Utiliza un caché para evitar solicitudes repetidas.
     * @returns {Promise<Array>} Lista de países
     */
    obtenerListaPaises: async () => { 
      // obtener la cultura actual del sistema y extraer los dos primeros caracteres (código de país)
      const culturaActual = sigob$.Sistema.cultura.substr(0, 2);

      // si ya se ha obtenido la lista de países para la cultura actual, devolverla desde el caché
      if (cachePaises[culturaActual]) {
        return cachePaises[culturaActual];
      }

      // construir la URL para obtener la lista de países en formato JSON según la cultura actual
      const url = sigob$.parametros.recursos.$sigob + `/json/paises.${culturaActual}.json`;

      try {
        const respuesta = await fetch(url);
        if (!respuesta.ok) {
          throw new Error(`Error al obtener la lista de países: ${respuesta.statusText}`);
        }
        const paises = await respuesta.json();

        // almacenar la lista de países en el caché para la cultura actual y devolverla
        cachePaises[culturaActual] = paises;
        
        return paises;
      }
      catch (error) {
        sigob$.AJAX.errorHandler(error);
      }
    },
    
    /**
     * Obtener una clave de datos normalizada a partir de una URL
     * @param {string} url - URL a normalizar
     * @returns {string} - URL normalizada para usar como clave
     */
    claveURL: url => {
      const indiceParametros = url.indexOf("?");
      let clave = indiceParametros > -1 ? url.substring(0, indiceParametros) : url;

      return clave.startsWith("/") ? clave : `/${clave}`;
    },

    /**
     * Obtener propiedades de un objeto que son datos (no métodos ni arrays)
     * @param {Object} o - Objeto a evaluar
     * @returns {Array} - Lista de propiedades que son datos
     */
    obtenerPropiedadesCampos: o => {
      if (o === null || (typeof o !== "object" && typeof o !== "function")) {
        throw new TypeError("obtenerPropiedades debe ser llamado usando un objeto como argumento");
      }

      return Object.keys(o).filter(key =>
        hasOwnProperty.call(o, key) &&
        typeof o[key] !== "function" &&
        !Array.isArray(o[key])
      );
    },

    /**
     * Copiar en un objeto destino el valor de los campos de un objeto fuente que tienen el mismo nombre en ambos.
     * @param {Object} fuente - Objeto fuente de datos
     * @param {Object} destino - Objeto destino donde copiar datos
     * @returns {boolean} - true si se copió al menos un campo
     */
    copiarCamposExistentesObjeto: (fuente, destino) => {
      if (fuente === null || (typeof fuente !== "object" && typeof fuente !== "function")) {
        throw new TypeError("copiarCamposExistentesObjeto debe ser llamado usando un objeto como argumento");
      }

      let comparteCampos = false;
      const keys = Object.keys(fuente);
      const esObservable = destino instanceof kendo.Observable;

      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (key in destino) {
          if (key === "uid" || typeof destino[key] === "function") continue;

          if (destino[key] instanceof kendo.data.DataSource) {
            destino[key].data(fuente[key] || []);
          }
          else {
            if (esObservable) {
              destino.set(key, fuente[key]);
            } else {
              destino[key] = fuente[key];
            }
          }

          comparteCampos = true;
        }
      }

      return comparteCampos;
    },

    /**
     * Empaqueta datos en formato TRegistroDatos para intercambio con API
     * @param {Object} datos - Datos a empaquetar
     * @param {Object} flags - Flags adicionales
     * @returns {Object} - Datos empaquetados
     */
    empaquetarCampos: (datos, flags = {}) => {
      // Si los datos a empaquetar incluyen un método toJSON(), se ajusta el objeto para que los datos a empaquetar sean simples
      if (datos && typeof datos.toJSON === 'function') {
        datos = datos.toJSON();
      }

      return {
        campos: datos,
        nuevo: !!flags.nuevo,
        editado: !!flags.editado,
        eliminado: !!flags.eliminado,
        uid: flags.uid
      };
    },

    /**
     * Crea un objeto sin las propiedades especificadas. Es el opuesto de extraerCamposObjeto
     * @param {Object} o - Objeto fuente
     * @param {...string} campos - Campos a omitir
     * @returns {Object} - Nuevo objeto sin los campos especificados
     */
    omitirCamposObjeto: (o, ...campos) => {
      // Conjunto para optimizar búsqueda
      const camposSet = new Set(campos);
      return Object.fromEntries(
        Object.entries(o).filter(([campo]) => !camposSet.has(campo))
      );
    },

    /**
     * Crea un objeto solo con las propiedades especificadas. Es el opuesto de omitirCamposObjeto
     * @param {Object} o - Objeto fuente
     * @param {...string} campos - Campos a incluir
     * @returns {Object} - Nuevo objeto con solo los campos especificados
     */
    extraerCamposObjeto: (o, ...campos) => {
      const resultado = {};
      for (let i = 0; i < campos.length; i++) {
        const campo = campos[i];
        if (campo in o) {
          resultado[campo] = o[campo];
        }
      }
      return resultado;
    },

    /**
     * Ajusta la altura de una grilla Kendo para que use todo el espacio disponible en su contenedor
     * @param {Object} grilla - Instancia de Kendo.Grid
     */
    ajustarAltoGrilla: grilla => {
      const marco = grilla.wrapper;
      const contenido = grilla.content;
      const top = marco.offset().top;
      let altura = $(window).height() - top - 40;

      marco.height(altura);
      altura = marco.innerHeight();

      // Calcular altura de todos los elementos excepto el contenido
      let altoInterior = 0;
      const otros = marco.children().not(".k-grid-content");
      for (let i = 0; i < otros.length; i++) {
        altoInterior += $(otros[i]).outerHeight();
      }

      contenido.height(altura - altoInterior);
    },

    /**
     * Obtener representación legible de tamaño en bytes
     * @param {number} bytes - Tamaño en bytes
     * @returns {string} - Tamaño formateado con unidad apropiada
     */
    tamañoBytes: bytes => {
      if (bytes === 0) return '0 Bytes';
      const k = 1000;
      const unidades = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + unidades[i];
    },

    /**
     * Decodifica texto HTML que incluye secuencias de caracteres para reemplazar acentos o caracteres especiales, y devolver el texto sin codificadores
     * @param {string} html - Texto HTML
     * @returns {string} - Texto decodificado
     */
    decodificar: html => {
      if (!html) return null;

      // Crear el elemento textarea solo una vez y reutilizarlo
      const textarea = document.createElement("textarea");
      textarea.innerHTML = html;
      const result = textarea.value;

      return result;
    },

    /**
     * Divide un texto si su largo es mayor a una longitud dada, dividirlo en líneas separadas por \n
     * @param {string} texto - Texto a dividir
     * @param {number} largoLinea - Longitud máxima por línea
     * @returns {string} - Texto formateado con saltos de línea
     */
    dividirTextoLineas: (texto, largoLinea = 30) => {
      const largo = texto.length;

      if (largo <= largoLinea) return texto;

      const palabras = texto.split(' ');
      let linea = '';
      let resultado = '';

      for (let i = 0; i < palabras.length; i++) {
        const palabraActual = palabras[i];
        const lineaTentativa = linea ? linea + ' ' + palabraActual : palabraActual;

        if (lineaTentativa.length > largoLinea) {
          resultado += (resultado ? '\n' : '') + linea;
          linea = palabraActual;
        } else {
          linea = lineaTentativa;
        }
      }

      // Agregar última línea
      if (linea) {
        resultado += (resultado ? '\n' : '') + linea;
      }

      return resultado;
    },

    /**
     * Genera un formato de número según parámetros
     * @param {boolean} separadorMiles - Incluir separador de miles
     * @param {number} cantidadDecimales - Cantidad de decimales
     * @returns {string} - Formato de número
     */
    formatoNumero: (separadorMiles, cantidadDecimales) => {
      let formato = '#';

      if (separadorMiles) {
        formato += ',###';
      }

      if (cantidadDecimales > 0) {
        formato += '.' + '#'.repeat(cantidadDecimales);
      }

      return formato;
    },

    /**
     * Obtiene la extensión de un archivo en minúsculas
     * @param {string} archivo - Nombre del archivo
     * @returns {string} - Extensión del archivo
     */
    extensionArchivo: archivo => {
      if (!archivo || archivo.indexOf('.') === -1) {
        return '';
      }
      return archivo.split('.').pop().toLowerCase();
    },

    /**
     * Calcula similitud entre dos cadenas usando algoritmo Sørensen–Dice
     * @param {string} str1 - Primera cadena
     * @param {string} str2 - Segunda cadena
     * @param {number} substringLength - Longitud de fragmentos a comparar
     * @param {boolean} caseSensitive - Si la comparación distingue mayúsculas
     * @returns {number} - Valor de similitud entre 0 y 1
     */
    stringSimilarity: (str1, str2, substringLength = 2, caseSensitive = false) => {
      // Validar entradas para evitar errores
      if (typeof str1 !== 'string' || typeof str2 !== 'string') {
        return 0;
      }

      // Normalizar case si es necesario
      const s1 = caseSensitive ? str1 : str1.toLowerCase();
      const s2 = caseSensitive ? str2 : str2.toLowerCase();

      // Casos base
      if (s1.length < substringLength || s2.length < substringLength) {
        return 0;
      }

      // Usar Map para almacenar fragmentos
      const map = new Map();
      const limit1 = s1.length - (substringLength - 1);

      // Procesar primera cadena
      for (let i = 0; i < limit1; i++) {
        const substr = s1.substring(i, i + substringLength);
        map.set(substr, (map.get(substr) || 0) + 1);
      }

      // Comparar con segunda cadena
      let match = 0;
      const limit2 = s2.length - (substringLength - 1);

      for (let i = 0; i < limit2; i++) {
        const substr = s2.substring(i, i + substringLength);
        const count = map.get(substr) || 0;

        if (count > 0) {
          map.set(substr, count - 1);
          match++;
        }
      }

      // Calcular coeficiente
      return (match * 2) / (s1.length + s2.length - ((substringLength - 1) * 2));
    },

    /**
     * Convierte fechas para JSON.stringify preservando la zona horaria
     * @param {Date} date - Fecha a formatear
     * @returns {string} - Fecha formateada
     */
    formatearFecha: formatearFechaISO
  };

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery, window.moment);