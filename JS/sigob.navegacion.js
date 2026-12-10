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
 * @fileOverview Extensiones de sigob$ para implementar el navegador
 * @namespace sigob$
 * @module sigob.navegacion
 */
var sigob$ = (function (sigob$, $, kendo, lifecycle) {
  'use strict';

  /**
   * Contiene la lógica de navegación de la aplicación SIGOB, haciendo uso del objeto kendo.Router.
   * Se implementa como un objeto kendo.observable que además de publicar las propiedades y métodos de navegación,
   * publica el evento "antesNavegar"
   * @namespace sigob$.Navegador
   */
  sigob$.Navegador = (function () {
    // Clave con que se guarda la url activa en sessionStorage para ser recuperada en caso de que se refresque el navegador
    const LLAVE_URL = "##sigob.url##";

    // Variables privadas
    let _layout = null, // región kendo.Layout donde se alojarán las vistas de la aplicación
      _router = null, // referencia al objeto kendo.Router interno
      _usar_cache_vistas = true, // flag que indica si se debe usar caché en llamadas AJAX cuando se carguen vistas y scripts
      _url_actual = null, // url actualmente cargada
      _vista_actual = null, // referencia a vista actualmente desplegada
      _vistas = {}, // contenedor con referencia a vistas de la aplicación
      _vista_login = null, // url identificada como login para la aplicación
      _url_inicio = null, // url identificada como inicio de la aplicación
      _vista_cierre = null, // url identificada como cierre final de la aplicación
      _iniciando = false,
      _host = false, // referencia a elemento HTML (generalmente un div) que contendrá el kendo.Layout definido en _layout
      _confirmarCambiosPendientesVista = false, // flag para marcar que hay cambios pendientes y que sigob$.Navegador debe confirmar con el usuario antes de cambiar de ruta
      _pila = [], // pila de navegación
      _self = null; // referencia a objeto sigob$.Navegador

    /**
     * Función usada como handler del evento BeforeUnload del objeto window, que sigob$.Navegador usará para pedir al browser que
     * advierta al usuario de cambios sin guardar (semántica de la propiedad _confirmarCambiosPendientesVista)
     * @param {Event} e - Evento beforeunload
     * @private
     */
    const _windowBeforeUnload = e => {
      e.preventDefault();
      e.returnValue = '';
    };

    /**
     * Función usada para guardar el estado actual de una url para poder restaurarla posteriormente. Normalmente se usa para
     * guardar el estado de una vista que está a punto de ser reemplazada por otra, para que al volver se pueda retomar tal
     * cual estaba originalmente
     * @param {string} url - URL cuyo estado se guardará
     * @param {Object} estado - Estado a guardar
     * @private
     */
    const _guardarEstadoURL = (url, estado) => {
      estado = JSON.stringify(estado);
      sessionStorage.setItem(url, estado);
    };

    /**
     * Función usada para leer el estado almacenado de una url, que fue previamente guardado por _guardarEstadoURL
     * @param {string} url - URL cuyo estado se recuperará
     * @returns {Object} Estado recuperado o null si no existe
     * @private
     */
    const _leerEstadoURL = url => {
      let _estado = sessionStorage.getItem(url);

      if (_estado) {
        sessionStorage.removeItem(url);
        _estado = JSON.parse(_estado);
      }

      return _estado;
    };

    /**
     * Función usada para cargar una plantilla HTML desde un servidor. La función es asíncrona, y
     * puede llamarse a si misma recursivamente si en la plantilla descargada se encuentran referencias a
     * otras plantillas (vistas parciales). Luego de cada descarga, la plantilla es procesada por
     * sigob$.Textos para el reemplazo de textos a traducir.
     * @param {string} url - URL de la plantilla a descargar
     * @returns {Promise} Promesa que se resuelve cuando todo el contenido de la plantilla (y sus vistas parciales) ha sido descargado y procesado
     * @private
     */
    const _cargarPlantilla = async (url) => {
      // pre-procesar url de la plantilla, por si hace referencia a una ubicación conocida ($sigob o $comun)
      if (url.startsWith(sigob$.SIGOB_RUTA))
        url = url.replace(sigob$.SIGOB_RUTA, sigob$.parametros.recursos[sigob$.SIGOB_RUTA]);
      else if (url.startsWith(sigob$.COMUN_RUTA))
        url = url.replace(sigob$.COMUN_RUTA, sigob$.parametros.recursos[sigob$.COMUN_RUTA]);

      try {
        const html = await $.get({
          url: url,
          cache: _usar_cache_vistas
        });

        // una vez recibida la plantilla, primero se procesan sus textos a traducir
        let processedHtml = sigob$.Textos.procesar(url, html);

        // expresión regular "global" para encontrar textos encerrados entre "<!--||-->", que identifican
        // plantillas de vistas parciales
        let _rx = /\<\!\-\-\|(.*?)\|\-\-\>/g;
        // obtener todas las coincidencias del patrón "<!--||-->" en el texto html
        let _plantillas = processedHtml.match(_rx);

        if (_plantillas && _plantillas.length) {
          // lista de promesas para cargar todas las sub-plantillas encontradas
          const _lista = [];
          const _urls = []; // Array para almacenar las URLs de las subplantillas

          // Obtener todas las URLs y crear las promesas para cargas en paralelo
          for (const _subplantilla of _plantillas) {
            // obtener url de la plantilla encontrada
            _rx.lastIndex = 0; // importante para que en las siguientes ejecuciones de "exec" empiece desde 0
            const subUrl = _rx.exec(_subplantilla)[1];
            _urls.push(subUrl);

            // cargar recursivamente la sub-plantilla (agregamos la promesa al array)
            _lista.push(_cargarPlantilla(subUrl));
          }

          // Esperar a que todas las subplantillas se carguen en paralelo
          const resultados = await Promise.all(_lista);

          // Una vez que tenemos todos los resultados, reemplazamos en el HTML original
          for (let i = 0; i < _plantillas.length; i++) {
            processedHtml = processedHtml.replace(_plantillas[i], resultados[i]);
          }

          return processedHtml;
        }

        return processedHtml;
      } catch (error) {
        throw error;
      }
    };

    // lifecycle = API de Google para acceder al ciclo de vida de las páginas Web sin importar el tipo de navegador ni su plataforma.
    // se inscribe un evento para detectar los cambios en el estado de visibilidad de la página de la aplicación, que permite reaccionar
    // cuando el usuario cierra la aplicación sin cerrar sesión (cerrar el navegador, cerrar la pestaña del navegador, cambiar la url
    // de navegación a otro sitio, recargar la aplicación, etc)
    lifecycle.addEventListener('statechange', async e => {
      if (lifecycle.state === "terminated") {
        await sigob$.Sesion.abandonar(); // el usuario abandona el sistema
      }
      else {
        switch (e.newState) {
          case "terminated": // el usuario ha cerrado la aplicación (cierra el navegador, cierra la pestaña del navegador, cambia la url de navegación a otro sitio, recarga la aplicación, etc)
            await sigob$.Sesion.abandonar(); // el usuario abandona el sistema
            break;

          case "hidden": // el browser va a desactivar el sitio (el usuario minimizó la ventana del browser o se cambió a otra pestaña). Se pide a sigob$.AJAX que desactive el ciclo de renovación de sesión mientras se está inactivo
            if (sigob$.Sesion.activa()) {
              _self._refrescarSesion = true;
              sigob$.AJAX.finalizarCicloRenovaciones();
            }
            break;

          case "active":
            if (_self._refrescarSesion) {
              _self._refrescarSesion = false;
              const resultado = await sigob$.Sesion.renovar(true); // se pide a sigob$.Sesion renovar la sesión avisándole que se está despertando de un período de inactividad
            
              if (!resultado) { 
                _self.mostrarLogin(); // si no se pudo renovar la sesión, se muestra el login
              }
            }
            break;
        }
      }
    });

    /**
     * Objeto vista, usado para almacenar datos de una vista del sistema a la que es posible navegar
     * usando el objeto sigob$.Navegador. Las vistas funcionan en pares: una plantilla HTML con el diseño
     * de la vista, y un código JS con la funcionalidad de la vista.
     * El objeto sigob$.Navegador tiene en todo momento una y solo una vista "actual", que corresponde a la vista
     * cargada actualmente en el contenedor "_layout" de vistas.
     * @class
     * @param {Object} parametros - Parámetros de la vista
     * @param {string} parametros.ruta - Ruta que identifica a la vista, en el formato de rutas de kendo.Router
     * @param {string} parametros.plantilla - Ubicación de la plantilla HTML que despliega la vista
     * @param {string} parametros.script - Ubicación del JS que contiene la funcionalidad de la vista
     * @param {boolean} parametros.requiere_sesion - Flag que indica si la vista necesita que haya una sesión iniciada para funcionar
     * @returns {Object} Objeto vista
     * @private
     */
    function vista(parametros = {}) {
      return {
        ruta: parametros.ruta, // ruta identificadora de la vista
        plantilla: parametros.plantilla, // ubicación desde donde se cargará la plantilla HTML de la vista
        script: parametros.script, // ubicación desde donde se cargará el código JS de la vista
        requiere_sesion: parametros.requiere_sesion, // flag que indica si la vista requiere una sesión activa
        parametros: null, // parámetros que la vista recibirá cuando el navegador la active
        estado: null, // objeto simple para almacenar el estado de una vista antes de salir. Es útil cuando una vista quiere guardar su configuración durante la sesión para cargarse tal como estaba antes de salir
        modelo: null, // objeto JS que contiene el modelo que representa la vista, generado dentro del JS de "script"

        /**
         * Método para enlazar un objeto modelo JS con un elemento HTML de la vista.
         * El método asigna el objeto recibido como modelo de la vista para su futura referencia, y llama al método
         * kendo.bind para enlazar el modelo con el HTML de la vista
         * @param {HTMLElement} elemento - Elemento HTML a enlazar con el modelo
         * @param {Object} modelo - Modelo a enlazar con el elemento HTML
         */
        enlazar: function (elemento, modelo) {
          this.modelo = modelo;
          kendo.bind(elemento, modelo);
          sigob$.GUI.quitarModalBootstrap();

          if (modelo && modelo.enlaceListo)
            modelo.enlaceListo(elemento);

          // se hace visible el elemento host donde se aloja el _layout, para mostrar la vista ya lista. El
          // elemento host se oculta en el método cargarVista de sigob$.Navegador
          _host.show();
        },

        /**
         * Guarda el estado actual de la vista
         * @param {Object} estado - Estado a guardar
         */
        guardarEstado: function (estado) {
          // IMPORTANTE: se decide usar "_url_actual" en lugar de "this" para que las vistas almacenen el
          // estado real de cada instancia que se ha abierto. Esto permitirá, por ejemplo, que las url
          // "/tarea/15" y "/tarea/20" tengan distintos estados aunque la vista que se utilice para mostrarlas
          // sea la misma
          _guardarEstadoURL(_url_actual, estado);
        },

        /**
         * Restaura el estado de la vista
         * @returns {Object} Estado restaurado o null si no existe
         */
        restaurarEstado: function () {
          // IMPORTANTE: se decide usar "_url_actual" en lugar de "this" para que las vistas almacenen el
          // estado real de cada instancia que se ha abierto. Esto permitirá, por ejemplo, que las url
          // "/tarea/15" y "/tarea/20" tengan distintos estados aunque la vista que se utilice para mostrarlas
          // sea la misma
          return _leerEstadoURL(_url_actual);
        },

        /**
         * Método para limpiar el estado de la vista
         */
        limpiar: function () {
          if (this.modelo) {
            if (this.modelo.notificarSalida)
              this.modelo.notificarSalida(this);

            if (this.modelo.unbind)
              this.modelo.unbind();
          }

          this.modelo = null;
          this.parametros = null;
        }
      };
    }

    /**
     * Obtener objeto "vista" correspondiente a la url dada
     * @param {string} url - URL a buscar
     * @returns {Object} Objeto vista asociado o null si no existe
     * @private
     */
    function obtenerVista(url) {
      return Object.values(_vistas).find(v => v.ruta === url) || null;
    }

    /**
     * Activar una ruta de navegación. Esta función se pasa como función "callback" cuando se define una ruta
     * a través del método sigob$.Navegador.agregarRuta. Cada nueva ruta se define en el objeto kendo.Router
     * interno "_router" como una ruta separada, pero todas las rutas reciben el mismo procesamiento común. Por
     * esa razón se define esta función para centralizar ese procesamiento, y evitar crear una instancia nueva
     * de la misma función para cada ruta definida.
     * El objeto "_router" llamará a esta función cada vez que se necesite activar una ruta específica de la
     * aplicación. La función se encargará de revisar los parámetros de la ruta y, si corresponde, pedir la
     * carga de la vista correspondiente a la ruta especificada
     * @private
     */
    function _activarRuta() {
      // si el router interno se está inicializando, entonces se ignora el pedido de navegación a la ruta
      if (_iniciando)
        return;

      // IMPORTANTE: ESTO REQUIERE EL AJUSTE EN kendo.all.js PARA QUE SE INCORPORE LA REFERENCIA A LA URL
      // DE CARGA EN LA LLAMADA A LA FUNCION CALLBACK (definición de Route.callback())
      let _ruta = this.ruta.route,
        _url = this.url,
        _vista = _vistas[_ruta];

      // si el usuario pidió volver atrás y la ruta a cargar es la misma ruta actual, entonces se ignora este
      // pedido de navegación. Cuando en una vista hay elementos <a> que tienen href apuntando a otros elementos
      // de la misma página (ej: <a href="#grilla">) y el usuario los activa, eso cambia el History del browser
      // (por ej: url original = "/listado" y después de hacer clic en el <a> queda como "/listado#grilla")
      // y si el usuario pide ir atrás, el browser lanza un pedido de navegación a la misma página pero al punto
      // anterior (en el ejemplo sería a "/listado"). Si la url es la misma que la página actual, eso implicaría
      // volver a cargar la vista actual completa y para evitar eso se hace esta evaluación.
      if (this.back && (_vista === _vista_actual) && (_url === _url_actual))
        return false;

      if (_vista_actual) {
        // como se saldrá de la vista actual, antes de navegar a la nueva ruta se dispara un
        // evento notificando que se irá a la nueva ruta. Eso permite interceptar la navegación,
        // y de ser necesario cancelarla
        const e = {
          sender: _self,
          url: _ruta,
          cancelar: false
        };

        _self.trigger("antesNavegar", e);

        if (e.cancelar)
          return;

        _vista_actual.limpiar();
        _vista_actual = null;
      }

      // si la vista requiere una sesión activa y no hay una actualmente, entonces se envía al usuario
      // a la ruta de login definida previamente
      if (_vista.requiere_sesion && !sigob$.Sesion.activa()) {
        if (!_vista_login) {
          throw "La vista actual necesita una sesión activa y no se ha configurado una url de login";
        }

        // en lugar de navegar a la ruta solicitada se navegará al login de la aplicación
        _vista = _vista_login;
        _url = _vista_login.ruta;
      }
      else {
        // se pasan los parámetros a la vista que se va a activar
        _vista.parametros = arguments[0];
      }

      _vista_actual = _vista; // la ruta se convierte en la url actual del sistema
      _url_actual = _url;

      if ((_vista !== _vista_login) && (_vista !== _vista_cierre)) {
        // si la url de la vista actual no tiene parámetros opcionales, entonces se guarda en sessionStorage como última url visitada, de forma
        // tal que si el usuario refresca la aplicación pueda volver directamente a esta url y no entrar a la vista de inicio
        if (_url_actual.indexOf("(/:") < 0)
          sessionStorage.setItem(LLAVE_URL + sigob$.id, JSON.stringify({ url: _url_actual, ruta: _vista.ruta }));
      }

      if (this.back)
        _pila.pop();
      else
        // se agrega la url de la ruta actual. Se usa _url porque _ruta no tiene una url, sino el identificador de la ruta actual
        _pila.push(_url);

      _self.cargarVista(_vista); // se carga la vista de la ruta
    }

    //////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // sigob$.Navegador:
    // este es el objeto que devuelve sigob$.Navegador, un singleton que se encarga de la navegación del sitio
    //////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    _self = kendo.observable({
      /**
       * Inicializar objeto Navegador: inicializa instancia del objeto y crea el objeto kendo.Router interno
       * @param {Object} parametros - Parámetros de inicialización
       * @param {string} parametros.elemento_host - Selector en formato JQuery que referencia al elemento HTML que será usado como contenedor de las vistas de la aplicación
       * @param {string} parametros.raiz - Parámetro con ruta que representa a la raiz de navegación del sistema
       * @param {boolean} parametros.cache - Flag que indica si se debe usar caché en llamadas AJAX cuando se carguen vistas y scripts
       */
      inicializar: function (parametros) {
        // referencia a objeto interno kendo.Layout donde se alojará la aplicación Kendo MVVM
        _layout = new kendo.Layout("<div id='host_aplicacion'></div>", { wrap: false });

        // obtener referencia JQuery a elemento host donde se desplegará el layout
        _host = $(parametros.elemento_host);

        // se activa la aplicación Kendo MVVM dentro del elemento "_host"
        _layout.render(parametros.elemento_host);

        // ¿usar caché AJAX al cargar vistas y scripts de vistas?
        _usar_cache_vistas = !!parametros.cache;

        // se crea el router interno
        _router = new kendo.Router({ pushState: false, root: parametros.raiz });

        // se enlaza el evento "change" del router interno para poder disparar el evento propio onChange
        _router.bind("change", e => {
          // si se ha indicado al navegador que hay cambios pendientes, se pide al usuario que confirme si desea seguir
          if (_self.confirmarCambiosPendientesVista()) {
            if (window.confirm("{{Hay cambios sin guardar ¿Desea cancelar los cambios?}}")) {
              // el usuario decidió cancelar los cambios -> se quita la marca
              _self.confirmarCambiosPendientesVista(false, true);
            } else {
              // el usuario decidió no continuar, así que se cancela la navegación
              e.preventDefault();
              return false;
            }
          }

          e.sender = _self;
          _self.trigger("onChange", e);
        });

        // se enlaza el evento "routeMissing" del router interno para poder disparar el evento propio "rutaIncorrecta" en caso de que se intente navegar a una ruta no definida
        _router.bind("routeMissing", e => {
          // Verifica si e.url es "/" o está vacío, o si no es una URL válida (no contiene protocolo)
          if (
            e.url === "/" ||
            !/^([a-z][a-z0-9+\-.]*:)?\/\/.*/i.test(e.url) // No contiene protocolo
          )
            return;

          e.preventDefault();

          // parámetros para el evento "rutaIncorrecta"
          const evento = {
            url: e.url,
            params: e.params,
            evitarCierre: false // flag que indica si se debe evitar el cierre de la aplicación
          };

          _self.trigger("rutaIncorrecta", evento);

          // si el evento no ha sido cancelado, entonces se navega a la vista de inicio
          if (!evento.evitarCierre) {
            e.preventDefault();
            _self.cerrarAplicacion();
          }
        });

        _router.bind("init", e => { 
          e.preventDefault();
        });

        // IMPORTANTE: ESTO REQUIERE EL AJUSTE A kendo.History.prototype REALIZADO EN kendo.router.js
        // se enlaza el evento "same" del History() interno de kendo para que cuando se intente navegar a la misma
        // dirección actual el History() no se interponga con el funcionamiento predeterminado de sigob$.Navegador
        kendo.history.bind("same", e => e.continuar = true);

        // se define el método kendo.obtenerModeloActual, que devuelve el objeto JS asignado como modelo de la vista
        // actualmente cargada por sigob$.Navegador
        // IMPORTANTE: ESTO SE REQUIERE PARA QUE LOS AJUSTES EN EL PROCESO DE BINDING REALIZADOS A LA FUNCION
        // parseOption(element, option) EN kendo.binder.js FUNCIONEN CORRECTAMENTE.
        kendo.obtenerModeloActual = function () {
          return _vista_actual ? _vista_actual.modelo : null;
        };

        this.trigger("inicializada", { parametros: parametros });
      },

      /**
       * Propiedad que devuelve la url actualmente cargada
       * @returns {string} URL actual
       */
      actual: () => _url_actual,

      /**
       * URL definida como login de la aplicación
       * @param {string} url - URL a definir como login
       * @returns {string} URL de login actual
       */
      urlLogin: url => {
        if (url) {
          _vista_login = obtenerVista(url);
        }

        return _vista_login?.ruta;
      },

      /**
       * URL definida como punto final de la aplicación
       * @param {string} url - URL a definir como punto final
       * @returns {string} URL final actual
       */
      urlFinal: url => {
        if (url) {
          _vista_cierre = obtenerVista(url);
        }

        return _vista_cierre?.ruta;
      },

      /**
       * Navegar al inicio de la aplicación
       * @param {string} url - [opcional] URL fija de inicio para la aplicación, que se usa si no hay una ruta de inicio definida previamente
       * @param {Function} funcion_inicio - [opcional] Referencia a una función callback que será llamada por sigob$ antes de iniciar la navegación a la página de inicio
       * @param {boolean} ignorarVisitaAnterior - [opcional] Flag que indica si se debe ignorar la URL de última visita guardada en sessionStorage
       */
      iniciarAplicacion: async function (url, funcion_inicio, ignorarVisitaAnterior) {
        let _url, _ruta;
        let _visitaAnterior;

        if (!ignorarVisitaAnterior) {
          _visitaAnterior = JSON.parse(sessionStorage.getItem(LLAVE_URL + sigob$.id)); // ¿hay una url de última visita guardada?

          if (_visitaAnterior) {
            _url = _visitaAnterior.url;
            _ruta = _visitaAnterior.ruta;
          }
        }

        if (!_url) {
          _ruta = _url = url || _url_inicio; // no hay url de última visita: usar url definida de inicio, o el parámetro "url"

          if (!_url)
            throw "No hay url para iniciar la aplicación";
        }

        // función interna que ejecutará la lógica de inicio de aplicación
        const _llamarInicio = async (e = {}) => {

          // si hay una url de última visita guardada, se espera a que se carguen todos los recursos diferidos antes de iniciar la aplicación. 
          // Esto es importante porque si la vista de inicio necesita recursos diferidos, y el usuario presiona F5 o recarga la página, 
          // entonces la vista de inicio se cargará antes de que los recursos diferidos estén disponibles, lo que puede causar errores. 
          // Por eso se espera a que se carguen todos los recursos diferidos antes de iniciar la aplicación.
          if (_visitaAnterior && _visitaAnterior.url) {
            const semaforo = new sigob$.Semaforo();
            await semaforo.ponerRojo();

            sigob$.Sistema.onCargaRecursosDiferidos(() => semaforo.ponerVerde());

            await semaforo.esperar();
          }

          // esta condición se cumplirá si hay una url de última visita guardada y se ha dado una url de inicio en el parámetro "url". Si ese es el
          // caso, se pone la url de última visita guardada como parámetro en la llamada a la función de inicio, para que la misma sepa que este no
          // es un inicio en blanco, sino que se está regresando desde una visita previa (se presionó F5 o se cargó la url en la barra de direcciones)
          if (url && _url && (_url !== url))
            e.url = _url;

          if (funcion_inicio) {
            try {
              // hay una sesión activa: se llama a funcion_inicio y se inicia la app
              const r = await funcion_inicio(e);

              // si la función de inicio cambia la url en la que se debe iniciar la aplicación, se le hace caso
              if (r && (r !== _url))
                _self.navegar(r);
              else
                _self.navegar(_url);
            } catch (error) {
              console.error("Error durante la inicialización:", error);
              _self.navegar(_url); // Navegar a la URL predeterminada en caso de error
            }
          }
          else {
            _self.navegar(_url);
          }

          _url = null; // se limpia la url de inicio, para que no se use nuevamente
        };

        const _vista = obtenerVista(_ruta); // obtener datos de la vista correspondiente a la ruta que iniciará la aplicación

        // Se pide a sigob$.Sesion que se encargue de llamar a funcion_inicio cuando
        // la sesión se haya iniciado, para que el flujo de inicio de la aplicación se repita cada vez que se inicie una sesión
        sigob$.Sesion.bind("iniciada", e => {
          _llamarInicio(e);
        });

        if (_vista?.requiere_sesion) {
          if (sigob$.Sesion.activa()) {
            // hay una sesión activa: se llama a funcion_inicio y se inicia la app
            await _llamarInicio();
          }
          else {
            // No hay sesión activa: se llama al login, y sigob$.Sesion se hará cargo después
            _self.mostrarLogin();
          }
        }
        else {
          await _llamarInicio();
        }

        _ruta = null; // se limpia la ruta de inicio, para que no se use nuevamente
      },

      /**
       * Navegar al cierre (punto final) de la aplicación
       */
      cerrarAplicacion: function () {
        // la aplicación se está cerrando -> limpiar todo rastro de almacenamiento local
        sessionStorage.removeItem(LLAVE_URL + sigob$.id);

        sigob$.Sistema.finalizar();

        // si se ha definido una url de cierre, el navegador lleva al usuario a esa url. De lo contrario, si se
        // ha definido una url de login, el navegador la activa. Si no se ha definido ninguna de esas url, entonces
        // el navegador forza la recarga de la página actual para que la misma reaccione al cierre

        if (_vista_cierre)
          _self.navegar(_vista_cierre.ruta);
        else if (_vista_login)
          _self.navegar(_vista_login.ruta);
        else
          // forzar recarga de página actual, para que procese el cierre
          window.top.location.reload();
      },

      /**
       * Navegar al login de la aplicación
       */
      mostrarLogin: function () {
        if (_vista_login)
          _self.navegar(_vista_login.ruta);
        else
          // no se puede llamar a este método si no se ha definido una vista de login
          throw "No hay una vista de login definida";
      },

      /**
       * Método para indicar al navegador que hay cambios pendientes en datos que el usuario debe confirmar en caso de que quiera
       * cambiar de ruta
       * @param {boolean} v - Flag que indica si se quiere marcar que hay cambios por confirmar. Si no se especifica, el método devuelve el valor actual del flag
       * @param {boolean} usuarioDecidio - Flag que indica si el usuario explícitamente decidió ignorar los cambios y salir de la vista actual. Solo se considera si v es false
       * @returns {boolean} Valor actual del flag
       */
      confirmarCambiosPendientesVista: function (v, usuarioDecidio) {
        if (v !== undefined) {
          // si se activa la marca, entonces se adjunta un handler al evento "beforeunload" de window. El mismo se quitará cuando
          // se desactive la marca
          if (v)
            window.addEventListener('beforeunload', _windowBeforeUnload);
          else {
            window.removeEventListener('beforeunload', _windowBeforeUnload);

            // si el usuario decidió explícitamente ignorar los cambios y salir de la vista actual, y el modelo enlazado
            // a la vista actual tiene un método para abortar esos cambios, se invoca para que tenga tiempo de hacer su limpieza interna
            if (usuarioDecidio && _vista_actual?.modelo?.abortarCambios)
              _vista_actual.modelo.abortarCambios();
          }

          _confirmarCambiosPendientesVista = v;
        }

        return _confirmarCambiosPendientesVista;
      },

      /**
       * Volver a la página anterior
       */
      volverAtras: function () {
        // si se ha indicado al navegador que hay cambios pendientes, se pide al usuario que confirme si desea seguir
        if (_self.confirmarCambiosPendientesVista()) {
          if (window.confirm("{{Hay cambios sin guardar ¿Desea cancelar los cambios?}}"))
            _self.confirmarCambiosPendientesVista(false, true);
          else
            return;
        }

        _pila.pop();
        const _ruta = _pila.pop();

        if (_ruta)
          _self.navegar(_ruta);
        else
          window.history.back();
      },

      /**
       * Retornar referencia a la vista actualmente cargada en la aplicación
       * @returns {Object} Vista actual
       */
      vistaActual: () => _vista_actual,

      /**
       * Agregar nueva ruta de navegación posible: permite definir una ruta válida para la aplicación, que cargará
       * una vista propia al momento de que se la invoque
       * @param {string} ruta - URL que representa a la nueva ruta
       * @param {string} plantilla - Archivo HTML que contiene la vista que se cargará cuando se invoque la ruta
       * @param {string} script - Ruta del script que contiene la lógica de la vista que se cargará cuando se invoque la ruta
       * @param {boolean} [requiere_sesion=true] - Flag que indica si la vista requiere una sesión iniciada para operar
       * @param {boolean} [es_login=false] - Flag que indica si es la vista de login
       * @param {boolean} [es_cierre=false] - Flag que indica si es la vista de cierre de sistema
       * @param {boolean} [es_inicio=false] - Flag que indica si es la vista de inicio de sistema
       * @returns {Object} Objeto vista creado
       */
      agregarRuta: function (ruta, plantilla, script, requiere_sesion, es_login, es_cierre, es_inicio) {
        // si el parámetro requiere_sesion no se especifica, se asume que es true
        requiere_sesion = (requiere_sesion === undefined) ? true : !!requiere_sesion;

        // se configura el router para que cargue la vista de la ruta al momento de navegar a la misma.
        // Todas las rutas seguirán el mismo procesamiento que se definió en la función "_activarRuta"
        const _ruta = _router.route(ruta, _activarRuta);

        // crea una vista para la ruta
        const _vista = vista({
          ruta: ruta,
          plantilla: plantilla,
          script: script,
          requiere_sesion: es_login ? false : requiere_sesion // si la vista es de login entonces no puede exigir sesión
        });

        // ¿es vista de login?
        if (es_login)
          _vista_login = _vista;

        // ¿es vista de inicio?
        if (es_inicio)
          _url_inicio = ruta.replace(/\((.*?)\)/g, '');

        // ¿es vista de cierre?
        if (es_cierre)
          _vista_cierre = _vista;

        // se registra la vista de la ruta en el contenedor de vistas
        _vistas[_ruta.route] = _vista;

        return _vista;
      },

      /**
       * Cargar un script desde una url y ejecutarlo
       * @param {string} url - URL desde el que se debe cargar el script
       * @param {Object} [opciones={}] - Opciones adicionales para la llamada AJAX
       * @returns {Promise} Promesa que se resuelve cuando el script ha sido cargado y ejecutado
       */
      cargarScript: async function (url, opciones = {}) {
        // configurar opciones para llamada AJAX
        opciones = Object.assign({
          dataType: "text", // importante para que JQuery no intente interpretar el script luego de cargarlo
          cache: _usar_cache_vistas,
          url: url
        }, opciones);

        try {
          const codigo = await $.ajax(opciones);

          // obtener texto traducido del script a cargar
          const codigoTraducido = sigob$.Textos.procesar(url, codigo);

          // se crea un elemento <script> temporal al que se le asigna el código descargado
          const script = document.createElement("script");
          script.type = 'module';
          script.text = codigoTraducido;

          // Se agrega al head y luego se elimina para evitar memory leaks
          document.head.appendChild(script).parentNode.removeChild(script);
        } catch (error) {
          throw error;
        }
      },

      /**
       * Cargar vista de una ruta en el contenedor "_layout" donde se alojan las vistas
       * @param {string|Object} ruta - Ruta o objeto vista a cargar
       * @returns {Promise} Promesa que se resuelve cuando la vista ha sido cargada
       */
      cargarVista: async function (ruta) {
        let _vista;

        if (typeof ruta === "object")
          _vista = ruta;
        else
          _vista = _vistas[ruta];

        if (!_vista) {
          console.error("No se encontró la vista correspondiente a la ruta", ruta);
          throw "Vista no encontrada";
        }

        try {
          // se carga la plantilla de la vista, incluyendo cualquier plantilla parcial que pueda
          // incluir. Cuando se haya cargado todo, se despliega la vista en el contenedor
          const html = await _cargarPlantilla(_vista.plantilla);

          // una vez descargada la vista, primero se oculta el elemento _host para que el proceso de despliegue
          // de la vista no sea visible al usuario. La idea es mostrar al usuario la vista terminada.
          _host.hide();

          // se liberan las funciones inscritas en el evento RESIZE por sigob$.GUI en la vista actual, para evitar
          // que haya memory leaks
          sigob$.GUI.limpiarResizeInscritos();

          // se limpia el contenido del elemento host de la memoria previo a cargar la nueva vista
          kendo.unbind(_layout.element);
          kendo.destroy(_layout.element);

          _layout.element.empty(); // vaciar todo el html de la vista existente, liberando toda su memoria ocupada

          try {
            // se despliega la vista recibida en el contenedor "_layout"
            _layout.showIn("#host_aplicacion", new kendo.View(html));

            if (_vista.script) {
              // se carga y ejecuta el script asociado a la vista. El script de la vista debiera llamar
              // al método enlazar() del objeto vista para hacer visible el host una vez que se termine de
              // inicializar la vista
              await _self.cargarScript(_vista.script);

              _vista_actual = _vista; // la vista cargada se convierte en la vista actual del sistema
              _self.trigger("cambioVista", { vista: _vista, url: _url_actual });
            } else {
              // como no hay un script asociado a la vista, se hace visible el host para desplegar la vista terminada
              _host.show();
              _vista_actual = _vista; // la vista cargada se convierte en la vista actual del sistema
              _self.trigger("cambioVista", { vista: _vista, url: _url_actual });
            }
          } catch (e) {
            _host.show(); // se vuelve a hacer visible el host aunque haya habido un error
            console.error("Error al cargar la vista:", e);
            throw e;
          }
        } catch (error) {
          console.error("Error al cargar la plantilla:", error);
          throw error;
        }
      },

      /**
       * Navegar a una ruta específica del sistema. La ruta debe haber sido registrada con anterioridad usando
       * el método "agregarRuta"
       * @param {string} ruta - URL de la ruta a navegar
       * @param {boolean} [forzar_recarga=false] - Flag que indica si se debe forzar la recarga de la ruta, en caso de que la misma sea la ruta actual del sistema
       */
      navegar: function (ruta, forzar_recarga) {
        // si es la primera vez que se navega, entonces se activa el objeto router interno
        if (!_url_actual) {
          // al activar el router interno, se dispara la navegación automática a la ruta identificada por le url
          // actual en el browser, y eso interrumpe la navegación actual que se ha invocado. Por eso se enciende el
          // flag _iniciando para que el método _router.start() no cambie la navegación
          _iniciando = true;
          _router.start();
          _iniciando = false;
        }
        else {
          // si se ha indicado al navegador que hay cambios pendientes, se pide al usuario que confirme si desea seguir
          if (_self.confirmarCambiosPendientesVista()) {
            if (window.confirm("{{Hay cambios sin guardar ¿Desea cancelar los cambios?}}"))
              _self.confirmarCambiosPendientesVista(false, true);
            else
              return;
          }
        }

        // si la ruta a navegar es la ruta actual y se debe forzar la recarga, entonces se vuelve a cargar la vista
        // de la ruta. De lo contrario se pide al router interno que active la ruta
        if (_url_actual && _vista_actual && (_url_actual === ruta) && forzar_recarga)
          _self.cargarVista(_vista_actual);
        else
          _router.navigate(ruta);
      },

      /**
       * Actualizar ruta actual del navegador con parámetros nuevos dentro de la url. Esto es útil cuando
       * se crea un nuevo registro de algún tipo y se quiere reflejar en el histórico de navegación el enlace
       * correcto que apunte al registro recién creado en lugar de a un registro en blanco.
       * Por ej: supongamos que se tiene una ruta que permite navegar a la ficha de una tarea
       * "/tarea(/:codigo_tarea)", donde para abrir una tarea existente (ej: tarea número #12) se usa el enlace
       * "/tarea/12" y para crear una nueva tarea en blanco se usa "/tarea".
       * Si se usa "/tarea" para crear una nueva tarea y después de guardarla se obtiene su código de tarea nuevo
       * (por ej: tarea #13), si se desea navegar a ella usando el botón "ir atrás" del browser (o el método
       * "volverAtras" del objeto sigob$.Navegador), el browser irá al enlace de tarea nueva "/tarea" que está en
       * su historial, y no abrirá la tarea #13 recién insertada. El script que registra la nueva tarea puede
       * llamar a este método "actualizarRutaActual" para indicarle el código #13 de la nueva tarea, y el Navegador
       * actualizará su historial para que al usar el botón de "ir atrás" el browser navegue a "/tarea/13" en lugar
       * de a "/tarea", lo que abrirá la tarea recién insertada en lugar de una tarea en blanco.
       * @param {string} parametros - Parámetros a agregar a la URL actual
       */
      actualizarRutaActual: function (parametros) {
        _pila.pop(); // se quita la url actual de la pila de navegación para insertar la url actualizada al final

        _url_actual += "/" + parametros;

        _pila.push(_url_actual);
        // reemplazar ruta actual en el router Kendo de forma silenciosa
        _router.replace(_url_actual, true);
      },

      /**
       * Enlazar el contenido de una plantilla cargada dinámicamente desde el servidor con un modelo JS existente.
       * @param {HTMLElement} elemento - Elemento HTML dentro del cual se cargará la plantilla cuando sea cargada desde el servidor
       * @param {string} url - URL desde donde cargar la plantilla
       * @param {Object} modelo - Objeto JS que se enlazará con el elemento HTML una vez que la plantilla sea cargada
       * @returns {Promise} Promesa que se resuelve cuando la plantilla ha sido cargada y enlazada
       */
      enlazarPlantilla: async function (elemento, url, modelo) {
        if (!elemento)
          throw "Elemento no especificado";

        const $elemento = $(elemento);

        if (!$elemento.length)
          throw "Elemento no encontrado";

        try {
          const html = await _cargarPlantilla(url);

          $elemento.html(html);

          kendo.bind($elemento, modelo);

          if (modelo.enlaceListo)
            modelo.enlaceListo();

          return html;
        } catch (error) {
          sigob$.AJAX.errorHandler(error);
        }
      },

      /**
       * Carga una plantilla HTML desde un servidor y la procesa con traducciones
       * @param {string} url - URL de la plantilla a cargar
       * @returns {Promise} Promesa que se resuelve con el contenido HTML procesado
       */
      cargarPlantilla: _cargarPlantilla,

      /**
       * Limpiar la URL actual quitando parámetros y hash
       */
      limpiarURL: _ => {
        // limpiar url quitando parámetros y hash        
        const _urlActual = new URL(location.href);
        _urlActual.search = '';
        _urlActual.hash = '';
        history.pushState("", "", _urlActual.toString());
      }
    });

    return _self;
  })();

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo, window.lifecycle);//# sourceURL=sigob.navegacion.js