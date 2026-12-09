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
 * @fileOverview Extensiones de sigob$ para implementar una sesión de usuario
 * @namespace sigob$
 * @module sigob.sesion
 */
var sigob$ = (function (sigob$, $, kendo) {
  'use strict';

  // Constantes y variables privadas
  const LLAVE_SESION = "#sigob.sesion#"; // clave usada para guardar datos de sesión en almacén sessionStorage
  const _semaforo = new sigob$.Semaforo(); // semáforo global para coordinar accesos concurrentes

  /**
   * Handler para monitorear mensaje de un ServiceWorker durante la renovación de sesión
   * @private
   * @param {MessageEvent} m - Evento de mensaje recibido
   */
  const _monitoreoMessageSW = m => {
    if (m?.data === sigob$.AJAX.SIGOB_RENOVACION) {
      // el SW está listo para la llamada, se puede continuar
      _semaforo.ponerVerde();
    }
  };

  /**
   * Maneja la sesión de usuario SIGOB, incluyendo toda la información de una sesión
   * Se implementa como un objeto kendo.observable para permitir enlazar el estado
   * de sesión a la interfaz de usuario mediante data-binding.
   * Además de publicar las propiedades y métodos de sesión, publica el evento "cerrar",
   * y permite enlazar el estado de sesión actual a la interfaz de usuario. Por esa razón
   * el acceso a las propiedades token, usuario y activa() usa llamadas a los métodos get() y set()
   * @namespace sigob$.Sesion
   */
  sigob$.Sesion = (function () {

    /**
     * Estructura base de datos de un usuario SIGOB válido
     * @private
     * @type {Object}
     */
    const _usuarioBase = Object.freeze({
      Codigo: null,
      NombreCompleto: null,
      EMail: null,
      Cargo: null,
      Area: null,
      UltimaSesion: null
    });

    /**
     * Guarda los datos de la sesión actual en el sessionStorage
     * @private
     * @param {string} token - Token JWT de acceso
     * @param {string} tokenRenovacion - Token JWT para renovación de sesión
     * @param {Object} usuario - Datos del usuario
     */
    const _guardarSesionStorage = (token, tokenRenovacion, usuario) => {
      sessionStorage.setItem(LLAVE_SESION,
        JSON.stringify({
          id: sigob$.parametros.id,
          token,
          token_renovacion: tokenRenovacion,
          usuario
        }));
    };

    // Creación del observable Kendo que contiene a sigob$.Sesion
    let _self = kendo.observable({
      token: null, // token JWT que identifica la sesión
      tokenRenovacion: null, // token JWT para refrescar sesión de usuario
      usuario: { ..._usuarioBase }, // datos de un usuario SIGOB válido

      /**
       * Retorna si hay una sesión activa
       * @returns {boolean} Verdadero si hay una sesión activa
       */
      activa: function () {
        return _self.get("token") != null; // se usa _self.get() para que sea observable
      },

      /**
       * Iniciar sesión de usuario: llama al servicio remoto que inicia sesión
       * @param {Object} credenciales - Objeto con credenciales de la sesión a iniciar. Generalmente debiera tener la forma
       * { Usuario:"nombre de usuario", Contraseña:"contraseña del usuario" }
       * pero puede tener cualquier estructura. El método enviará el objeto de credenciales tal como lo recibe.
       * @param {string} [url] - URL del servicio remoto que inicia sesión (opcional). Si no se especifica, se usará el predeterminado,
       * que toma en cuenta el valor de sigob$.parametros.url_servicio.
       * El servicio remoto que ejecuta la llamada debe devolver un objeto JSON con la siguiente estructura:
       * {
       *  token:"token JWT",
       *  usuario: {} // objeto con datos de usuario de la sesión
       *  error: "mensaje de error en caso de que no pueda iniciar"
       * }
       * @returns {Promise<Object>} Promesa con el resultado de la operación. Si tiene éxito, llenará los datos del token JWT y el usuario de sesión.
       * La promesa devuelta cargará un objeto de respuesta con los detalles de la respuesta:
       * {
       *   ok: "true o false",
       *   error: "mensaje de error"
       * }
       */
      iniciar: function (credenciales, url) {
        _self.set("token", null); // no hay sesión iniciada

        url = url || `${sigob$.parametros.url_servicio}usuario/iniciarsesion`;

        // objeto que contendrá detalles de la respuesta
        const _respuesta = {
          ok: false,
          error: null
        };

        return new Promise((exito, fallo) => {
          const _headers = {
            [sigob$.AJAX.SIGOB_LOGIN]: "true" // marcar la llamada remota para que en caso de que el sitio sea controlado por un ServiceWorker, el mismo sepa el tipo de llamada que se desea realizar
          };

          $.post({
            url,
            headers: _headers,
            data: JSON.stringify(credenciales),
            contentType: "application/json; charset=utf-8"
          })
            .done(r => {
              // la llamada al servicio remoto funcionó, el servicio retorno un HTTP 200

              if (r.token) {
                const e = {
                  cancelar: false,
                  mensaje: null,
                  usuario: r.usuario,
                  perfil: r.perfil
                };

                // se notifica a los suscritos que la sesión se está iniciando con la respuesta devuelta por
                // el servidor. Los suscritos pueden cancelar el inicio de sesión si las credenciales
                // devueltas no cumplen cierta condición (ej: el sitio es de administración y el usuario
                // devuelto no es un administrador)
                _self.trigger("iniciando", e);

                if (e.cancelar) {
                  if (e.mensaje) {
                    sigob$.GUI.mostrarAviso(e.mensaje);
                  }

                  return fallo(_respuesta); // se rechaza la promesa
                }

                // si se devolvió un perfil de usuario en el inicio de sesión, se completa la info del
                // usuario con ese perfil
                if (r.perfil && r.usuario) {
                  r.usuario.perfil = r.perfil;
                }

                // Establecer datos de sesión
                _self.set("token", r.token);
                if (r.token_renovacion) {
                  _self.set("tokenRenovacion", encodeURIComponent(r.token_renovacion));
                }
                _self.set("usuario", r.usuario);

                _respuesta.ok = true;
                exito(_respuesta); // se resuelve la promesa

                // Notificar que la sesión fue iniciada
                _self.trigger("iniciada", { respuesta: r });

                if (_respuesta.ok) {
                  // se almacenan los datos de inicio de sesión en el sessionStorage, para resguardarlos
                  // en caso de que sea necesario restaurar la sesión posteriormente
                  _guardarSesionStorage(
                    _self.get("token"),
                    _self.get("tokenRenovacion"),
                    _self.get("usuario")
                  );

                  // si se incluye un token de renovación de sesión, se inicia el ciclo de renovación a partir de ahora
                  if (_self.tokenRenovacion) {
                    sigob$.AJAX.iniciarCicloRenovaciones();
                  }
                }
              } else {
                // el servicio respondió con un error en las credenciales entregadas
                sigob$.GUI.mostrarAviso(r.error, "error"); // se muestra un mensaje al usuario con el error que el servicio devolvió
                _respuesta.error = r.error;

                fallo(_respuesta); // se rechaza la promesa
              }
            })
            .fail((jqXHR, textStatus, errorThrown) => {
              fallo(_respuesta); // se rechaza la promesa

              // la llamada al servicio remoto falló, el servicio retorno un código de error HTTP
              sigob$.AJAX.errorHandler(jqXHR, textStatus, errorThrown);
            });
        });
      },

      /**
       * Cierra la sesión de usuario. El método dispara primero el evento "cerrar", donde es posible cancelar el cierre de sesión.
       * @param {Event} [ev] - Evento que desencadenó el cierre
       * @param {boolean} [incondicionalmente=false] - Indica si el cierre es incondicional. Esto suele señalar
       * que la sesión del usuario a nivel remoto (el token) ha vencido, y que necesariamente se debe cerrar la sesión.
       * Cuando el cierre es incondicional no se puede cancelar, pero aún se notifica a los suscritos al evento "cerrar"
       * @returns {boolean} true si se cerró la sesión, o false si en el evento "cerrar" se canceló el cierre
       */
      cerrar: async function (ev, incondicionalmente = false) {
        try {
          if (_self.activa()) {
            // notificar a los suscritos que la sesión se va a cerrar
            const e = {
              sender: _self,
              cancelar: false,
              incondicional: incondicionalmente
            };

            _self.trigger("cerrar", e);

            // Solo es posible cancelar si el cierre no es incondicional
            if (!incondicionalmente && e.cancelar) {
              return false;
            }

            // se cierra la sesión en el servidor, y se espera a que el servidor responda
            // para cerrar la sesión localmente. Esto es importante porque si el servidor no cierra la sesión,
            // el token de renovación no se puede eliminar, y la sesión queda inconsistente.
            await sigob$.AJAX.enviarJSON(`${sigob$.parametros.url_servicio}usuario/CerrarSesion`,
              null,
              {
                [sigob$.AJAX.SIGOB_LOGOUT]: true
              });
          }

          return true;
        }
        catch (error) {
          sigob$.AJAX.errorHandler(error);

          return false;
        }
        finally {
          _self._limpiar();

          // Ya no importa si hay cambios pendientes
          sigob$.Navegador.confirmarCambiosPendientesVista(false);
          sigob$.Navegador.cerrarAplicacion();
        }
      },

      /**
       * Renueva la sesión del usuario asociando su cuenta con un código de objeto actual opcional.
       * @async
       * @param {...*} args - Argumentos variables según el caso:
       *   1. (boolean) despertandoSesion - Flag que indica si el sistema está despertando de una sesión suspendida por inactividad del browser
       *   2. (string, string, string) codigoObjetoActual, token, tokenRenovacion - Datos para renovación manual donde no será necesario pedir al servidor que se encargue de renovar la sesión.
       * @returns {Promise<boolean>} Promesa que indica si la renovación fue exitosa
       */
      renovar: async function () {
        if (!_self.activa()) {
          return false;
        }

        // Si no hay token de renovación, no se puede renovar
        if (!_self.tokenRenovacion) {
          return true;
        }

        let codigoObjetoActual, token, tokenRenovacion, despertandoSesion;

        // Determinar tipo de llamada según cantidad de argumentos
        switch (arguments.length) {
          case 1: // Se está despertando de una sesión
            despertandoSesion = arguments[0] === true;
            break;
          case 2: // codigoObjetoActual y token
          case 3: // codigoObjetoActual, token y tokenRenovacion
            codigoObjetoActual = arguments[0];
            token = arguments[1];
            tokenRenovacion = arguments[2];
            break;
        }

        codigoObjetoActual = codigoObjetoActual || _self.usuario.get("CodigoObjetoActual") || 0;

        /**
         * Actualiza los tokens en la sesión
         * @private
         * @param {string} token - Token JWT de acceso
         * @param {string} tokenRenovacion - Token JWT para renovación (opcional)
         * @returns {boolean} Siempre devuelve true
         */
        const _renovarToken = (token, tokenRenovacion) => {
          _self.set("token", token);

          if (tokenRenovacion) {
            _self.set("tokenRenovacion", encodeURIComponent(tokenRenovacion));
          }

          _self.usuario.set("CodigoObjetoActual", codigoObjetoActual);

          // se almacenan los datos de inicio de sesión en el sessionStorage, para resguardarlos
          // en caso de que sea necesario restaurar la sesión posteriormente
          _guardarSesionStorage(
            token,
            _self.tokenRenovacion,
            _self.usuario.toJSON()
          );

          return true;
        };

        // Renovación manual con token proporcionado de forma "externa" a sigob$.Sesion (ver sigob$.AJAX), por lo que solamente se toma el nuevo valor de los token correspondientes
        if (token) {
          return _renovarToken(token, tokenRenovacion);
        }

        // Renovación a través de llamada al servidor
        try {
          const _codigoObjetoActual = _self.usuario.CodigoObjetoActual || 0;

          // si se está despertando una sesión existente después de un período de inactividad, y hay un service worker controlando el sitio, entonces
          // es necesario esperar a que el SW esté listo para realizar el pedido de renovación de sesión al servicio remoto
          if (despertandoSesion && navigator.serviceWorker?.controller) {
            await _semaforo.ponerRojo();

            const registro = await navigator.serviceWorker.ready;

            // Configurar listener para la respuesta del SW
            navigator.serviceWorker.removeEventListener("message", _monitoreoMessageSW);
            navigator.serviceWorker.addEventListener("message", _monitoreoMessageSW);

            // Avisar al SW que estamos despertando
            registro.active.postMessage(sigob$.AJAX.SIGOB_RENOVACION);

            // Esperar respuesta del SW
            await _semaforo.esperar();
          }

          // Preparar headers para la llamada
          const _headers = {
            "Content-Type": "application/json; charset=utf-8",
            [sigob$.AJAX.SIGOB_RENOVACION]: _codigoObjetoActual
          };

          // Realizar llamada para renovar sesión
          const respuesta = await fetch(
            `${sigob$.parametros.url_servicio}usuario/renovarsesion?TokenRenovacion=${_self.tokenRenovacion}&TokenAcceso=${_self.token}&CodigoObjeto=${_codigoObjetoActual}`,
            {
              method: "POST",
              cache: "no-store",
              headers: _headers
            }
          );

          if (respuesta?.ok) {
            const json = await respuesta.json();

            if (json?.token) {
              // Actualizar tokens con los nuevos valores
              _renovarToken(json.token, json.tokenRenovacion);

              // Reactivar ciclo de renovación
              sigob$.AJAX.iniciarCicloRenovaciones();

              return true;
            }
          }

          // Si llegamos aquí, falló la renovación
          _self.cerrar(null, true);
          return false;

        } catch (error) {
          console.error("Error en renovación de sesión:", error);
          _self.cerrar(null, true);
          return false;
        }
      },

      /**
       * Notifica al servidor que el usuario abandona la aplicación
       * Se llama cuando el usuario cierra la pestaña/navegador o cambia de sitio
       */
      abandonar: function () {
        if (_self.activa()) {

          if (sigob$.AJAX) {
            sigob$.AJAX.finalizarCicloRenovaciones();
          }

          fetch(`${sigob$.parametros.url_servicio}usuario/abandonarsesion`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [sigob$.AJAX.SIGOB_ABANDONO]: 'true'
            },
            cache: 'no-store',
            body: JSON.stringify({
              token: _self.token,
              usuario: _self.usuario.toJSON()
            })
          }).catch(err => console.error('Error al abandonar sesión:', err));
        }
      },

      /**
       * Limpia la sesión actual eliminando datos almacenados
       * @private
       */
      _limpiar: function () {
        if (sigob$.AJAX) {
          sigob$.AJAX.finalizarCicloRenovaciones();
        }

        sessionStorage.removeItem(LLAVE_SESION);

        _self.set("token", null);
        _self.set("tokenRenovacion", null);
        _self.set("usuario", { ..._usuarioBase });
      },

      /**
       * Crea una sesión manualmente a partir de datos recibidos desde el servidor en un proceso ajeno al flujo normal de login. Algunos de
       * los sistemas que usan sigob$ incluyen un mecanismo para proveer una "url pública" que da acceso directo a una entidad del sistema (una tarea, un trámite,
       * una correspondencia) para la que no se exige un login, sino que el proceso de autenticación se lleva a cabo en el servidor utilizando tokens especiales
       * incluidos en la url pública. Una vez que ese proceso se ha llevado a cabo, el script a cargo debe llamar a este método para establecer la sesión de usuario manualmente
       * @param {Object} usuario - Datos del usuario
       * @param {Object} perfil - Perfil de usuario con sus atributos
       * @param {string} token - Token de acceso
       * @param {string} tokenRenovacion - Token de renovación
       */
      crearManualmente: function (usuario, perfil, token, tokenRenovacion) {
        if (!usuario || !token) {
          return;
        }

        if (perfil) {
          usuario.perfil = perfil;
        }

        _self.set("token", token);

        if (tokenRenovacion) {
          _self.set("tokenRenovacion", encodeURIComponent(tokenRenovacion));
        }

        _self.set("usuario", usuario);

        // 2025-12-10: Se comenta la notificación de inicio de sesión manual, porque puede causar problemas en algunos flujos
        // Notificar inicio de sesión
        // _self.trigger("iniciada", {
        //   respuesta: {
        //     usuario,
        //     perfil,
        //     token,
        //     token_renovacion: tokenRenovacion
        //   }
        // });

        // Guardar en sessionStorage
        _guardarSesionStorage(
          _self.get("token"),
          _self.get("tokenRenovacion"),
          _self.get("usuario")
        );

        // Iniciar ciclo de renovaciones si corresponde
        if (_self.tokenRenovacion) {
          sigob$.AJAX.iniciarCicloRenovaciones();
        }
      }
    });

    return _self;
  })();


  /**
   * @namespace sigob$.Password
   * @description Contiene utilidades relacionadas con la validación de contraseñas de usuario según la política definida
   * en la configuración del sistema.
   * @abstract La política debe estar expresada como un objeto con las siguientes propiedades:
   * {
   *   MinLength: número mínimo de caracteres requeridos,
   *   RequireUppercase: true si debe contener al menos una letra mayúscula,
   *   RequireLowercase: true si debe contener al menos una letra minúscula,
   *   RequireDigit: true si debe contener al menos un número,
   *   RequireSpecialChar: true si debe contener al menos un carácter especial
   * }
   * @see sigob$.ValoresConfiguracion.ObtenerValor para obtener la política de validación de contraseñas desde el sistema
   * */
  sigob$.Password = (function () {
    let _politicaValidacion = null; // política de validación de contraseñas

    return {
      /**
       * @function validar
       * @description Valida una contraseña según la política definida en el sistema
       * @param {string} password - Contraseña a validar
       * @param {Object} politica - [opcional] Objeto con la política de validación
       * @return {Array<string>} Arreglo con los requisitos que no se cumplen
      * */
      validar: function (password, politica) {
        // si no se pasa una política, se intenta obtener la política de validación de contraseñas desde el sistema
        if (!politica) {
          if (!_politicaValidacion)
            // se obtiene la política de validación de contraseñas desde el sistema y se guarda en la variable privada
            _politicaValidacion = sigob$.ValoresConfiguracion.ObtenerValor('PoliticaSeguridadPassword');

          politica = _politicaValidacion;
        }

        const requisitos = [];

        if (!politica) return requisitos;

        if (!password || password.length < politica.MinLength)
          requisitos.push(`{{Debe tener al menos ${politica.MinLength} caracteres.}}`);

        if (politica.RequireUppercase && !/[A-Z]/.test(password))
          requisitos.push("{{Debe contener al menos una letra mayúscula.}}");

        if (politica.RequireLowercase && !/[a-z]/.test(password))
          requisitos.push("{{Debe contener al menos una letra minúscula.}}");

        if (politica.RequireDigit && !/\d/.test(password))
          requisitos.push("{{Debe contener al menos un número.}}");

        if (politica.RequireSpecialChar && !/[^A-Za-z0-9]/.test(password))
          requisitos.push("{{Debe contener al menos un caracter especial.}}");

        return requisitos;
      }
    }
  }());


  /**
   * @namespace sigob$.PasswordTooltip
   * @description Utilidades para centralizar la lógica del tooltip de validación de contraseñas.
   * Evita duplicar código en modelos/vistas que usan Kendo Tooltip para mostrar cumplimiento de política.
   */
  sigob$.PasswordTooltip = (function () {
    const _MENSAJE_OK = "<div class='text-nowrap text-success'>{{La contraseña cumple con la política.}}</div>";

    /**
     * Aplica clases visuales de validez al input asociado al evento
     * @private
     * @param {Event} e - Evento del tooltip/input
     * @param {boolean} valido - true si la contraseña cumple la política
     */
    const _aplicarEstiloValidez = (e, valido) => {
      if (!e || !e.target) {
        return;
      }

      if (valido) {
        $(e.target).addClass("is-valid").removeClass("is-invalid");
      } else {
        $(e.target).addClass("is-invalid").removeClass("is-valid");
      }
    };

    return {
      /**
       * Genera el contenido HTML del tooltip según la política de contraseñas
       * @param {kendo.data.ObservableObject} modelo - Modelo/viewModel que contiene la propiedad password
       * @param {string} campoPassword - Nombre de la propiedad enlazada al input de contraseña
       * @param {Event} e - Evento que dispara la obtención del contenido
       * @returns {string} HTML a mostrar en el tooltip
       */
      obtenerContenido: function (modelo, campoPassword, e) {
        if (!modelo || !campoPassword || typeof modelo.get !== "function") {
          return _MENSAJE_OK;
        }

        const password = modelo.get(campoPassword);
        const errores = sigob$.Password.validar(password);
        const valido = errores.length === 0;

        _aplicarEstiloValidez(e, valido);

        return valido
          ? _MENSAJE_OK
          : errores.map(err => `<div class="text-nowrap">• ${err}</div>`).join("");
      },

      /**
       * Guarda referencia al tooltip Kendo en el modelo
       * @param {kendo.data.ObservableObject} modelo - Modelo/viewModel destino
       * @param {Object} e - Evento show del tooltip Kendo
       * @param {string} [campoTooltip="_tooltip"] - Nombre de propiedad para almacenar referencia
       */
      inicializar: function (modelo, e, campoTooltip = "_tooltip") {
        if (!modelo || !e || !e.sender) {
          return;
        }

        modelo[campoTooltip] = e.sender;
      },

      /**
       * Refresca y reposiciona el tooltip cuando cambia el valor del password
       * @param {kendo.data.ObservableObject} modelo - Modelo/viewModel destino
       * @param {string} [campoTooltip="_tooltip"] - Nombre de propiedad donde se guarda el tooltip
       */
      actualizar: function (modelo, campoTooltip = "_tooltip") {
        if (!modelo || !modelo[campoTooltip]) {
          return;
        }

        modelo[campoTooltip].refresh();
        modelo[campoTooltip].popup.position();
      }
    };
  }());


  /**
   * Restaurar sesión desde sessionStorage: Se verifica si en el sessionStorage hay guardados datos de una sesión de usuario, y de ser así se restaura
   * la sesión con los datos previamente almacendos. Esto puede ocurrir cuando el usuario refresca una página
   * del sistema, y el browser vuelve a cargar los scripts de sistema, limpiando los objetos previamente definidos.
   * Esto evita perder la sesión cuando se recarga la página
   */
  (function restaurarSesion() {
    const _sesion = JSON.parse(sessionStorage.getItem(LLAVE_SESION));

    if (_sesion && _sesion.id === sigob$.parametros.id) {
      sigob$.Sesion.set("token", _sesion.token);
      sigob$.Sesion.set("tokenRenovacion", _sesion.token_renovacion);
      sigob$.Sesion.set("usuario", _sesion.usuario);

      // Iniciar ciclo de renovaciones si hay token de renovación
      if (_sesion.token_renovacion) {
        sigob$.AJAX.iniciarCicloRenovaciones();
      }
    } else {
      sigob$.Sesion._limpiar();
    }
  })();

  /**
   * @class ModeloCambiarPassword
   * @classdesc Modelo para la gestión de renovaciones de contraseñas en el sistema.
   * @memberof sigob$
   */
  sigob$.ModeloCambiarPassword = function () {

    let _resultadoProceso = false;

    return kendo.observable({
      PasswordActual: null,
      PasswordNueva: null,
      PasswordRepetida: null,

      ResultadoProceso: _ => _resultadoProceso,

      /**
       * @function enlaceListo
       * @description Método que se ejecuta cuando el enlace del modelo está listo para ser usado.
       * @see sigob$.Navegador.vista.enlazar para más detalles sobre el enlace de modelos
       */
      enlaceListo: function () {
        if (sigob$.parametros.captcha_activo) {
          // desplegar el reCAPTCHA en el form de olvido de contraseña
          this.captcha = turnstile.ready(function () {
            turnstile.render('#CAPTCHA-CAMBIO', {
              sitekey: sigob$.parametros.captcha_site_key
            });
          });
        }
      },

      /**
       * @function _obtenerContenidoTooltip
       * @description Método que se ejecuta para obtener el contenido del tooltip que muestra la validez de la contraseña nueva
       * según la política de validación de contraseñas del sistema.
       * @param {*} e 
       * @returns {string} HTML con el contenido del tooltip, que incluye los requisitos que no se cumplen o un mensaje de éxito
       * si la contraseña es válida.
       * Además, aplica estilos visuales al input de contraseña según su validez (clases "is-valid" o "is-invalid").
       */
      _obtenerContenidoTooltip: function (e) {
        return sigob$.PasswordTooltip.obtenerContenido(this, "PasswordNueva", e);
      },

      /**
       * @function _inicializarTooltip
       * @description Método que se ejecuta para inicializar el tooltip que muestra la validez de la contraseña nueva,
       * guardando una referencia al mismo para poder actualizarlo posteriormente cada vez que el usuario escriba en el campo de contraseña.
       * @param {*} e - Evento que dispara la inicialización del tooltip. Se usa para obtener una referencia al tooltip Kendo creado
       * y guardarla en el modelo.
       */
      _inicializarTooltip: function (e) {
        sigob$.PasswordTooltip.inicializar(this, e);
      },

      /**
       * @function _actualizarValidezPassword
       * @description Actualiza la validez de la contraseña nueva cada vez que el usuario escribe en el campo de contraseña,
       * mostrando un tooltip con los requisitos que no se cumplen según la política de validación de contraseñas del sistema.
       * @param {any} e - Evento que dispara la validación de la contraseña. Se usa para obtener el valor del input de contraseña.
       */
      _actualizarValidezPassword: function (e) {
        sigob$.PasswordTooltip.actualizar(this);
      },

      /**
       * @function Cambiar
       * @description Cambia la contraseña del usuario actual, llamando al servicio remoto para realizar el cambio.
       * @param {any} e - Evento que dispara el cambio de contraseña. Se usa para evitar el comportamiento por defecto del evento (ej: submit de un formulario).
       * @returns {Promise<boolean>} Promesa que indica si el cambio de contraseña fue exitoso o no.
       */
      Cambiar: async function (e) {
        let _captcha = null;

        if (e)
          e.preventDefault();

        const _passwordActual = this.get("PasswordActual"),
          _passwordNueva = this.get("PasswordNueva"),
          _passwordRepetida = this.get("PasswordRepetida");

        if (!_passwordActual) {
          sigob$.GUI.mostrarAviso("{{Debe ingresar la contraseña actual}}");
          return;
        }

        if (!_passwordNueva) {
          sigob$.GUI.mostrarAviso("{{Debe ingresar la nueva contraseña}}");
          return;
        }

        if (!_passwordRepetida) {
          sigob$.GUI.mostrarAviso("{{Debe reingresar la nueva contraseña}}");
          return;
        }

        if (_passwordNueva != _passwordRepetida) {
          sigob$.GUI.mostrarAviso("{{Las contraseñas no coinciden}}");
          return;
        }

        if (sigob$.parametros.captcha_activo) {
          _captcha = turnstile.getResponse(this.captcha);

          if (!_captcha) {
            sigob$.GUI.mostrarAviso("{{Debe pasar la prueba de 'No Soy un Robot'}}");

            return;
          }
        }

        // Validar política de contraseña
        const policy = sigob$.ValoresConfiguracion.ObtenerValor('PoliticaSeguridadPassword');
        const errores = sigob$.Password.validar(_passwordNueva, policy);

        if (errores.length > 0) {
          sigob$.GUI.mostrarAviso("{{La nueva contraseña no cumple con la política de seguridad}}");
          return;
        }

        const _reiniciarCaptcha = () => {
          if (sigob$.parametros.captcha_activo) {
            setTimeout(_ => {
              try {
                turnstile.reset();
              } catch (error) {
                turnstile.remove();
                setTimeout(_ => turnstile.reset(), 200);
              }
            }, 1500);
          }
        }

        try {
          await sigob$.AJAX.enviarJSON(`${sigob$.parametros.url_servicio}Usuario/CambiarPassword`,
            {
              CodigoUsuario: sigob$.Sesion.usuario.CodigoUsuario,
              PasswordActual: _passwordActual,
              PasswordNueva: _passwordNueva,
              CAPTCHA: _captcha
            }
          )

          _resultadoProceso = true;

          this.trigger(sigob$.GUI.CIERRE_MODELO, { resultado: _resultadoProceso });

          return true;
        } catch (e) {
          _resultadoProceso = false;

          _reiniciarCaptcha();

          sigob$.AJAX.errorHandler(e);

          return false;
        }
      }
    });
  }

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo);//# sourceURL=sigob.sesion.js