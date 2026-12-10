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
 * @fileOverview Extensiones de sigob$ para manejo de llamadas AJAX usando JQuery y el API Fetch
 * @namespace sigob$
 * @module sigob.ajax
 */
var sigob$ = (function (sigob$, window, $, kendo, undefined) {
  'use strict';

  /**
   * Crea los alias "done" y "fail" para los métodos "then" y "catch" del objeto Promise
   * con el fin de evitar el reemplazo de todas las llamadas a métodos de sigob$.AJAX 
   * que esperaban recibir un objeto JQuery Deferred (que tiene los métodos "done" y "fail"), 
   * pero que ahora reciben promesas JS.
   */
  if (!Promise.prototype.done) {
    Promise.prototype.done = Promise.prototype.then;
  }
  if (!Promise.prototype.fail) {
    Promise.prototype.fail = Promise.prototype.catch;
  }

  // Cache de elementos DOM para mejorar rendimiento
  const _documento = $(window.document);
  const _body = $(window.document.body);

  // Semáforo global para sincronizar operaciones AJAX en ciclos de renovación de token de autorización
  const _semaforo = new sigob$.Semaforo();
  let _timer = null; // Timer para el ciclo de renovación de token de autorización
  let _cicloRenovacionesActivo = false; // Flag para evitar iniciar múltiples ciclos concurrentes
  let _renovacionEnCurso = false; // Flag para evitar solapamiento entre ejecuciones del ciclo
  let _proximaRenovacionEn = 0; // Marca de tiempo objetivo para la siguiente renovación
  let _resolverEspera = null; // Callback de liberación para espera activa del ciclo
  const INTERVALO_RENOVACION_MS = 30000;

  // El semáforo siempre debe comenzar en verde
  _semaforo.ponerVerde();

  // Evento "ajaxSend" de JQuery, para mostrar un indicador de progreso cada vez que se inicie una llamada AJAX
  _documento.ajaxSend(() => kendo.ui.progress(_body, true));

  // Evento "ajaxComplete" de JQuery, para analizar la respuesta a cada llamada AJAX
  _documento.ajaxComplete((event, request) => {
    // Si el servidor devuelve un estado 401 (sin autorización), se recargará la aplicación para iniciar sesión de nuevo
    if ((request.status === 401) && sigob$.Sesion.activa()) {
      sigob$.GUI.mostrarAviso("{{Su sesión ha caducado. Por favor inicie sesión nuevamente}}", "info");

      // Se cierra la sesión incondicionalmente
      sigob$.Sesion.abandonar();

      // Si hay un timer activo, liberarlo
      sigob$.AJAX.finalizarCicloRenovaciones();
    } else {
      kendo.ui.progress(_body, false);
    }
  });

  // Globalmente se configura que el método $.ajax use el caché del browser
  $.ajaxSetup({
    cache: true,
    async: true
  });

  /**
   * Función privada para realizar la renovación remota del token de autorización de usuario
   * Usa el patrón semáforo para prevenir múltiples renovaciones concurrentes
   * @private
   * @async
   * @returns {Promise<void>}
   */
  const _renovarToken = async () => {
    await _semaforo.esperar(); // Esperar que el semáforo global esté en verde
    await _semaforo.ponerRojo(); // A partir de ahora bloquear accesos al semáforo

    try {
      if (sigob$.Sesion.activa()) {
        // Pedir renovación del token
        await sigob$.Sesion.renovar();
      }
    } catch (error) {
      console.warn('Error renovando token:', error);
    } finally {
      _semaforo.ponerVerde(); // Siempre liberar el semáforo
    }
  };

  /**
   * Recalcula la marca de tiempo de la próxima renovación para mantener la cadencia objetivo.
   * @private
   * @param {number} ahora - Marca de tiempo actual
   */
  const _normalizarProximaRenovacion = (ahora) => {
    if (!_proximaRenovacionEn || _proximaRenovacionEn <= ahora) {
      _proximaRenovacionEn = ahora + INTERVALO_RENOVACION_MS;
      return;
    }

    while (_proximaRenovacionEn <= ahora) {
      _proximaRenovacionEn += INTERVALO_RENOVACION_MS;
    }
  };

  /**
   * Espera la próxima ventana de renovación y conserva la referencia del timeout activo.
   * @private
   */
  const _esperarSiguienteRenovacion = () => {
    const ahora = Date.now();
    _normalizarProximaRenovacion(ahora);
    const demora = Math.max(0, _proximaRenovacionEn - ahora);

    return new Promise(resolve => {
      _resolverEspera = () => {
        _resolverEspera = null;
        _timer = null;
        resolve();
      };

      _timer = setTimeout(_resolverEspera, demora);
    });
  };

  /**
   * Bucle único de renovación de sesión sin recursión.
   * @private
   */
  const _iniciarLoopRenovaciones = async () => {
    while (_cicloRenovacionesActivo) {
      await _esperarSiguienteRenovacion();

      if (!_cicloRenovacionesActivo) {
        break;
      }

      if (_renovacionEnCurso) {
        continue;
      }

      _renovacionEnCurso = true;

      try {
        await _renovarToken();
      } finally {
        _renovacionEnCurso = false;
      }
    }
  };

  // Constantes tomadas desde sigob.sw.js para marcar operaciones AJAX de sistema
  const SIGOB_LOGIN = "X-SIGOB-Login";
  const SIGOB_RENOVACION = "X-SIGOB-Renovacion";
  const SIGOB_URL_DIRECTA = "X-SIGOB-URL";
  const SIGOB_ABANDONO = "X-SIGOB-Abandono";
  const SIGOB_LOGOUT = "X-SIGOB-Cierre";
  const SIGOB_DOCUMENTO = "X-SIGOB-DOCUMENTO";
  const SIGOB_HUELLA = "X-SIGOB-Huella";
  const SIGOB_OTP = "X-SIGOB-OTP";
  const SIGOB_TOKEN_RENOVACION = "X-SIGOB-Token-Renovacion";

  /**
   * Funciones de soporte a operaciones AJAX
   * @namespace sigob$.AJAX
   */
  sigob$.AJAX = {
    /**
     * Inicia ciclo de renovación de token de autorización, que cada 30 segundos llamará 
     * al servidor remoto para realizar la renovación
     * @returns {number} ID del timer
     */
    iniciarCicloRenovaciones: function () {
      if (_cicloRenovacionesActivo) {
        return _timer;
      }

      _cicloRenovacionesActivo = true;
      _renovacionEnCurso = false;
      _proximaRenovacionEn = Date.now() + INTERVALO_RENOVACION_MS;
      _resolverEspera = null;

      _iniciarLoopRenovaciones();

      // Se mantiene el primer disparo a los 30 segundos, igual que el comportamiento histórico.

      return _timer;
    },

    /**
     * Finaliza ciclo de renovación de token de autorización
     */
    finalizarCicloRenovaciones: function () {
      _cicloRenovacionesActivo = false;
      _renovacionEnCurso = false;
      _proximaRenovacionEn = 0;

      if (_timer) {
        clearTimeout(_timer);
        _timer = null;
      }

      if (_resolverEspera) {
        const liberar = _resolverEspera;
        _resolverEspera = null;
        liberar();
      }
    },

    /**
     * Manejador genérico de errores en llamadas AJAX, que puede usarse como 
     * parámetro de un método .fail o .catch en una promesa o un Deferred
     * @param {Object|string} jqXHR - Objeto jQuery XHR o cadena de error
     * @param {string} textStatus - Texto de estado de jQuery
     * @param {string} errorThrown - Mensaje de error
     * @returns {boolean|never} False si la sesión caducó (401), o lanza excepción
     */
    errorHandler: function (jqXHR, textStatus, errorThrown) {
      // Ocultar indicador de espera en todos los casos
      sigob$.GUI.ocultarEspera();

      // Si la sesión caducó (código 401), se lanza una excepción para que el manejador global de
      // ajaxComplete se encargue de redirigir al login.
      if (jqXHR && jqXHR.status === 401 && sigob$.Sesion.activa()) {
        const err = new Error("SIGOB_UNAUTHORIZED");
        err.name = "SigobUnauthorizedError";
        err.status = 401;
        err.handled = true;
        throw err;
      }

      let _mensajeError;

      // Determinar el tipo de error y obtener el mensaje adecuado
      if (typeof jqXHR === 'string') {
        _mensajeError = jqXHR;
      } else if (jqXHR instanceof Error) {
        _mensajeError = jqXHR.message;
      } else if (jqXHR.responseJSON && jqXHR.responseJSON.title) {
        _mensajeError = `<b>${jqXHR.responseJSON.title}</b><ul>`;

        if (jqXHR.responseJSON.errors) {
          for (const e in jqXHR.responseJSON.errors) {
            if (Object.prototype.hasOwnProperty.call(jqXHR.responseJSON.errors, e)) {
              _mensajeError += `<li>${jqXHR.responseJSON.errors[e][0]}</li>`;
            }
          }
        }

        _mensajeError += `</ul>`;
      }
      else if (jqXHR.Mensaje || jqXHR.MensajeError || jqXHR.Error) { 
        _mensajeError = jqXHR.Mensaje || jqXHR.MensajeError || jqXHR.Error;
      } else {
        _mensajeError = jqXHR.responseText || jqXHR.statusText || errorThrown;
      }

      // Mostrar mensaje de error
      sigob$.GUI.mostrarAviso(_mensajeError, "error");

      console.error(_mensajeError, jqXHR);

      // Lanzar error para propagar la excepción
      throw new Error(_mensajeError);
    },

    /**
     * Guarda los valores de un formulario en sessionStorage para su posterior recuperación.
     * Este método se usa en aquellos formularios de búsqueda desde los que se accede a una ficha de registro.
     * Cuando eso pasa y después se desea volver a la búsqueda el formulario estará vacío (será cargado de nuevo).
     * Para evitar esto, este método permite guardar los criterios de búsqueda para que al volver de la ficha de registro
     * se pueda recuperar el estado en que estaba el formulario de búsqueda antes de abrir el registro.
     * @param {HTMLElement|jQuery} form - Elemento del formulario a guardar
     */
    respaldarValores: function (form) {
      form = $(form);
      // Obtener clave correspondiente a la url destino del formulario
      const clave = sigob$.Utiles.claveURL(sigob$.Navegador.actual());
      sessionStorage.setItem(clave, form.serialize());
    },

    /**
     * Prepara headers para una llamada AJAX. Si hay una sesión activa, 
     * el método agrega el token JWT a los encabezados para su envío.
     * @async
     * @param {Object} [headers={}] - Objeto opcional con los encabezados que se desea incluir
     * @returns {Promise<Object>} Headers con token de autorización
     */
    prepararHeaders: async function (headers = {}) {
      await _semaforo.esperar();

      if (!headers[SIGOB_HUELLA] && sigob$.Dispositivo?.obtenerHuellaLocal) {
        headers[SIGOB_HUELLA] = sigob$.Dispositivo.obtenerHuellaLocal() || "";
      }

      if (sigob$.Sesion.activa()) { // Se incluye el token JWT de la sesión
        headers["Authorization"] = `Bearer ${sigob$.Sesion.token}`;
      }

      return headers;
    },

    /**
     * Descarga un archivo desde un servidor usando el API fetch disponible en browsers modernos.
     * El método se usa cuando no es posible usar "location.href" por la necesidad de enviar un token JWT
     * al servidor que enviará el archivo.
     * El método usa el API fetch para descargar un archivo como un BLOB al browser. Una vez descargado usa
     * el método kendo.SaveAs para guardarlo localmente.
     * @async
     * @param {string} url - URL que devolverá el archivo
     * @param {string} [nombre] - Nombre del archivo a descargar, que será desplegado al usuario como opción para guardarlo
     * @param {Object} [datos] - Datos adjuntos que se desea enviar junto con la solicitud de descarga en formato JSON
     * @param {Object} [headers] - Encabezados personalizados para enviar junto con la solicitud de descarga
     * @returns {Promise} Promesa que se resuelve cuando la descarga completa
     */
    descargarArchivo: async function (url, nombre, datos, headers) {
      kendo.ui.progress(_body, true);

      if (nombre) {
        sigob$.GUI.mostrarAviso(`{{Descargando archivo}} <b>${nombre}</b>.`);
      } else {
        sigob$.GUI.mostrarAviso("{{Descargando archivo}}");
      }

      // Preparar headers para llamada AJAX
      headers = await sigob$.AJAX.prepararHeaders(headers);
      headers[SIGOB_DOCUMENTO] = "true";

      // Si hay datos a enviar y los mismos no están en formato string, se procesan con JSON.stringify
      datos = datos && (typeof datos === 'object') ? JSON.stringify(datos) : datos;

      if (datos)
        headers["Content-Type"] = "application/json; charset=utf-8";

      try {
        const parametros = {
          headers,
          cache: "no-store"
        }

        if (datos) {
          parametros.method = "POST";
          parametros.body = datos;
        }

        const response = await fetch(url, parametros);

        if (!response.ok) {
          throw new Error(response.statusText);
        }

        // Extraer nombre de archivo de la respuesta si no se proporcionó
        if (!nombre) {
          const contentDisposition = response.headers.get("content-disposition");
          if (contentDisposition) {
            let regex = contentDisposition.match(/filename="(.+)"/);
            if (!regex) {
              regex = contentDisposition.match(/filename=(.+)/);
            }
            if (regex) {
              nombre = decodeURI(regex[1]);
            }
          }
        }

        const blob = await response.blob();

        // Usar Kendo para guardar el BLOB como archivo local
        kendo.saveAs({
          dataURI: blob,
          fileName: nombre
        });

        return true;
      } catch (error) {
        console.warn('Error en descarga:', error);
        sigob$.GUI.mostrarAviso(`{{No fue posible descargar el archivo}} <b>${nombre || ''}</b>.`, "error");
        throw error;
      } finally {
        kendo.ui.progress(_body, false);
      }
    },

    /**
     * Descarga un archivo desde un servidor usando el API fetch disponible en browsers modernos, y devuelve
     * una referencia al archivo descargado en formato de Data-URL.
     * El método se usa cuando se debe descargar un archivo (documento o imagen) para desplegarlo en el cliente, 
     * pero que no se desea que el usuario lo guarde como un adjunto.
     * @async
     * @param {string} url - URL que devolverá el archivo
     * @param {Object} [headers] - Encabezados personalizados para enviar junto con la solicitud de descarga
     * @returns {Promise<string>} Promesa que se resuelve con la Data-URL
     */
    descargarArchivoURL: async function (url, headers) {
      kendo.ui.progress(_body, true);

      // Preparar headers para llamada AJAX
      headers = await sigob$.AJAX.prepararHeaders(headers);
      headers[SIGOB_DOCUMENTO] = "true";

      try {
        const response = await fetch(url, { headers });
        if (!response.ok) {
          throw new Error(response.statusText);
        }
        const blob = await response.blob();
        return URL.createObjectURL(blob);
      } catch (error) {
        console.warn('Error descargando archivo como URL:', error);
        throw error;
      }
      finally {
        kendo.ui.progress(_body, false);
      }
    },

    /**
     * Envía un POST con datos de un <form> en formato FormData al servidor. Este método se usa
     * cuando se desea enviar datos de un formulario en formato application/x-www-form-urlencoded,
     * como por ejemplo al querer enviar un archivo adjunto además de datos de formulario.
     * @async
     * @param {string} url - URL del servidor donde enviar los datos
     * @param {HTMLFormElement|FormData} form - Objeto DOM <form> a enviar u objeto FormData con campos listos para enviar
     * @param {Object} [headers] - Objeto opcional con encabezados adicionales a enviar al servidor
     * @returns {Promise} Objeto Promise que devuelve la llamada a $.post
     */
    enviarFORM: async function (url, form, headers) {
      if (!url) {
        return null;
      }

      const datos = form instanceof FormData ? form : new FormData(form);
      headers = await sigob$.AJAX.prepararHeaders(headers);

      return $.post({
        cache: false,
        url,
        data: datos,
        headers,
        contentType: false,
        processData: false
      });
    },

    /**
     * Envía un POST con datos en formato JSON al servidor. Este método se usa
     * en reemplazo del método jQuery.post, ya que el mismo envía los datos en formato 
     * application/x-www-form-urlencoded, y el servidor necesita recibir parámetros en formato application/json.
     * @async
     * @param {string} url - URL del servidor donde enviar los datos
     * @param {Object|string} datos - Objeto JSON con datos a enviar
     * @param {Object} [headers] - Objeto opcional con encabezados adicionales a enviar al servidor
     * @returns {Promise} Objeto Promise que devuelve la llamada a $.post
     */
    enviarJSON: async function (url, datos, headers) {
      if (!url) {
        return null;
      }

      headers = await sigob$.AJAX.prepararHeaders(headers);

      // Si hay datos a enviar y los mismos no están en formato string, se procesan con JSON.stringify
      const jsonData = datos && (typeof datos === 'object') ? JSON.stringify(datos) : datos;

      return $.post({
        cache: false,
        url,
        data: jsonData,
        headers,
        contentType: "application/json; charset=utf-8"
      });
    },

    /**
     * Obtiene datos en formato JSON desde el servidor. Este método usa internamente el método jQuery.getJSON,
     * pasándole los encabezados de identificador de sesión activa del sistema.
     * @async
     * @param {string} url - URL del servidor donde enviar los datos
     * @param {Object} [headers] - Objeto opcional con encabezados adicionales a enviar al servidor
     * @returns {Promise} Objeto Promise que devuelve la llamada a $.getJSON
     */
    leerJSON: async function (url, headers) {
      if (!url) {
        return null;
      }

      headers = await sigob$.AJAX.prepararHeaders(headers);

      return $.getJSON({
        url,
        headers
      });
    }
  };

  // Registrar constantes de intercambio AJAX para que sean usadas en el resto del sistema
  sigob$.AJAX.SIGOB_LOGIN = SIGOB_LOGIN;
  sigob$.AJAX.SIGOB_RENOVACION = SIGOB_RENOVACION;
  sigob$.AJAX.SIGOB_URL_DIRECTA = SIGOB_URL_DIRECTA;
  sigob$.AJAX.SIGOB_ABANDONO = SIGOB_ABANDONO;
  sigob$.AJAX.SIGOB_LOGOUT = SIGOB_LOGOUT;
  sigob$.AJAX.SIGOB_DOCUMENTO = SIGOB_DOCUMENTO;
  sigob$.AJAX.SIGOB_HUELLA = SIGOB_HUELLA;
  sigob$.AJAX.SIGOB_OTP = SIGOB_OTP;
  sigob$.AJAX.SIGOB_TOKEN_RENOVACION = SIGOB_TOKEN_RENOVACION;

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery, window.kendo);//# sourceURL=sigob.ajax.js