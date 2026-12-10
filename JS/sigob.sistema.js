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
 * @fileOverview Definición de sigob$ con soporte para un sistema SIGOB y traducción de textos
 * @namespace sigob$
 * @module sigob.sistema
 */
var sigob$ = (function (sigob$, window, $) {
  'use strict';

  /** @const {string} Clave usada para almacenar el identificador único de sesión de sigob$ con un service worker */
  const CLAVE_SESION = "#sigob$#";

  /** @type {boolean} Modo de depuración */
  let _DEBUG = false;

  /**
   * @namespace Semaforo
   * @description Implementación de un semáforo JS que utiliza promesas y código asíncrono como mecanismo de implementación
   * @returns {Object} Objeto con métodos para controlar el semáforo
   */
  sigob$.Semaforo = function () {
    /** @type {Promise|null} Candado para cerrar semáforo */
    let _candado = null;
    /** @type {Function} Llave para desbloquear el semáforo */
    let _llave = () => { };

    return {
      /**
       * @function ponerRojo
       * @description Pone el semáforo en rojo, bloqueando su estado hasta que se ponga en verde
       * @returns {Promise<void>}
       * @memberof sigob$.Semaforo
       */
      ponerRojo: async () => {
        await _candado; // si el semáforo ya está en rojo, se debe esperar primero a que esté en verde

        // generar promesa que será el candado para cerrar el semáforo a partir de ahora (ponerlo en rojo)
        _candado = new Promise(respuesta => {
          _llave = respuesta;
        });
      },

      /**
       * @function ponerVerde
       * @description Pone el semáforo en verde, desbloqueándolo
       * @memberof sigob$.Semaforo
       */
      ponerVerde: () => {
        _llave(); // llamar a llave para desbloquear promesa y poner el semáforo en verde
        _candado = null; // anular candado para dejar el semáforo desbloqueado
      },

      /**
       * @function esperar
       * @description Espera a que el semáforo esté en verde
       * @returns {Promise<void>}
       * @memberof sigob$.Semaforo
       */
      esperar: async () => {
        await _candado; // esperar a que _candado esté abierto (semáforo en verde)
      }
    };
  };

  // Este semáforo se usará para tareas de sincronización interna
  const _semaforo = new sigob$.Semaforo();

  /**
   * @namespace ValoresConfiguracion
   * @description Soporte para recibir parámetros de configuración adicionales desde el backend para compartir con el front-end
   */
  sigob$.ValoresConfiguracion = (() => {
    /** @type {Map} Almacén de valores de configuración */
    const _valores = new Map();

    return {
      /**
       * @function Vacio
       * @description Verifica si el almacén de valores está vacío
       * @returns {boolean} true si está vacío, false en caso contrario
       * @memberof sigob$.ValoresConfiguracion
       */
      Vacio: () => _valores.size === 0,

      /**
       * @function Valores
       * @description Establece valores en el almacén
       * @param {Object} valores - Objeto con pares clave/valor para almacenar
       * @memberof sigob$.ValoresConfiguracion
       */
      Valores: valores => {
        if (!valores) return;

        Object.entries(valores).forEach(([clave, valor]) => {
          _valores.set(clave, valor);
        });
      },

      /**
       * @function ObtenerValor
       * @description Obtiene un valor del almacén
       * @param {string} clave - Clave del valor a obtener
       * @returns {*} Valor asociado a la clave o null si no existe
       * @memberof sigob$.ValoresConfiguracion
       */
      ObtenerValor: clave => _valores.has(clave) ? _valores.get(clave) : null
    };
  })();

  /**
   * @namespace Textos
   * @description Soporte para traducciones de textos en plantillas html y scripts
   */
  sigob$.Textos = (() => {
    /** @type {Array} Variable privada para guardar todos los textos de la aplicación */
    let _textos = [];

    return {
      /**
       * @function lista
       * @description Lista general de textos traducibles configurados para esta aplicación
       * @param {Array} [textos] - Parámetro opcional que contiene la lista de textos de la aplicación
       * @returns {Array} Lista con los textos
       * @memberof sigob$.Textos
       */
      lista: textos => {
        if (textos) _textos = textos;
        return _textos;
      },

      /**
       * @function procesar
       * @description Procesa un texto dado, correspondiente a un componente específico
       * @param {string} componente - Nombre o ruta del componente
       * @param {string} contenido - Texto completo del contenido a procesar
       * @returns {string} El texto del contenido con todos los campos de traducción reemplazados
       * @memberof sigob$.Textos
       */
      procesar: (componente, contenido) => {
        // Expresión regular "global" para encontrar textos encerrados entre "{{}}"
        const rx = /\{\{(.*?)\}\}/g;
        // Obtener todas las coincidencias del patrón "{{}}" en el texto del contenido
        const coincidenciasOriginales = contenido.match(rx);

        // Early return si no hay coincidencias (optimización de procesarAlt)
        if (!coincidenciasOriginales || !coincidenciasOriginales.length) {
          return contenido;
        }

        // Se obtiene el nombre del componente a traducir, sin ruta
        // ej: si componente = "/app/plantillas/admin/usuarios.html" entonces pasa a ser "usuarios.html"
        componente = componente.split("/").pop();

        // Lista de elementos duplicados en "campos"
        const duplicados = new Set(); // Usamos Set para mejor rendimiento (optimización de procesarAlt)

        // Crear una lista sin duplicados pero manteniendo el orden original
        // Usamos un Set como estructura auxiliar pero mantenemos el array para preservar el orden
        const uniqueSet = new Set();
        const coincidencias = coincidenciasOriginales.filter(valor => {
          const esDuplicado = uniqueSet.has(valor);
          if (esDuplicado) {
            duplicados.add(valor); // Marcar como duplicado
          } else {
            uniqueSet.add(valor); // Agregar al conjunto de elementos únicos
          }
          return !esDuplicado;
        });

        // Obtener todos los recursos traducibles del componente
        // Es importante para procesar solamente los textos que corresponden al componente,
        // a menos que el componente sea un script minimizado
        const recursos = componente.endsWith(".min.js")
          ? _textos.filter(t => t.componente.startsWith(componente.replace(".min.js", "")))
          : _textos.filter(t => t.componente === componente);

        // Reemplazar cada campo traducible por su texto correspondiente
        for (const coincidencia of coincidencias) {
          // Obtener entrada del campo actual en la lista de recursos traducibles
          const registro = recursos.find(t => t.recurso === coincidencia);

          // Obtener el texto de traducción o el valor original si no hay traducción
          let texto;
          if (registro) {
            texto = registro.texto;
          } else {
            // Crear un nuevo regex para esta extracción para evitar problemas con lastIndex
            const match = /\{\{(.*?)\}\}/.exec(coincidencia);
            texto = match ? match[1] : coincidencia;
          }

          // Reemplazo: global si el término aparece varias veces, simple si es único
          if (duplicados.has(coincidencia)) {
            contenido = contenido.replaceAll(coincidencia, texto);
          } else {
            contenido = contenido.replace(coincidencia, texto);
          }
        }

        return contenido;
      }
    };
  })();

  /**
   * @namespace Dispositivo
   * @description Utilidades para recopilar metadata del navegador y manejar la huella local del dispositivo.
   */
  sigob$.Dispositivo = (() => {
    const LLAVE_HUELLA = "#sigob.huella.dispositivo#";

    let _ubicacion = null; // Cache para la ubicación del dispositivo, evitando múltiples consultas

    const _obtenerStorage = () => {
      try {
        const llavePrueba = "#sigob.storage.test#";
        localStorage.setItem(llavePrueba, "1");
        localStorage.removeItem(llavePrueba);
        return localStorage;
      } catch (_) {
        return null;
      }
    };

    const _normalizarValor = valor => {
      if (valor === undefined || valor === null)
        return "";

      return String(valor);
    };

    return {
      /**
       * Obtiene la ubicación del dispositivo.
       * @returns {Promise<Object>} Objeto con la información de ubicación.
       */
      obtenerUbicacion: async () => {
        // Si ya se obtuvo la ubicación previamente, devolverla desde la cache para evitar múltiples consultas
        if (_ubicacion) {
          return _ubicacion;
        }

        // 1. Intentar con la API nativa del navegador (requiere permiso del usuario, pero ofrece mayor precisión)
        if ("geolocation" in navigator) {
          try {
            const posicion = await new Promise((resolve, reject) => {
              navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                timeout: 5000
              });
            });

            // Extraer latitud, longitud y precisión del objeto de posición
            const { latitude, longitude, accuracy } = posicion.coords;

            // Inicializar las variables de texto geográfico
            let ciudad = null;
            let pais = null;

            // Segunda llamada: Geocodificación inversa con OpenStreetMap (Nominatim)
            try {
              const urlMapa = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`;
              const respuestaGeo = await fetch(urlMapa, {
                headers: {
                  // Nominatim pide un User-Agent para identificar la aplicación que hace la consulta
                  'User-Agent': 'SIGOB/2026.0/' + sigob$.id
                }
              });

              if (respuestaGeo.ok) {
                const datosGeo = await respuestaGeo.json();
                const info = datosGeo.address;

                // OpenStreetMap puede variar el nombre de la ciudad según la región
                ciudad = info.city || info.town || info.village || info.suburb || info.state;
                pais = info.country_code.toLowerCase(); // Convertir a minúsculas para consistencia
              }
            } catch (errorGeo) {
              console.warn("Coordenadas obtenidas, pero falló la conversión a ciudad/país:", errorGeo);
            }

            _ubicacion = {
              metodo: "geolocation",
              latitud: latitude,
              longitud: longitude,
              precision: accuracy,
              ciudad: ciudad,
              pais: pais
            };

            return _ubicacion;
          } catch (error) {
            console.warn("Ubicación por navegador denegada o expirada. Intentando por IP...");
          }
        } else {
          console.warn("El navegador no soporta Geolocation API. Intentando por IP...");
        }

        // 2. Fallback: Ubicación por IP (Baja precisión usando un API gratuito de geolocalización por IP)
        try {
          const respuesta = await fetch("https://ipapi.co/json/");
          if (!respuesta.ok) throw new Error("Error al consultar el servicio de IP");

          const datos = await respuesta.json();

          _ubicacion = {
            metodo: "ip",
            latitud: datos.latitude,
            longitud: datos.longitude,
            precision: null, // La IP no provee un radio de precisión exacto
            ciudad: datos.city,
            pais: datos.country_code.toLowerCase() // Convertir a minúsculas para consistencia
          };

          return _ubicacion;
        } catch (error) {
          console.error("No se pudo determinar la ubicación del usuario. Ambos métodos fallaron:", error);
          _ubicacion = null; // Asegurar que la ubicación quede como null si ambos métodos fallan

          return null;
        }
      },

      /**
       * Obtiene el valor de huella guardado en localStorage.
       * @returns {string} Huella actual o cadena vacía si no existe.
       */
      obtenerHuellaLocal: () => {
        const storage = _obtenerStorage();
        return storage ? (_normalizarValor(storage.getItem(LLAVE_HUELLA))) : "";
      },

      /**
       * Guarda una huella de dispositivo en localStorage.
       * @param {string} huella - Huella a guardar.
       */
      guardarHuellaLocal: huella => {
        const storage = _obtenerStorage();

        if (!storage) {
          return;
        }

        if (!huella) {
          storage.removeItem(LLAVE_HUELLA);
          return;
        }

        storage.setItem(LLAVE_HUELLA, String(huella));
      },

      /**
       * Recopila datos de entorno del navegador para identificación de dispositivo.
       * @returns {Object} Perfil del dispositivo y navegador actual.
       */
      obtenerPerfil: async () => {
        const parser = new UAParser();
        const resultado = parser.getResult();

        let zonaHoraria = "";

        try {
          zonaHoraria = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        } catch {
          zonaHoraria = "";
        }

        const ubicacion = await sigob$.Dispositivo.obtenerUbicacion().catch(() => null);

        return {
          userAgent: _normalizarValor(resultado.ua),
          navegador: _normalizarValor(resultado.browser.name),
          sistemaOperativo: _normalizarValor(resultado.os.name),
          plataforma: _normalizarValor(resultado.device.type || "desktop"),
          zonaHoraria: _normalizarValor(zonaHoraria),
          latitud: _normalizarValor(ubicacion ? ubicacion.latitud : null),
          longitud: _normalizarValor(ubicacion ? ubicacion.longitud : null),
          ciudad: _normalizarValor(ubicacion ? ubicacion.ciudad : null),
          pais: _normalizarValor(ubicacion ? ubicacion.pais.toLowerCase() : null)
        };
      }
    };
  })();

  /**
   * @namespace Sistema
   * @description Representación del sistema Web en ejecución
   */
  sigob$.Sistema = (() => {
    /** @type {Object} Referencia local a sigob$.Sistema */
    let _self = null;
    /** @type {Object} Objeto con parámetros de configuración para sigob$ */
    let _configuracion = null;
    /** @type {Object} Objeto con parámetros de configuración para descarga de recursos */
    let _recursos = null;
    /** @type {Object} Objeto con parámetros de configuración de las rutas de navegación */
    let _rutas = null;
    /** @type {jQuery} Referencia $ a elemento <HEAD> */
    let _head = null;
    /** @type {jQuery} Referencia $ a elemento <BODY> */
    let _body = $('body');
    /** @type {jQuery} Referencia $ a barra de progreso en splash-screen */
    let _progreso = null;
    /** @type {number|null} Temporizador para comunicación con SW */
    let _timer = null;
    /** @type {string} Identificador único de sistema */
    let _IDENTIFICADOR_;
    /** @type {Array<Function>} Callbacks registrados para ejecutar cuando terminen los recursos diferidos */
    let _callbacksDiferidos = [];
    /** @type {boolean} Indica si los recursos diferidos ya terminaron de cargarse */
    let _recursosDiferidosCargados = false;

    /**
     * @function setIntervalAsync 
     * @description Función privada para ejecutar otra en intervalos periódicos 
     * @param {Function} fn - Función a ejecutar
     * @param {number} ms - Intervalo en milisegundos
     * @returns {void}
     * @private
     */
    const setIntervalAsync = (fn, ms) => {
      fn().then(() => {
        _timer = setTimeout(() => setIntervalAsync(fn, ms), ms);
      });
    };

    // Constantes utilizadas para definir y manipular rutas globales de recursos JS y CSS
    /** @const {string} Separador de ruta */
    const SEPARADOR_RUTA = "/";
    /** @const {string} Base de ruta */
    const BASE_RUTA = "$base";
    /** @const {string} Ruta Sigob */
    const SIGOB_RUTA = "$sigob";
    /** @const {string} Ruta Común */
    const COMUN_RUTA = "$comun";

    // Se registran las constantes para que el resto del sistema pueda utilizarlas
    sigob$.SIGOB_RUTA = SIGOB_RUTA;
    sigob$.COMUN_RUTA = COMUN_RUTA;

    /**
     * @function _procesarURL
     * @description Función privada que procesa una URL para manejar las rutas especiales
     * @param {string} url - URL a procesar
     * @param {string} [base] - Base opcional para rutas relativas
     * @returns {string} URL procesada
     * @private
     */
    const _procesarURL = (url, base) => {
      if (url.startsWith(SIGOB_RUTA)) {
        return url.replace(SIGOB_RUTA, _recursos.config[SIGOB_RUTA]);
      } else if (url.startsWith(COMUN_RUTA)) {
        return url.replace(COMUN_RUTA, _recursos.config[COMUN_RUTA]);
      } else if (base && !url.startsWith('/')) {
        return base + url;
      }
      return url.startsWith('/') && _recursos.config.base ? _recursos.config.base + url : url;
    };

    /**
     * @function _cargarScript
     * @description Carga un recurso JS dinámicamente en la página
     * @param {Object|string} js - Objeto con parámetros de carga del script o la URL de carga directa
     * @returns {Promise<HTMLScriptElement>} Promesa que resuelve al elemento script cargado
     * @private
     */
    const _cargarScript = js => {
      return new Promise((exito, fallo) => {
        let cache = false,
          url = '',
          traducir = false,
          modulo = false,
          defer = true;

        if (typeof js === 'string') {
          url = _procesarURL(js);
          cache = _recursos.config.cache;
        } else {
          url = _procesarURL(js.url, js.base ? _recursos.config.base : '');
          cache = !!js.cache;
          traducir = !!js.traducir;
          defer = !js.sincrono;
          modulo = !!js.modulo;
        }

        if (_DEBUG) console.log(`cargando script ${url}`, Date.now());

        const script = document.createElement('script');

        if (modulo) {
          script.type = "module"; // Es un módulo ES6
        }

        if (traducir) {
          $.get({
            dataType: "text", // importante para que JQuery no intente interpretar el script luego de cargarlo
            cache,
            url
          })
            .done(codigo => {
              script.text = sigob$.Textos.procesar(url, codigo);
              exito(script);
              _head.appendChild(script).parentNode.removeChild(script); // Importante: Se agrega y elimina para que se ejecute sin dejar rastro
            })
            .fail(error => {
              _mostrarErrorSplash(`Error al cargar ${url}: ${error.statusText || 'Error de red'}`);
              fallo(error);
            });
        } else {
          if (!cache) {
            url += `?_${Date.now()}`; // Evitar caché del navegador
          }

          script.src = url;

          if (defer) {
            script.defer = true; // Retrasar la ejecución del script hasta que el documento haya sido parseado
          }

          const limpiarEventos = () => {
            script.onload = script.onerror = null; // Evitar memory leaks
          };

          script.onload = () => {
            limpiarEventos();
            exito(script);
          };

          script.onerror = () => {
            limpiarEventos();
            _mostrarErrorSplash(`Error al cargar ${url}`);
            fallo(new Error(`Error al cargar script: ${url}`));
          };

          _head.appendChild(script); // Se agrega al DOM para que se cargue
        }
      });
    };

    /**
     * @function _cargarCSS
     * @description Carga un recurso CSS dinámicamente en la página
     * @param {Object|string} css - Objeto con parámetros de carga del CSS o la URL de carga directa
     * @returns {Promise<HTMLLinkElement>} Promesa que resuelve al elemento link cargado
     * @private
     */
    const _cargarCSS = css => {
      return new Promise((exito, fallo) => {
        let cache = false,
          url = '',
          id;

        if (typeof css === 'string') {
          url = _procesarURL(css);
          cache = _recursos.config.cache;
        } else {
          url = _procesarURL(css.url, css.base ? _recursos.config.base : '');
          cache = !!css.cache;
          id = css.id; // Id opcional para el elemento link
        }

        if (_DEBUG) console.log(`cargando css ${url}`, Date.now());

        if (!cache) {
          url += `?_${Date.now()}`; // Evitar caché del navegador
        }

        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.type = 'text/css';

        if (id) {
          link.id = id; // Establecer id si fue proporcionado
        }

        link.href = url;

        const limpiarEventos = () => {
          link.onload = link.onerror = null; // Evitar memory leaks
        };

        link.onload = () => {
          limpiarEventos();
          exito(link);
        };

        link.onerror = () => {
          limpiarEventos();
          _mostrarErrorSplash(`Error al cargar ${url}`);
          fallo(new Error(`Error al cargar CSS: ${url}`));
        };

        _head.appendChild(link); // Agregar al DOM para que se cargue
      });
    };

    /**
     * @function _cargarRecursos
     * @description Carga recursos CSS y JS críticos dinámicamente.
     * Los scripts marcados con diferido:"true" en recursos.json se omiten aquí
     * y se cargarán en segundo plano después de que la aplicación esté activa.
     * @returns {Promise<void>}
     * @private
     */
    const _cargarRecursos = async () => {
      _head = document.head; // Obtener referencia al elemento HEAD una sola vez

      if (_DEBUG) console.log("cargando recursos críticos", Date.now());

      // Separar los JS en críticos (diferido !== true) y diferidos (diferido === true)
      const jsCriticos = _recursos.js.filter(js => (typeof js === 'string') || js.diferido !== true);
      const jsDiferidos = _recursos.js.filter(js => (typeof js !== 'string') && js.diferido === true);

      if (_DEBUG && jsDiferidos.length) {
        console.log(`${jsDiferidos.length} script(s) diferido(s) se cargarán en background`, Date.now());
      }

      try {
        // Cargar primero todos los CSS en paralelo para optimizar
        const promesasCSS = _recursos.css.map(css => _cargarCSS(css));
        await Promise.all(promesasCSS); // Cargar todos los CSS en paralelo es más eficiente

        _progreso.valor += _recursos.css.length * 2;
        _progreso.val(_progreso.valor);

        // Cargar los JS críticos en orden secuencial
        // (es necesario para mantener las dependencias entre scripts)
        for (const js of jsCriticos) {
          await _cargarScript(js); // Aquí es importante mantener el orden secuencial
          _progreso.valor += 2;
          _progreso.val(_progreso.valor);
        }

        if (_DEBUG) console.log("fin carga recursos críticos", Date.now());
      } finally {
        // Soltar referencia para evitar memory leaks
        _head = null; // Importante: liberar la referencia para evitar memory leaks
      }

      // Guardar los diferidos para que _cargarRecursosDiferidos los procese luego
      _recursos._jsDiferidos = jsDiferidos;
    };

    /**
     * @function _cargarRecursosDiferidos
     * @description Carga en segundo plano los scripts marcados con diferido:"true" en recursos.json.
     * Se invoca después de que la aplicación ya está activa (splash oculto, funcion_inicio ejecutada).
     * Al terminar notifica a los callbacks registrados vía sigob$.Sistema.alCargarDiferidos().
     * @returns {Promise<void>}
     * @private
     */
    const _cargarRecursosDiferidos = async () => {
      const scripts = _recursos._jsDiferidos || [];

      if (!scripts.length) {
        _recursosDiferidosCargados = true;
        _notificarDiferidos();
        return;
      }

      if (_DEBUG) console.log(`iniciando carga de ${scripts.length} recurso(s) diferido(s)`, Date.now());

      // Necesita _head para poder agregar los scripts al DOM
      _head = document.head;

      try {
        for (const js of scripts) {
          await _cargarScript(js);
          if (_DEBUG) console.log(`recurso diferido cargado: ${js.url || js}`, Date.now());
        }

        if (_DEBUG) console.log("fin carga recursos diferidos", Date.now());
      } catch (error) {
        // Los errores en recursos diferidos se registran pero NO interrumpen la app
        console.error("Error al cargar recurso diferido:", error);
      } finally {
        _head = null;
        _recursosDiferidosCargados = true;
        _notificarDiferidos();
      }
    };

    /**
     * @function _notificarDiferidos
     * @description Ejecuta y limpia los callbacks registrados para cuando los recursos diferidos estén listos
     * @private
     */
    const _notificarDiferidos = () => {
      const callbacks = _callbacksDiferidos.splice(0); // Tomar todos y vaciar el arreglo

      // ejecutar cada callback registrado, protegiendo con try/catch para evitar que errores en uno afecten a los demás
      for (const cb of callbacks) {
        try {
          cb();
        }
        catch (e) {
          console.error("Error en callback diferido:", e);
        }
      }
    };

    /**
     * @function _cargarConfiguracion
     * @description Carga valores de configuración desde el servidor
     * @returns {Promise<void>}
     * @private
     */
    const _cargarConfiguracion = async () => {
      if (_configuracion.cargar_valores_configuracion === false) {
        if (_DEBUG) console.log("No se cargarán valores adicionales de configuracion", Date.now());
        _progreso.valor += 2;
        _progreso.val(_progreso.valor);
        return;
      }

      if (_DEBUG) console.log("cargando valores de configuracion", Date.now());

      try {
        const url = `${_configuracion.url_servicio}Configuracion/Valores`;
        const respuesta = await $.getJSON({ url, cache: false }); // Sin caché para tener valores actualizados

        if (_DEBUG) console.log("Valores de configuracion recibidos", Date.now());

        sigob$.ValoresConfiguracion.Valores(respuesta);
      } catch (error) {
        if (_DEBUG) console.warn("No se pudieron cargar los valores de la configuración:", error);
      }

      _progreso.valor += 2;
      _progreso.val(_progreso.valor);
    };

    /**
     * @function _cargarTextos
     * @description Carga textos traducibles del sistema desde el servicio remoto
     * @returns {Promise<boolean>} true si se cargaron textos, false en caso contrario
     * @private
     */
    const _cargarTextos = async () => {
      if (_DEBUG) console.log("cargando textos", Date.now());

      // Si no hay id de aplicación, no se carga nada
      if (!_configuracion.id) {
        if (_DEBUG) console.log("* la aplicación no está configurada para traducción *", Date.now());

        sigob$.Textos.lista([]);
        _progreso.valor += 8;
        _progreso.val(_progreso.valor);
        return false;
      }

      try {
        // Construir URL para cargar textos
        let url = `${_configuracion.url_servicio}textos/obtenertextos?modulos=${_configuracion.id}`;

        // Incluir módulos adicionales si están configurados
        if (_configuracion.incluir_traduccion?.length) {
          for (const modulo of _configuracion.incluir_traduccion) {
            url += `&modulos=${modulo}`; // Agregar cada módulo adicional como parámetro
          }

          url += `&lenguaje=${_configuracion.cultura}`; // Agregar cultura/idioma

          const textos = await $.getJSON({ url, cache: false });

          if (_DEBUG) console.log("textos recibidos", Date.now());

          sigob$.Textos.lista(textos);
        } else {
          // No se requiere traducción
          sigob$.Textos.lista([]);
        }
      } catch (error) {
        if (_DEBUG) console.warn("Error al cargar textos:", error);
        sigob$.Textos.lista([]);
      }

      _progreso.valor += 8;
      _progreso.val(_progreso.valor);
      return true;
    };

    /**
     * @function _cargarPaginaInicio
     * @description Carga contenido de la página HTML de inicio
     * @param {string} [url="_index.html"] URL de carga del contenido
     * @returns {Promise<void>}
     * @private
     */
    const _cargarPaginaInicio = async (url = "_index.html") => {
      if (_DEBUG) console.log("cargando <body>", Date.now());

      try {
        const html = await $.get({
          url,
          cache: _configuracion.cache
        });

        if (_DEBUG) console.log("<body> cargado", Date.now());

        // Agregar la plantilla traducida al body
        _body.append(sigob$.Textos.procesar(url, html));
      } catch (error) {
        if (_DEBUG) console.warn("No se encontró plantilla para <body>:", error);
      }

      _progreso.valor += 10;
      _progreso.val(_progreso.valor);
    };

    /**
     * @function _mostrarSplash
     * @description Muestra la pantalla "splash screen" con un logo opcional
     * @param {string} [logo="logo-sigob.png"] URL del logo a mostrar
     * @private
     */
    const _mostrarSplash = (logo = "logo-sigob.png") => {
      if (_DEBUG) console.log("mostrando splash", Date.now());

      _body.append(`
        <div class='splash-sigob' style='position: absolute;top: 0;left: 0;right:0;bottom:0;z-index:99999;background: #000;display:flex;align-items:center;flex-wrap:wrap;'>
          <img src="${logo}" style='display:block;margin:0 auto'>
          <span style='display:none;margin:0 auto;text-align:center;font-size:1.5rem;color:#ffc107;font-weight:400;width:90%'></span>
          <progress value='0' max='100' style='display:block;margin:0 auto;width:85%;max-width:1024px'></progress>
        </div>
      `).show();

      _progreso = _body.find('progress');
      _progreso.valor = 0; // Inicializar el valor de la barra de progreso
    };

    /**
     * @function _mostrarErrorSplash
     * @description Muestra un mensaje de error en la pantalla "splash screen"
     * @param {string} error Mensaje de error
     * @private
     */
    const _mostrarErrorSplash = error => {
      const mensaje = $('div.splash-sigob > span');
      mensaje.text(error).show();
      console.error(error);
    };

    /**
     * @function _ocultarSplash
     * @description Oculta la pantalla "splash screen" con una animación de desvanecimiento
     * @private
     */
    const _ocultarSplash = () => {
      if (_DEBUG) console.log("ocultando splash", Date.now());

      const splash = $('div.splash-sigob');
      splash.fadeOut();

      // Eliminar el elemento para liberar memoria
      setTimeout(() => splash.remove(), 2000); // Eliminar después de 2 segundos para permitir la animación
    };

    // Mensajes que sigob$ puede enviar a su SW
    const INSCRIBIR_SESION = "INSCRIBIR", // Registrar nueva sesión 
      RETOMAR_SESION = "RETOMAR",     // Continuar con sesión existente
      REMOVER = "REMOVER",            // Desinstalar SW
      PARAMETROS = "PARAMETROS",      // SW confirma que tiene parámetros
      CIERRE = "CIERRE";              // Cerrar sesión

    /**
     * @function _inicializarServiceWorker
     * @description Inicializa y gestiona la comunicación con el Service Worker
     * @param {string} url_sw - URL del Service Worker
     * @returns {Promise<ServiceWorkerRegistration|null>} - Registro del Service Worker o null si no pudo registrarse
     * @private
     */
    const _inicializarServiceWorker = async (url_sw) => {
      if (!url_sw || !navigator.serviceWorker) {
        return null; // No se puede usar SW o no se proporcionó URL
      }

      try {
        // Registrar el SW
        let registro = await navigator.serviceWorker.register(url_sw, {
          updateViaCache: 'none' // No usar caché para actualizaciones del SW
        });

        console.log(
          'ServiceWorker SIGOB registrado para el ámbito: ',
          registro.scope,
          new Date()
        );

        // Esperar a que inicie su ejecución
        registro = await navigator.serviceWorker.ready;

        console.log('ServiceWorker SIGOB activo:', registro.active,
          new Date());

        return registro;
      } catch (error) {
        console.error('ServiceWorker SIGOB no pudo ser registrado:', error);
        throw new Error(`ServiceWorker SIGOB no pudo ser registrado: ${error.message || error}`);
      }
    };

    /**
     * @function _iniciarNuevaSesionSW
     * @description Inicializa una nueva sesión con el Service Worker
     * @param {ServiceWorkerRegistration} registro - Registro del Service Worker
     * @returns {Promise<void>}
     * @private
     */
    const _iniciarNuevaSesionSW = async (registro) => {
      // Generar un identificador único para la sesión
      _IDENTIFICADOR_ = crypto.randomUUID();

      // Generar un secreto único para autenticar los mensajes de esta sesión
      // Esto actúa como un sello de seguridad para los mensajes enviados al SW
      const _SECRETO_SESION_ = crypto.randomUUID();

      if (_DEBUG) {
        console.log("sigob$ genera identificador e inscribe sesión", _IDENTIFICADOR_, new Date());
      }

      // Esperar a que el SW confirme que está listo
      await _semaforo.ponerRojo(); // Bloquear el semáforo hasta recibir confirmación

      // Configurar listener para mensajes del SW
      const messageHandler = (m) => {
        switch (m.data) {
          case PARAMETROS:// El SW confirma que tiene parámetros y está listo para proceder
            if (_DEBUG) {
              console.log("sigob$ recibe mensaje, listo para proceder", new Date());
            }
            _semaforo.ponerVerde(); // Desbloquear el semáforo
            return true;

          case CIERRE:// El SW envía un mensaje de cierre, indicando que necesita recargar el sitio
            if (_DEBUG) {
              console.log("sigob$ recibe mensaje de cierre, el SW necesita que se refresque el sitio", new Date());
            }
            // Forzar recarga de página
            window.top.location.reload();
            return true;
        }
      };

      navigator.serviceWorker.addEventListener("message", messageHandler);

      // Inscribir la nueva sesión con autenticación
      registro.active.postMessage({
        tipo: INSCRIBIR_SESION,
        identificador: _IDENTIFICADOR_,
        secreto: _SECRETO_SESION_,
        timestamp: Date.now()
      });

      // Guardar el identificador y el secreto en sessionStorage
      sessionStorage.setItem(CLAVE_SESION, _IDENTIFICADOR_);
      sessionStorage.setItem(CLAVE_SESION + "_SECRET", _SECRETO_SESION_);

      if (_DEBUG) {
        console.warn("sigob$ espera recibir confirmación", new Date());
      }

      // Esperar confirmación del SW
      await _semaforo.esperar(); // Esperar a que el semáforo esté en verde

      if (_DEBUG) {
        console.log("sigob$ continúa ejecución", new Date());
      }
    };

    /**
     * @function _retomarSesionSW
     * @description Retoma una sesión existente con el Service Worker
     * @param {ServiceWorkerRegistration} registro - Registro del Service Worker
     * @returns {Promise<void>}
     * @private
     */
    const _retomarSesionSW = async (registro) => {
      // Configurar listener para mensajes del SW
      navigator.serviceWorker.addEventListener("message", m => {
        if (m.data === CIERRE) {
          if (_DEBUG) {
            console.log("sigob$ recibe mensaje de cierre, el SW necesita que se refresque el sitio", new Date());
          }
          // Forzar recarga de página
          window.top.location.reload();
        }
      });

      // Pedir al SW retomar la sesión existente
      registro.active.postMessage({
        tipo: RETOMAR_SESION,
        identificador: _IDENTIFICADOR_
      });
    };

    /**
     * @function _desinstalarServiceWorker
     * @description Desinstala un Service Worker activo
     * @returns {Promise<boolean>} true si se desinstaló correctamente
     * @private
     */
    const _desinstalarServiceWorker = async () => {
      if (!navigator.serviceWorker || !navigator.serviceWorker.controller) {
        return false; // No hay SW activo que desinstalar
      }

      try {
        const registro = await navigator.serviceWorker.ready;
        registro.active.postMessage(REMOVER); // Avisar al SW que va a ser desinstalado
        const respuesta = await registro.unregister();

        if (respuesta) {
          console.log('ServiceWorker SIGOB desactivado:', registro.active, new Date());
          return true;
        }
      } catch (error) {
        console.error("Error al desinstalar ServiceWorker:", error);
      }

      return false;
    };

    /**
     * @function _inicializarSistema
     * @description Inicializa el sistema cargando la configuración y recursos
     * @param {Object} parametrosJson - Parámetros recibidos del servidor
     * @returns {Promise<void>}
     * @private
     */
    const _inicializarSistema = async (parametrosJson) => {
      try {
        // 1. Asignar la configuración recibida     
        _configuracion = parametrosJson.configuracion; // Parámetros generales
        _recursos = parametrosJson.recursos; // Lista de recursos JS y CSS
        _rutas = parametrosJson.rutas; // Rutas de navegación

        // 2. Sanitizar configuración de recursos
        _sanitizarConfiguracionRecursos(); // Normalizar rutas y valores

        // 3. Cargar sistema
        sigob$.parametros = _configuracion; // Accesible globalmente
        sigob$.id = _configuracion.id; // ID de aplicación
        sigob$.Sistema.id = _configuracion.id;
        sigob$.parametros.recursos = _recursos.config; // Configuración de recursos

        // 4. Cargar textos, configuración y recursos críticos
        await _cargarTextos();
        await _cargarConfiguracion();
        await _cargarRecursos();
        await _cargarPaginaInicio(_configuracion.plantilla_inicio);

        if (_DEBUG) console.log("* continuando inicialización", Date.now());

        _self.cultura = _configuracion.cultura || "es-ES"; // Establecer cultura predeterminada

        // 5. Cargar valores de configuración globales
        _cargarValoresConfiguracionGlobales();

        _progreso.valor += 10;
        _progreso.val(_progreso.valor);

        // 6. Inicializar cultura para Kendo
        window.kendo.culture(_self.cultura);

        if (_DEBUG) console.log("inicializando sigob$.Navegador", Date.now());

        // 7. Inicializar navegador
        sigob$.Navegador.inicializar({
          elemento_host: parametrosJson.elementoHost,
          raiz: _configuracion.url_raiz_sistema,
          cache: _configuracion.cache
        });

        _progreso.valor += 10;
        _progreso.val(_progreso.valor);

        // 8. Inicializar rutas
        _inicializarRutas();

        // 9. Obtener ubicación del dispositivo para perfilado (sin bloquear la carga del sistema)
        await sigob$.Dispositivo.obtenerUbicacion();

        _progreso.val(100); // Proceso completo
      } catch (error) {
        console.error("Error al inicializar sistema:", error);
        _mostrarErrorSplash(`Error al inicializar: ${error.message || error}`);
        throw error;
      }
    };

    /**
     * @function _sanitizarConfiguracionRecursos
     * @description Sanitiza la configuración de recursos
     * @private
     */
    const _sanitizarConfiguracionRecursos = () => {
      const config = _recursos.config;

      // Asegurar valores correctos
      config.cache = !!config.cache; // Convertir a booleano
      config.base = config.base || SEPARADOR_RUTA;
      config[SIGOB_RUTA] = config[SIGOB_RUTA] || "sigob-js";
      config[COMUN_RUTA] = config[COMUN_RUTA] || "st-comun";

      // Eliminar separador final si existe
      if (config.base.endsWith(SEPARADOR_RUTA)) {
        config.base = config.base.slice(0, -1);
      }

      if (config[SIGOB_RUTA].endsWith(SEPARADOR_RUTA)) {
        config[SIGOB_RUTA] = config[SIGOB_RUTA].slice(0, -1);
      }

      if (config[COMUN_RUTA].endsWith(SEPARADOR_RUTA)) {
        config[COMUN_RUTA] = config[COMUN_RUTA].slice(0, -1);
      }

      // Reemplazar $base si está presente
      if (config[SIGOB_RUTA].startsWith(BASE_RUTA)) {
        config[SIGOB_RUTA] = config[SIGOB_RUTA].replace(BASE_RUTA, config.base);
      }

      if (config[COMUN_RUTA].startsWith(BASE_RUTA)) {
        config[COMUN_RUTA] = config[COMUN_RUTA].replace(BASE_RUTA, config.base);
      }
    };

    /**
     * @function _cargarValoresConfiguracionGlobales
     * @description Carga valores de configuración globales importantes
     * @private
     */
    const _cargarValoresConfiguracionGlobales = () => {
      if (sigob$.ValoresConfiguracion.Vacio()) return;

      // Cargar parámetros importantes si no están definidos
      if (!sigob$.parametros.tamano_maximo_archivo) {
        sigob$.parametros.tamano_maximo_archivo = sigob$.ValoresConfiguracion.ObtenerValor("TamanoMaximoArchivo");
      }

      if (!sigob$.parametros.captcha_activo) {
        sigob$.parametros.captcha_activo = sigob$.ValoresConfiguracion.ObtenerValor("CaptchaActivo");
      }

      if (!sigob$.parametros.extensiones_permitidas) {
        sigob$.parametros.extensiones_permitidas = sigob$.ValoresConfiguracion.ObtenerValor("ExtensionesPermitidas");
      }
    };

    /**
     * @function _inicializarRutas
     * @description Inicializa las rutas de navegación
     * @private
     */
    const _inicializarRutas = () => {
      const base = _recursos.config.base;
      const basePlantillas = _rutas.config.base_plantillas;
      const baseScripts = _rutas.config.base_scripts;

      if (_DEBUG) console.log("agregando rutas", Date.now());

      _rutas.rutas.forEach(r => {
        // Normalizar rutas de plantillas y scripts
        r.plantilla = _procesarURL(r.plantilla, basePlantillas);

        if (r.script) {
          r.script = _procesarURL(r.script, baseScripts);
        }

        // Por defecto todas las rutas requieren sesión activa
        if (r.sesion !== false) {
          r.sesion = true;
        }

        // Agregar ruta al navegador
        sigob$.Navegador.agregarRuta(r.ruta, r.plantilla, r.script, r.sesion, r.login, r.cierre, r.inicio);

        _progreso.valor += 2;
        _progreso.val(_progreso.valor);
      });
    };

    /**
     * @namespace Sistema
     * @description Sistema SIGOB en ejecución
     */
    return {
      /** @type {string} ID del sistema */
      id: "",

      /** @type {string} Título del sistema */
      titulo: "",

      /** @type {string} Cultura usada por el sistema para formatos y traducciones */
      cultura: "es-ES",

      /**
       * @function inicializar
       * @description Método de inicialización global del objeto sigob$
       * @param {Object} parametros - Objeto con parámetros de inicialización
       * @param {string} parametros.url_parametros - URL del archivo JSON con los parámetros del sistema
       * @param {string} parametros.url_recursos - URL del archivo JSON con la lista de recursos CSS y JS
       * @param {string} parametros.url_rutas - URL del archivo JSON con rutas de navegación
       * @param {string} [parametros.url_sw] - URL del Service Worker
       * @param {string} parametros.elemento_host - Selector del elemento contenedor de vistas
       * @param {string} [parametros.logo] - URL del logo para splash screen
       * @param {Function} funcion_inicio - Callback llamado al terminar la inicialización
       * @returns {Promise<void>}
       * @memberof Sistema
       */
      inicializar: async function (parametros, funcion_inicio) {
        // Validar parámetros requeridos
        if (!parametros?.url_parametros ||
          !parametros.url_recursos ||
          !parametros.url_rutas ||
          !parametros.elemento_host ||
          typeof funcion_inicio !== 'function') {
          throw new Error("No es posible inicializar el sistema, la llamada a sigob$.Inicializar es incorrecta");
        }

        // Configurar modo depuración
        _DEBUG = parametros.DEBUG || false;

        if (_DEBUG) console.log("inicializando sigob$.Sistema", Date.now());

        // Mostrar splash screen
        _mostrarSplash(parametros.logo);

        _self = this;

        try {
          let registro = null;

          // Comprobar si hay que gestionar un ServiceWorker
          if (parametros.url_sw && navigator.serviceWorker) {
            // Verificar si hay una sesión existente
            _IDENTIFICADOR_ = sessionStorage.getItem(CLAVE_SESION); // Recuperar id de sesión si existe

            // Inicializar ServiceWorker
            registro = await _inicializarServiceWorker(parametros.url_sw);

            if (_IDENTIFICADOR_) {
              await _retomarSesionSW(registro); // Continuar sesión existente
            } else {
              await _iniciarNuevaSesionSW(registro); // Crear nueva sesión
            }

            // Mantener vivo el service worker enviando mensajes periódicos
            setIntervalAsync(async () => {
              const sw = await navigator.serviceWorker.ready;
              sw.active.postMessage("vacío"); // Mensaje vacío para mantener vivo el SW
              return Promise.resolve();
            }, 2500); // Cada 2.5 segundos
          } else if (navigator.serviceWorker?.controller) {
            // Desinstalar SW existente si no se requiere
            await _desinstalarServiceWorker();
          }

          // Obtener configuraciones desde el servidor en paralelo
          const [configuracionGeneral, configuracionRecursos, configuracionRutas] = await Promise.all([
            $.getJSON({
              url: parametros.url_parametros,
              cache: false,
              headers: { "X-SIGOB-PARAMETROS": _IDENTIFICADOR_ } // Enviar ID de sesión al servidor
            }),
            $.getJSON({ url: parametros.url_recursos, cache: false }),
            $.getJSON({ url: parametros.url_rutas, cache: false })
          ]);

          // Preparar e inicializar el sistema (carga recursos críticos)
          await _inicializarSistema({
            elementoHost: parametros.elemento_host,
            configuracion: configuracionGeneral,
            recursos: configuracionRecursos,
            rutas: configuracionRutas
          });

          // Ocultar splash y llamar a la función de inicio
          _ocultarSplash();

          if (_DEBUG) console.log("*** fin de inicialización", Date.now());

          // Configurar parámetro para elemento_host
          _configuracion.elemento_host = parametros.elemento_host;

          // Llamar callback de inicio proporcionado por el usuario
          funcion_inicio();

          // Lanzar la carga de recursos diferidos en background (fire-and-forget)
          // Esto ocurre DESPUÉS de que funcion_inicio() fue llamada para no bloquear la UI
          _cargarRecursosDiferidos();
        } catch (error) {
          console.error("Error de inicialización:", error);
          _mostrarErrorSplash(`Error al inicializar: ${error.message || error}`);
          throw new Error(`No fue posible inicializar el sistema: ${error.message || error}`);
        }
      },

      /**
       * @function onCargaRecursosDiferidos
       * @description Registra un callback que se ejecutará cuando todos los recursos diferidos
       * hayan terminado de cargarse. Si ya terminaron, el callback se ejecuta de inmediato.
       * Útil para vistas que dependen de componentes Kendo no incluidos en el bundle core
       * (e.g. Grid, Scheduler, Editor, Upload, Chart).
       * @param {Function} callback - Función a ejecutar cuando los recursos diferidos estén listos
       * @returns {void}
       * @memberof Sistema
       * @example
       * sigob$.Sistema.onCargaRecursosDiferidos(() => {
       *   // Aquí es seguro usar kendo.ui.Grid, kendo.ui.Scheduler, etc.
       * });
       */
      onCargaRecursosDiferidos: function (callback) {
        if (typeof callback !== 'function') return;

        if (_recursosDiferidosCargados) {
          // Ya terminaron: ejecutar de inmediato en el siguiente ciclo para consistencia
          setTimeout(callback, 0);
        } else {
          // incluir el callback en la lista para que se ejecute cuando terminen de cargarse los recursos diferidos
          _callbacksDiferidos.push(callback);
        }
      },

      /**
       * @function finalizar
       * @description Método de finalización global del sistema
       * @returns {Promise<void>}
       * @async
       * @memberof Sistema
       */
      finalizar: async function () {
        // Cancelar temporizador si existe
        if (_timer) {
          clearTimeout(_timer);
          _timer = null;
        }

        // Notificar al service worker que el sistema se ha cerrado
        if (navigator.serviceWorker && _IDENTIFICADOR_) {
          try {
            const registro = await navigator.serviceWorker.ready;
            registro.active.postMessage({
              tipo: CIERRE,
              identificador: _IDENTIFICADOR_,
              parametros: sigob$.parametros
            });
          } catch (error) {
            console.error("Error al finalizar sistema:", error);
          }
        }
      }
    };
  })();

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery);
