/*?********************************LICENSE**************************************** 
 * 
 * Copyright 1992-2019 PROYECTO PNUD-SIGOB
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
 * @fileoverview ServiceWorker para manejo seguro de tokens y estado de sesión en SIGOB
 * @namespace sigob$
 * @version 2025.11.03
 */

// Importar librería para manejo de almacenamiento persistente, fundamental para obtener acceso a "idbKeyval" (almacén clave/valor basado en IndexedDB) que se usará para actuar como caché
importScripts("https://cdn.jsdelivr.net/npm/idb-keyval@6/dist/umd.js");

/**
 * Módulo principal del ServiceWorker de SIGOB
 * Maneja autenticación, tokens y ciclo de vida de sesiones en segundo plano
 */
(async _ => {
  /**
   * @const {string} Versión del service worker - Usada para cache-busting y control
   */
  const VERSION = "# 2026.06.30 - 11:15 #"; // Cambiar sólo este número para forzar actualización del SW

  /**
   * @const {boolean} Flag de depuración
   */
  const _DEBUG_ = false; // Activar sólo si es necesario

  // Endurecimiento de exposición: datos persistidos tienen TTL corto y sin tokens.
  const TTL_SESION_MS = 30 * 60 * 1000; // 30 minutos

  /**
   * @namespace sigobSW
   * @description Espacio de nombres para componentes del Service Worker
   */
  const sigobSW = {};

  /**
   * @class Semaforo
   * @description Implementa un mecanismo de sincronización similar a un semáforo usando promesas
   * @memberof sigobSW
   */
  sigobSW.Semaforo = function () {
    /** @private {Promise|null} Candado para cerrar semáforo */
    let _candado = null; // Inicialmente sin candado
    /** @private {Function} Llave para desbloquear el semáforo */
    let _llave = () => { }; // Función vacía por defecto

    return {
      /**
       * @description Pone el semáforo en rojo, bloqueando su estado hasta que se ponga en verde
       * @returns {Promise<void>}
       */
      ponerRojo: async function () {
        await _candado; // si el semáforo ya está en rojo, se debe esperar primero a que esté en verde

        // generar promesa que será el candado para cerrar el semáforo a partir de ahora
        _candado = new Promise(respuesta => {
          _llave = respuesta; // la función que resolverá la promesa se guarda para llamarla en ponerVerde()
        });
      },

      /**
       * @description Pone el semáforo en verde, desbloqueándolo
       */
      ponerVerde: function () {
        _llave(); // llamar a llave para desbloquear promesa y poner el semáforo en verde
        _candado = null; // anular candado para dejar el semáforo desbloqueado
      },

      /**
       * @description Espera a que el semáforo esté en verde
       * @returns {Promise<void>}
       */
      esperar: async function () {
        await _candado; // esperar a que _candado esté abierto (semáforo en verde)
      }
    };
  };

  /**
   * @class AlmacenSesiones
   * @description Gestor de almacenamiento y recuperación de sesiones activas
   * @memberof sigobSW
   */
  sigobSW.AlmacenSesiones = function (versionCache) {
    /** @private {Map} Colección en memoria de sesiones activas */
    const _almacen = new Map(); // Almacén de sesiones por id de pestaña del navegador

    /** @private {Semaforo} Semáforo para sincronizar acceso al almacén */
    const _semaforo = new sigobSW.Semaforo(); // Para sincronizar operaciones concurrentes

    /** @private {string} Clave para persistir en IndexedDB */
    const _versionClave = versionCache; // Utilizar la versión como clave para persistir el almacén

    /** @private {Map} Almacén de URLs de servicio originales para prevenir modificaciones */
    const _urlsServicioOriginales = new Map(); // Almacén para proteger URLs originales

    const _normalizarFechaHora = valor => {
      if (typeof valor === "number") return valor;

      const fecha = valor ? new Date(valor) : null;
      const tiempo = fecha ? fecha.getTime() : NaN;
      return Number.isFinite(tiempo) ? tiempo : 0;
    };

    const _estaExpirada = entrada => {
      if (!entrada) return true;
      const fechaHora = _normalizarFechaHora(entrada.fechaHora);

      if (!fechaHora) return true;

      return (Date.now() - fechaHora) > TTL_SESION_MS;
    };

    const _snapshotPersistible = () => {
      const resultado = new Map();

      _almacen.forEach((valor, clave) => {
        if (!valor || _estaExpirada(valor)) return;

        resultado.set(clave, {
          ventana: valor.ventana,
          identificador: valor.identificador,
          fechaHora: _normalizarFechaHora(valor.fechaHora),
          cliente: valor.cliente ? { ...valor.cliente } : null,
          otpPendiente: !!valor.otpPendiente,
          huella: "",
          token: null,
          tokenRenovacion: valor.tokenRenovacion || null,
          secretoSesion: null,
          timerTokens: null
        });
      });

      return resultado;
    };

    const _persistirCache = async () => {
      await idbKeyval.set(_versionClave, _snapshotPersistible());
    };

    const _purgarExpiradas = async () => {
      let cambio = false;

      for (let [clave, valor] of _almacen.entries()) {
        if (_estaExpirada(valor)) {
          _almacen.delete(clave);
          cambio = true;
        }
      }

      if (cambio) {
        await _persistirCache();
      }
    };

    return {
      /**
       * @description Restaura el almacén desde la caché persistente
       * @returns {Promise<void>}
       */
      restaurarDesdeCache: async function () {
        if (_DEBUG_) console.log("SW revisando caché", new Date());

        await _semaforo.ponerRojo(); // Bloquear acceso durante la restauración

        try {
          // Recuperar caché previa si existe (para casos donde el SW se reactiva tras inactividad)
          const _cache = await idbKeyval.get(_versionClave);

          if (_DEBUG_) {
            if (_cache) console.log(`SW caché encontrado`, _cache, new Date());
            else console.warn(`SW caché no encontrado`, new Date());
          }

          if (_cache && _cache.forEach) {
            _cache.forEach((valor, clave) => {
              if (!valor) return;

              const entrada = {
                ...valor,
                fechaHora: _normalizarFechaHora(valor.fechaHora),
                token: null,
                tokenRenovacion: valor.tokenRenovacion || null,
                secretoSesion: null,
                timerTokens: null,
                huella: ""
              };

              if (_estaExpirada(entrada)) return;

              _almacen.set(clave, entrada);

              if (_DEBUG_) console.log(`\$CACHE ${clave}`, entrada, new Date());
            });

            await _persistirCache();
          }
        } catch (error) {
          console.error("Error al restaurar caché:", error);
        } finally {
          _semaforo.ponerVerde(); // Desbloquear acceso al finalizar
        }
      },

      /**
       * @description Guarda una entrada en el almacén
       * @param {string} id - Identificador de la ventana/tab cliente
       * @param {Object} parametros - Datos de sesión a almacenar
       * @returns {Promise<void>}
       */
      guardarParametros: async function (id, parametros) {
        await _semaforo.ponerRojo(); // Bloquear acceso durante la modificación

        try {
          // Registrar timestamp para control de expiración
          parametros.fechaHora = Date.now(); // Marca de tiempo para controlar caducidad

          // Protección de URL de servicio: una vez establecida, no permitir cambios
          if (parametros.cliente && parametros.cliente.url_servicio) {
            // Verificar si ya tenemos una URL almacenada para este ID de sesión
            if (_urlsServicioOriginales.has(parametros.identificador)) {
              // Restaurar la URL original si se intenta modificar
              const urlOriginal = _urlsServicioOriginales.get(parametros.identificador);
              if (parametros.cliente.url_servicio !== urlOriginal) {
                // Detectamos un intento de modificación no autorizada - restaurar URL original
                if (_DEBUG_) {
                  console.warn(`SW SIGOB: Intento de modificar URL de servicio detectado. Restaurando URL original.`,
                    { original: urlOriginal, intentada: parametros.cliente.url_servicio }, new Date());
                }
                parametros.cliente.url_servicio = urlOriginal;
              }
            } else {
              // Primera vez que vemos esta sesión - almacenar URL original
              _urlsServicioOriginales.set(parametros.identificador, parametros.cliente.url_servicio);
              if (_DEBUG_) {
                console.log(`SW SIGOB: URL de servicio inicial registrada para sesión ${parametros.identificador}`,
                  parametros.cliente.url_servicio, new Date());
              }
            }
          }

          // Actualizar el almacén en memoria
          _almacen.set(id, parametros);
          await _purgarExpiradas();

          // Persistir a IndexedDB una versión sin datos sensibles.
          await _persistirCache();

          if (_DEBUG_)
            console.log(`SW guardó datos de ventana #${id} en caché de id ${parametros.identificador}`, { ...parametros, token: !!parametros.token, tokenRenovacion: !!parametros.tokenRenovacion, secretoSesion: undefined }, new Date());
        } catch (error) {
          console.error("Error al guardar parámetros:", error);
        } finally {
          _semaforo.ponerVerde(); // Desbloquear acceso al finalizar
        }
      },

      /**
       * @description Elimina una entrada del almacén
       * @param {string} id - Identificador de la ventana/tab cliente a eliminar
       * @returns {Promise<Object|null>} Elemento eliminado o null
       */
      quitarParametros: async function (id) {
        await _semaforo.ponerRojo(); // Bloquear acceso durante la eliminación

        let _elemento = null;

        try {
          _elemento = _almacen.get(id);

          if (_DEBUG_)
            console.log(`SW quitar del almacén datos de ventana #${id} en caché`, new Date());

          if (_elemento) {
            _almacen.delete(id);

            await _persistirCache(); // Actualizar persistencia

            if (_DEBUG_)
              console.log(`SW se eliminó ventana #${id} del caché con identificador ${_elemento.identificador}`, new Date());
          }
          else if (_DEBUG_) {
            console.warn(`SW no se encontró entrada de ventana #${id} en caché`, new Date());
          }
        } catch (error) {
          console.error("Error al quitar parámetros:", error);
        } finally {
          _semaforo.ponerVerde(); // Desbloquear acceso al finalizar
        }

        return _elemento; // Devolver el elemento eliminado o null
      },

      /**
       * @description Obtiene un elemento del almacén
       * @param {string} id - Identificador de la ventana/tab cliente
       * @returns {Promise<Object|null>} Datos almacenados o null si no existe
       */
      obtener: async function (id) {
        await _semaforo.esperar(); // Esperar si hay operaciones de escritura en curso

        const entrada = _almacen.get(id);

        if (!entrada) {
          return null;
        }

        if (_estaExpirada(entrada)) {
          await this.quitarParametros(id);
          return null;
        }

        return entrada;
      },

      /**
       * @description Busca una sesión por su identificador único
       * @param {string} identificadorSesion - Identificador único de sesión
       * @returns {Promise<Object|null>} Entrada encontrada o null
       */
      buscarPorIdentificador: async function (identificadorSesion) {
        await _semaforo.esperar(); // Esperar si hay operaciones de escritura en curso

        for (let entrada of _almacen.values()) {
          if (_estaExpirada(entrada)) {
            continue;
          }

          if (entrada && entrada.identificador === identificadorSesion) {
            return entrada; // Devolver la primera coincidencia
          }
        }

        return null; // No se encontró coincidencia
      },

      /**
       * @description Elimina todas las entradas y limpia la caché persistente
       * @returns {Promise<void>}
       */
      limpiar: async function () {
        await _semaforo.ponerRojo(); // Bloquear acceso durante la limpieza

        try {
          _almacen.clear();
          _urlsServicioOriginales.clear(); // Limpiar también el registro de URLs originales
          await idbKeyval.del(_versionClave); // Eliminar caché persistente
        } catch (error) {
          console.error("Error al limpiar almacén:", error);
        } finally {
          _semaforo.ponerVerde(); // Desbloquear acceso al finalizar
        }
      },

      /**
       * @description Obtiene el semáforo para operaciones de sincronización externas
       * @returns {sigobSW.Semaforo} Instancia del semáforo
       */
      obtenerSemaforo: function () {
        return _semaforo;
      }
    };
  };

  // Inicializar el semáforo y sistema de almacenamiento
  const _almacenSesiones = new sigobSW.AlmacenSesiones(VERSION);
  const _semaforo = _almacenSesiones.obtenerSemaforo();

  // Constantes de mensajería entre sigob$ y el Service Worker
  const INSCRIBIR_SESION = "INSCRIBIR"; // Registrar nueva sesión
  const RETOMAR_SESION = "RETOMAR";     // Continuar con sesión existente
  const REMOVER = "REMOVER";            // Desinstalar SW
  const PARAMETROS = "PARAMETROS";      // SW confirma que tiene parámetros
  const CIERRE = "CIERRE";              // Cerrar sesión

  // Constantes para marcadores de operaciones a monitorear
  const
    SIGOB_PARAMETROS = "X-SIGOB-PARAMETROS",  // Para marcar peticiones de parámetros
    SIGOB_LOGIN = "X-SIGOB-Login",            // Para marcar peticiones de login
    SIGOB_RENOVACION = "X-SIGOB-Renovacion",  // Para marcar peticiones de renovación de token
    SIGOB_URL_DIRECTA = "X-SIGOB-URL",        // Para marcar peticiones de URL directa
    SIGOB_ABANDONO = "X-SIGOB-Abandono",      // Para marcar peticiones de abandono (logout)
    SIGOB_LOGOUT = "X-SIGOB-Cierre",      // Para marcar peticiones de cierre de sesión explícitas
    SIGOB_DOCUMENTO = "X-SIGOB-DOCUMENTO",     // Para marcar peticiones de descarga de documentos
    SIGOB_HUELLA = "X-SIGOB-Huella",           // Huella del dispositivo enviada por el cliente
    SIGOB_OTP = "X-SIGOB-OTP",                 // Petición asociada a validación OTP
    SIGOB_TOKEN_RENOVACION = "X-SIGOB-Token-Renovacion"; // Refresh token para renovación de sesión

  /**
   * @description Maneja los eventos de instalación del Service Worker
   * @param {Event} event - Evento install
   */
  const manejarInstalacion = event => {
    // Solo se ejecuta cuando el navegador no tenía instalado el SW o ha descargado actualización
    console.info(`Se ha instalado SIGOB SW: Versión ${VERSION} y será actualizado el sitio`, new Date());

    // Activar este service worker lo antes posible sin esperar desactivación de versiones previas
    self.skipWaiting(); // Importante: para que tome el control inmediatamente
  };

  /**
   * @description Maneja el evento de activación del Service Worker
   * @param {Event} event - Evento activate
   */
  const manejarActivacion = event => {
    console.info(`Se ha activado SIGOB SW: Versión ${VERSION}`, new Date());

    // Restaurar caché previa y reclamar clientes
    event.waitUntil(
      Promise.all([
        _almacenSesiones.restaurarDesdeCache(), // Cargar datos de sesiones previas
        clients.claim() // Tomar control de los clientes existentes
      ])
    );

    self.skipWaiting();
  };

  /**
   * @description Procesa mensajes recibidos del cliente
   * @param {MessageEvent} event - Evento message con datos
   * @returns {Promise<boolean>} true si se procesó correctamente el mensaje
   */
  const procesarMensaje = async event => {
    if (!event.data) return false;

    // Manejar comando de desinstalación
    if (event.data === REMOVER) {
      if (_DEBUG_)
        console.warn(`DESINSTALANDO SIGOB SW: Versión ${VERSION}`, event.source.id, new Date());

      await _almacenSesiones.limpiar(); // Limpiar datos almacenados antes de desinstalar

      // Desregistrar el SW y refrescar todas las pestañas
      await self.registration.unregister();
      const tabs = await clients.matchAll({ type: 'window' });
      tabs.forEach(tab => tab.navigate(tab.url)); // Recargar pestañas para completar desinstalación

      return true;
    }

    // Manejar comando de renovación de sesión
    if (event.data === SIGOB_RENOVACION) {
      if (_DEBUG_)
        console.warn(`*** recibiendo mensaje ${SIGOB_RENOVACION} de tab ${event.source.id}`, new Date());

      // Esperar a que el semáforo esté disponible
      await _semaforo.esperar();

      if (_DEBUG_)
        console.warn(`*** enviando mensaje ${SIGOB_RENOVACION} de vuelta a tab ${event.source.id}`, new Date());

      const tab = await clients.get(event.source.id);
      tab.postMessage(SIGOB_RENOVACION); // Responder al cliente para confirmar renovación

      return true;
    }

    // Procesar mensajes con datos adicionales
    if (event.data.tipo) {
      switch (event.data.tipo) {
        case INSCRIBIR_SESION: {
          // Nueva función: verificar la autenticidad del mensaje
          const identificador = event.data.identificador;
          const secreto = event.data.secreto;
          const timestamp = event.data.timestamp;

          // Validar que el mensaje incluye los datos necesarios para la autenticación
          if (!identificador || !secreto || !timestamp) {
            console.error(`SW SIGOB: Intento de inscribir sesión con datos incompletos`, event.source.id, new Date());
            return false;
          }

          // Verificar que el timestamp no sea demasiado antiguo (30 segundos máximo)
          const ahora = Date.now();
          const diferencia = ahora - timestamp;
          if (diferencia > 30000 || diferencia < 0) { // 30 segundos o timestamp futuro
            console.error(`SW SIGOB: Intento de inscribir sesión con timestamp inválido`,
              { timestamp, diferencia }, event.source.id, new Date());
            return false;
          }

          if (_DEBUG_)
            console.warn(`SIGOB SW: Versión ${VERSION} inscribiendo ${identificador}`, event.source.id, new Date());

          // Guardar parámetros de sesión nueva, incluyendo el secreto para validaciones futuras
          await _almacenSesiones.guardarParametros(event.source.id, {
            ventana: event.source.id,
            identificador: identificador, // Identificador único generado por sigob$
            secretoSesion: secreto, // Guardar el secreto para autenticar mensajes futuros
            cliente: null, // Se llenará más tarde
            token: null, // Se obtendrá durante el login
            tokenRenovacion: null, // Se obtendrá durante el login
            timerTokens: null, // Para control de limpieza retrasada
            huella: "", // Huella del dispositivo reportada por el cliente
            otpPendiente: false
          });

          // Informar al cliente que ya puede continuar
          const tab = await clients.get(event.source.id);

          if (_DEBUG_)
            console.warn(`*** enviando mensaje ${PARAMETROS} a tab ${event.source.id}`, new Date());

          tab.postMessage(PARAMETROS); // Informar que está listo para recibir datos

          return true;
        }

        case RETOMAR_SESION: {
          const identificador = event.data.identificador;

          // Para retomar sesión, se verifica que el identificador sea válido
          // No necesitamos secreto porque la sesión ya está autenticada previamente
          if (!identificador) {
            console.error(`SW SIGOB: Intento de retomar sesión sin identificador`, event.source.id, new Date());
            return false;
          }

          // Buscar la entrada previa por identificador
          const sesionPrevia = await _almacenSesiones.buscarPorIdentificador(identificador);

          if (sesionPrevia) {
            // Eliminar la entrada antigua
            await _almacenSesiones.quitarParametros(sesionPrevia.ventana);

            // Cancelar temporizador de limpieza si estaba pendiente
            if (sesionPrevia.timerTokens) {
              clearTimeout(sesionPrevia.timerTokens);
              sesionPrevia.timerTokens = null;
            }

            // Crear una nueva entrada con la ventana actualizada
            sesionPrevia.ventana = event.source.id; // Actualizar id de ventana
            await _almacenSesiones.guardarParametros(event.source.id, sesionPrevia);

            if (_DEBUG_)
              console.info(`SIGOB SW: Versión ${VERSION} retomando ${identificador}`, event.source.id, new Date());

            return true;
          }

          if (_DEBUG_)
            console.warn(`SIGOB SW: Versión ${VERSION} retomando ${identificador} NO ENCONTRADO`, event.source.id, new Date());

          return false;
        }

        case CIERRE: {
          const identificador = event.data.identificador;

          if (!identificador) {
            console.error(`SW SIGOB: Intento de cierre sin identificador`, event.source.id, new Date());
            return false;
          }

          const datos = await _almacenSesiones.obtener(event.source.id);

          // Verificación de autenticidad del mensaje para operación de cierre
          if (!datos || datos.identificador !== identificador) {
            console.error(`SW SIGOB: Intento de cierre con identificador no válido`,
              { esperado: datos?.identificador, recibido: identificador }, event.source.id, new Date());
            return false;
          }

          if (datos) {
            console.log(`SW SIGOB * CIERRE versión ${VERSION} id ${identificador}`, event.source.id, new Date());

            // Limpiar tokens sensibles
            datos.token = datos.tokenRenovacion = null;

            // Limpiar temporizador si existe
            if (datos.timerTokens) {
              clearTimeout(datos.timerTokens);
              datos.timerTokens = null;
            }

            await _almacenSesiones.guardarParametros(event.source.id, datos);
          } else {
            console.warn(`SW SIGOB * CIERRE versión ${VERSION} id ${identificador} NO SE ENCONTRO ENTRADA EN ALMACEN`,
              event.source.id, event.data.parametros, new Date());

            // Crear una nueva entrada con la sesión cerrada
            await _almacenSesiones.guardarParametros(event.source.id, {
              ventana: event.source.id,
              identificador: identificador,
              cliente: event.data.parametros, // Guardar los parámetros recibidos
              token: null, // Sin token activo
              tokenRenovacion: null, // Sin token de renovación
              timerTokens: null // Sin temporizador pendiente
            });
          }

          return true;
        }

        default:
          if (_DEBUG_)
            console.warn(`SIGOB SW versión ${VERSION} recibe mensaje de tipo desconocido`, event.data, event.source.id, new Date());
          else
            console.warn("SIGOB SW recibe mensaje de tipo desconocido", event.data);

          return false;
      }
    }

    return false;
  };

  /**
   * @description Modifica la respuesta para ocultar tokens sensibles al cliente JavaScript
   * @param {Response} respuesta - Respuesta HTTP original
   * @param {Object} datos - Datos JSON de la respuesta
   * @param {Object} _parametros - Parámetros de sesión almacenados
   * @returns {Response} Respuesta modificada con tokens ocultos
   */
  const crearRespuestaSegura = (respuesta, datos, _parametros) => {
    // Crear una nueva respuesta con la misma estructura pero ocultando tokens
    const headers = new Headers(Array.from(respuesta.headers.entries()));

    // Modificar respuesta para ocultar tokens reales
    if (datos.token) {
      datos.token = true; // Ocultar valor real del token, pero mantener su presencia
    }

    if (datos.token_acceso) {
      datos.token_acceso = true; // Ocultar valor real del token de acceso
    }

    if (datos.token_renovacion) {
      datos.token_renovacion = !!_parametros.tokenRenovacion; // Ocultar valor real, indicar si existe
    }

    const body = JSON.stringify(datos);

    return new Response(body, {
      status: respuesta.status,
      statusText: respuesta.statusText,
      headers: headers
    });
  };

  /**
   * @description Maneja interceptación de peticiones de login
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original
   * @param {Object} _parametros - Parámetros de sesión actual
   * @returns {Promise<Response>} Respuesta procesada
   */
  const manejarPeticionLogin = async (id, peticion, _parametros) => {
    const huellaCliente = peticion.headers.get(SIGOB_HUELLA) || "";
    const respuesta = await fetch(peticion); // Enviar petición original

    if (respuesta.ok) {
      const datos = await respuesta.json();

      const otpRequerido = !!(datos?.otp_requerido || datos?.otpRequerido || datos?.requiere_otp || datos?.requiereOTP || (datos?.estado_cuenta === 100));

      _parametros.huella = huellaCliente;
      _parametros.otpPendiente = otpRequerido;

      if (datos.token) {
        // Almacenar tokens en el SW
        _parametros.token = datos.token; // Token JWT para autorización
        _parametros.tokenRenovacion = datos.token_renovacion; // Token de renovación

        await _almacenSesiones.guardarParametros(id, _parametros);

        // Devolver respuesta segura
        return crearRespuestaSegura(respuesta, datos, _parametros);
      }

      // En flujos OTP no hay token final todavía, pero se guarda estado mínimo para continuidad
      await _almacenSesiones.guardarParametros(id, _parametros);

      return new Response(JSON.stringify(datos), {
        status: respuesta.status,
        statusText: respuesta.statusText,
        headers: new Headers(Array.from(respuesta.headers.entries()))
      });
    }

    // Si ocurre error, devolver respuesta tal cual
    const clon = respuesta.clone();
    const texto = await clon.text();

    return new Response(texto, {
      status: respuesta.status,
      statusText: respuesta.statusText,
      headers: new Headers(Array.from(respuesta.headers.entries()))
    });
  };

  /**
   * @description Maneja interceptación de peticiones de renovación
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original
   * @param {Object} _parametros - Parámetros de sesión actual
   * @returns {Promise<Response>} Respuesta procesada
   */
  const manejarPeticionRenovacion = async (id, peticion, _parametros) => {
    const codigoObjetoActual = peticion.headers.get(SIGOB_RENOVACION);

    // Crear nueva request con los tokens almacenados
    const headers = new Headers(Array.from(peticion.headers.entries()));
    if (_parametros.token) {
      headers.set('Authorization', `Bearer ${_parametros.token}`); // Añadir token JWT
    } else {
      headers.delete('Authorization');
    }
    headers.set(SIGOB_TOKEN_RENOVACION, _parametros.tokenRenovacion);

    const _paquete = {
      tokenAcceso: _parametros.token,
      tokenRenovacion: _parametros.tokenRenovacion,
      codigoObjetoActual: codigoObjetoActual
    }

    const nuevaPeticion = new Request(
      `${_parametros.cliente.url_servicio}usuario/renovarsesion`,
      {
        method: "POST",
        cache: "no-store", // Importante: no usar caché para peticiones de renovación
        headers: headers,
        body: JSON.stringify(_paquete)
      }
    );

    const respuesta = await fetch(nuevaPeticion);

    if (respuesta.ok) {
      const datos = await respuesta.json();

      // Actualizar tokens si fueron recibidos
      if (datos.token) {
        _parametros.token = datos.token; // Nuevo token JWT
      }

      if (datos.token_renovacion) {
        _parametros.tokenRenovacion = datos.token_renovacion; // Nuevo token de renovación
      }

      await _almacenSesiones.guardarParametros(id, _parametros);

      // Devolver respuesta segura
      return crearRespuestaSegura(respuesta, datos, _parametros);
    }

    if (respuesta.status === 401) {
      _parametros.token = null;
      _parametros.tokenRenovacion = null;
      await _almacenSesiones.guardarParametros(id, _parametros);
    }

    return respuesta; // En caso de error, devolver respuesta original
  };

  /**
   * @description Maneja interceptación de peticiones de URL directa (acceso directo a un trámite)
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original
   * @param {Object} _parametros - Parámetros de sesión actual
   * @returns {Promise<Response>} Respuesta procesada
   */
  const manejarPeticionURLDirecta = async (id, peticion, _parametros) => {
    const respuesta = await fetch(peticion);

    if (respuesta.ok) {
      const datos = await respuesta.json();

      if (datos.token_acceso) {
        // Almacenar tokens
        _parametros.token = datos.token_acceso; // Token JWT
        _parametros.tokenRenovacion = datos.token_renovacion; // Token de renovación

        await _almacenSesiones.guardarParametros(id, _parametros);

        // Devolver respuesta segura
        return crearRespuestaSegura(respuesta, datos, _parametros);
      }
    }

    // Si ocurre error, devolver respuesta tal cual
    const clon = respuesta.clone();
    const texto = await clon.text();

    return new Response(texto, {
      status: respuesta.status,
      statusText: respuesta.statusText,
      headers: new Headers(Array.from(respuesta.headers.entries()))
    });
  };

  /**
   * @description Maneja interceptación de peticiones de abandono de sesión
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original 
   * @param {Object} _parametros - Parámetros de sesión actual
   * @returns {Promise<Response>} Respuesta procesada
   */
  const manejarPeticionAbandono = async (id, peticion, _parametros) => {
    // Función para limpiar datos después del timeout
    const limpiarTodo = async (idCliente) => {
      const datos = await _almacenSesiones.obtener(idCliente);

      if (datos && datos.timerTokens) {
        clearTimeout(datos.timerTokens);
        await _almacenSesiones.quitarParametros(idCliente); // Eliminar los datos de la pestaña
      }
    };

    // Programar limpieza de respaldo de corta duración.
    _parametros.timerTokens = setTimeout(() => limpiarTodo(id), 15000); // 15 segundos
    await _almacenSesiones.guardarParametros(id, _parametros);

    const body = await peticion.json();

    // Enviar el token JWT real en la petición de abandono
    body.token = _parametros.token; // Añadir token para autenticar la petición de logout

    const nuevaPeticion = new Request(
      `${_parametros.cliente.url_servicio}usuario/abandonarsesion`,
      {
        method: "POST",
        cache: "no-store", // No cachear peticiones de abandono
        body: JSON.stringify(body)
      }
    );

    try {
      return await fetch(nuevaPeticion); // Ejecutar petición y devolver respuesta
    } finally {
      _parametros.token = null;
      _parametros.tokenRenovacion = null;
      await _almacenSesiones.guardarParametros(id, _parametros);
    }
  };

  /**
   * @description Maneja interceptación de peticiones de cierre de sesión
   * @param {string} id - ID de la ventana cliente
   * @param {*} peticion - Petición HTTP original 
   * @param {*} _parametros - Parámetros de sesión actual
   * @returns {Promise<Response>} Respuesta procesada 
   */
  const manejarPeticionCierre = async (id, peticion, _parametros) => {
    // Crear nueva request con el token actual

    const headers = new Headers(Array.from(peticion.headers.entries()));
    headers.set('Authorization', `Bearer ${_parametros.token}`); // Reemplazar con el token real

    const nuevaPeticion = new Request(
      `${_parametros.cliente.url_servicio}usuario/CerrarSesion`, // URL de cierre de sesión
      {
        method: "POST",
        cache: "no-store", // No cachear peticiones de abandono
        headers: headers // Incluir encabezados originales
      }
    );

    // Enviar la petición de cierre al servidor
    const respuesta = await fetch(nuevaPeticion);

    if (respuesta.ok) {
      _parametros.token = null; // Limpiar token JWT
      _parametros.tokenRenovacion = null; // Limpiar token de renovación

      await _almacenSesiones.guardarParametros(id, _parametros); // Guardar cambios
    }
    else if (respuesta.status === 401) {
      _parametros.token = null;
      _parametros.tokenRenovacion = null;
      await _almacenSesiones.guardarParametros(id, _parametros);
    }

    return respuesta; // Devolver respuesta original
  }

  /**
   * @description Maneja peticiones al API que requieren token de autorización
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original 
   * @param {Object} _parametros - Parámetros de sesión actual
   * @param {boolean} esArchivo - Indica si la petición es para descargar un archivo
   * @returns {Promise<Response>} Respuesta procesada
   */
  const manejarPeticionAPI = async (id, peticion, _parametros, esArchivo) => {
    // Solo procesar si tiene encabezado de autorización
    if (!peticion.headers.has('Authorization')) {
      return fetch(peticion); // Sin autorización, pasar petición sin modificar
    }

    // Crear nueva request con el token actual
    const headers = new Headers(Array.from(peticion.headers.entries()));
    headers.set('Authorization', `Bearer ${_parametros.token}`); // Reemplazar con el token real

    const nuevaPeticion = new Request(peticion, { headers });

    // Para descargas de archivos, pasar directamente la request
    if (esArchivo) {
      return fetch(nuevaPeticion); // Los archivos se procesan directamente
    }

    // Para otras peticiones API, procesar la respuesta para capturar tokens
    const respuesta = await fetch(nuevaPeticion);

    if (respuesta.ok) {
      const clon = respuesta.clone();

      try {
        const datos = await respuesta.json();
        let tokenActualizado = false;

        // Capturar token de acceso si viene en la respuesta
        if (datos.token) {
          _parametros.token = datos.token; // Actualizar token JWT
          datos.token = true; // Ocultar token en la respuesta
          tokenActualizado = true;
        } else if (datos.token_acceso) {
          _parametros.token = datos.token_acceso; // Actualizar token de acceso
          datos.token_acceso = true; // Ocultar token en la respuesta
          tokenActualizado = true;
        }

        // Capturar token de renovación si viene en la respuesta
        if (datos.token_renovacion) {
          _parametros.tokenRenovacion = datos.token_renovacion; // Actualizar token de renovación
          datos.token_renovacion = true; // Ocultar token en la respuesta
          tokenActualizado = true;
        }

        // Solo guardar si hay cambios
        if (tokenActualizado) {
          await _almacenSesiones.guardarParametros(id, _parametros);
        }

        // Devolver respuesta segura
        return crearRespuestaSegura(respuesta, datos, _parametros);
      } catch (e) {
        // El formato de la respuesta no es JSON, devolver tal como vino
        return clon;
      }
    } else {
      if (respuesta.status === 401) {
        _parametros.token = null;
        _parametros.tokenRenovacion = null;
        await _almacenSesiones.guardarParametros(id, _parametros);
      }

      if (_DEBUG_) {
        console.error(`SIGOB.WS versión ${VERSION} - error en fetch autenticado: ${respuesta.statusText}`, id, new Date());
      } else {
        console.error('error en fetch autenticado:', respuesta.statusText);
      }
      return respuesta; // Devolver respuesta de error original
    }
  };

  /**
   * @description Intercepta peticiones a la red desde el sitio
   * @param {string} id - ID de la ventana cliente
   * @param {Request} peticion - Petición HTTP original
   * @returns {Promise<Response>} Respuesta procesada
   */
  const interceptor = async (id, peticion) => {
    if (_DEBUG_) {
      console.log(`SW SIGOB ${VERSION}`, id, peticion.url, new Date());
    }

    const esParametros = peticion.headers.has(SIGOB_PARAMETROS); // Petición para obtener parámetros
    const esLogin = !esParametros && peticion.headers.has(SIGOB_LOGIN); // Petición de inicio de sesión
    const esRenovacion = !esParametros && !esLogin && peticion.headers.has(SIGOB_RENOVACION); // Petición de renovación
    const esURLDirecta = !esParametros && !esLogin && !esRenovacion && peticion.headers.has(SIGOB_URL_DIRECTA); // URL directa
    const esAbandono = !esParametros && !esLogin && !esRenovacion && !esURLDirecta && peticion.headers.has(SIGOB_ABANDONO); // Abandono de sesión
    const esLogout = !esParametros && !esLogin && !esRenovacion && !esURLDirecta && !esAbandono && peticion.headers.has(SIGOB_LOGOUT); // Cierre de sesión
    const esArchivo = !esParametros && !esLogin && !esRenovacion && !esURLDirecta && !esAbandono && peticion.headers.has(SIGOB_DOCUMENTO); // Archivo

    // Esperar a que el semáforo esté disponible
    await _semaforo.esperar();

    // Obtener parámetros de la ventana actual
    let parametros = await _almacenSesiones.obtener(id);

    // Manejar petición de parámetros
    if (esParametros) {
      const identificador = peticion.headers.get(SIGOB_PARAMETROS); // Identificador único de sesión
      const respuesta = await fetch(peticion);

      if (respuesta.ok) {
        const clon = respuesta.clone();
        const nuevosParametrosCliente = await clon.json(); // Obtener nuevos parámetros del cliente

        if (!parametros) {
          // Caso de primera inicialización
          parametros = {
            ventana: id,
            identificador: identificador,
            token: null,
            tokenRenovacion: null,
            timerTokens: null,
            cliente: nuevosParametrosCliente // Guardar configuración inicial
          };

          if (_DEBUG_) {
            console.warn(`SIGOB SW versión ${VERSION}: creando entrada nueva de parámetros para identificador ${identificador}`, id, new Date());
          }
        } else {
          // Caso de actualización de parámetros - usar nuestra función de seguridad
          // para proteger la URL del servicio de modificaciones no autorizadas
          const parametrosActualizados = { ...parametros };
          parametrosActualizados.cliente = nuevosParametrosCliente;

          // Aplicar nuestra función de protección
          parametros = actualizarParametrosCliente(parametros, parametrosActualizados);

          if (_DEBUG_) {
            console.log(`SIGOB SW versión ${VERSION}: parámetros actualizados con protección de URL`, id, new Date());
          }
        }

        await _almacenSesiones.guardarParametros(id, parametros);

        if (_DEBUG_) {
          console.log(`SIGOB SW versión ${VERSION}: parámetros recibidos`, parametros.cliente, id, new Date());
        }
      }

      return respuesta; // Devolver respuesta original
    }

    // Verificar que existen parámetros válidos para operaciones que los requieren
    if ((esLogin || esRenovacion || esURLDirecta || esArchivo) &&
      (!parametros || !parametros.cliente || !parametros.cliente.url_servicio)) {

      if (_DEBUG_) {
        console.warn(`SIGOB.WS versión ${VERSION}: no hay parámetros disponibles para resolver llamadas`, id, new Date());
      }

      try {
        const tab = await clients.get(id);

        if (tab) {
          setTimeout(() => {
            if (_DEBUG_) {
              console.warn(`*** Pidiendo a sigob$ refrescar el sitio`, new Date());
            }
            tab.postMessage(CIERRE); // Pedir refresco para leer parámetros de nuevo
          }, 1000);
        }
      } catch (error) {
        console.error("Error al obtener cliente:", error);
      }

      // Devolver respuesta vacía
      return new Response("{}", {
        status: 200,
        statusText: ""
      });
    }

    // Manejar tipos específicos de peticiones
    if (esLogin) {
      return manejarPeticionLogin(id, peticion, parametros);
    }

    if (esRenovacion) {
      return manejarPeticionRenovacion(id, peticion, parametros);
    }

    if (esURLDirecta) {
      return manejarPeticionURLDirecta(id, peticion, parametros);
    }

    if (esAbandono) {
      return manejarPeticionAbandono(id, peticion, parametros);
    }

    if (esLogout) {
      return manejarPeticionCierre(id, peticion, parametros);
    }

    // Verificar si es una llamada al API remoto en sesión autenticada
    if (parametros &&
      parametros.token &&
      parametros.cliente &&
      parametros.cliente.url_servicio &&
      peticion.url.startsWith(parametros.cliente.url_servicio)) {

      return manejarPeticionAPI(id, peticion, parametros, esArchivo);
    }

    // Ninguno de los casos anteriores -> pasar la petición sin modificar
    return fetch(peticion);
  };

  // Registrar manejadores de eventos del ciclo de vida del SW
  self.addEventListener("install", manejarInstalacion);
  self.addEventListener("activate", manejarActivacion);
  self.addEventListener("message", event => event.waitUntil(procesarMensaje(event)));
  self.addEventListener("fetch", event => {
    event.waitUntil(_semaforo.esperar()); // Esperar inicialización si está en curso
    event.respondWith(interceptor(event.clientId, event.request));
  });

  // Mostrar mensaje de inicio
  if (_DEBUG_) {
    console.clear();
    console.warn(`INICIALIZANDO SIGOB SW: Versión ${VERSION}`, new Date());
  } else {
    console.info(`Iniciando SIGOB ServiceWorker: Versión ${VERSION}`, new Date());
  }

  // Restaurar caché inicial
  await _almacenSesiones.restaurarDesdeCache();

  /**
   * @description Actualiza los parámetros del cliente manteniendo inmutable la URL de servicio
   * @param {Object} parametros - Parámetros de sesión actuales
   * @param {Object} nuevosParametros - Nuevos parámetros a añadir/actualizar
   * @returns {Object} Parámetros combinados con URL de servicio protegida
   */
  const actualizarParametrosCliente = (parametros, nuevosParametros) => {
    if (!parametros || !nuevosParametros) return parametros;

    // Si ya tenemos parámetros con cliente con URL de servicio, protegerlos
    if (parametros.cliente?.url_servicio && nuevosParametros.cliente?.url_servicio) {
      const urlOriginal = parametros.cliente.url_servicio;
      const urlNueva = nuevosParametros.cliente.url_servicio;

      // Si intentan cambiar la URL del servicio, mantener la original
      if (urlOriginal !== urlNueva) {
        if (_DEBUG_) {
          console.warn(`SW SIGOB: Intento de modificar URL de servicio detectado en actualización.`,
            { original: urlOriginal, intentada: urlNueva }, new Date());
        }
        nuevosParametros.cliente.url_servicio = urlOriginal; // Mantener URL original
      }
    }

    // Combinar parámetros de forma segura
    return { ...parametros, ...nuevosParametros };
  };
})();