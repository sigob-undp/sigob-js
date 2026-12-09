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
 * @fileOverview Extensiones de sigob$ para definición de objeto BO por medio de kendo ObservableObject
 * @namespace sigob$
 * @module sigob.bo
 */
var sigob$ = (function (sigob$, window, $, kendo) {
  'use strict';

  // Constantes para eventos
  const CHANGE = 'change';
  const CAMPO_MODIFICADO = "campoModificado";
  const ERROR_CAMPO = "errorCampo";
  const VALIDAR_CAMPOS = "validarCampos";

  // Referencia al prototipo original
  const _inherited = kendo.data.Model.fn;

  /**
   * Clase interna para mantener un registro de campos que han cambiado en un objeto BO.
   * @class registroCambios
   * @param {sigob$.BO} registro - Objeto sigob$.BO cuyos cambios se desea monitorear
   * @returns {Object} Instancia de registroCambios
   */
  function registroCambios(registro) {
    // Propiedades privadas
    let _campos = []; // arreglo interno de campos modificados
    let _soloLectura = false; // flag que indica si el registro de cambios puede recibir modificaciones

    /**
     * Agrega un campo al registro de campos modificados
     * @memberof registroCambios
     * @param {string} campo - Nombre del campo a agregar
     */
    this.agregar = function (campo) {
      if (_soloLectura) return;

      // se agrega el campo a la lista de campos modificados, siempre y cuando no esté ya presente en el registro de cambios
      if (_campos.indexOf(campo) === -1) {
        _campos.push(campo);
      }
    };

    /**
     * Quita un campo del registro de campos modificados
     * @memberof registroCambios
     * @param {string} campo - Nombre del campo a quitar
     * @returns {string|null} El campo removido o null si no existía
     */
    this.quitar = function (campo) {
      if (_soloLectura) return null;

      const _i = _campos.indexOf(campo);
      if (_i >= 0) { // sólo se quita el campo si el mismo existe
        return _campos.splice(_i, 1)[0];
      }

      return null;
    };

    /**
     * Limpia el registro de campos modificados
     * @memberof registroCambios
     */
    this.limpiar = function () {
      if (_soloLectura) return;
      _campos = [];
    };

    /**
     * Determina si un campo está en el registro de campos modificados
     * @memberof registroCambios
     * @param {string} campo - Nombre del campo a verificar
     * @returns {boolean} True si el campo está en el registro
     */
    this.incluye = function (campo) {
      return _campos.indexOf(campo) !== -1;
    };

    /**
     * Determina si el registro de campos modificados está vacío
     * @memberof registroCambios
     * @returns {boolean} True si el registro está vacío
     */
    this.vacio = function () {
      return _campos.length === 0;
    };

    /**
     * Empaqueta el registro de campos modificados en un formato compatible con el envío de datos a un
     * servicio remoto.
     * @memberof registroCambios
     * @param {Object} [flags] - Objeto con indicaciones de estado del registro ("nuevo", "editado" o "eliminado")
     * @returns {Object} Paquete resultante con la siguiente estructura:
     *  {
     *   campos: {}, // objeto con el conjunto de campos modificados en formato "nombre campo": "valor"
     *   uid: "", // código único de objeto definido por marco kendo
     *   nuevo: true/false,
     *   editado: true/false,
     *   eliminado: true/false,
     *  }
     */
    this.empaquetar = function (flags = {}) {
      // durante el proceso de empaquetamiento el registro de cambios no puede modificarse
      _soloLectura = true;

      try {
        const campos = {};
        let valor = null;
        let paquete = null;

        if (registro._esNueva) {
          flags.nuevo = true;
        }

        // Procesamos cada campo modificado
        for (let i = 0; i < _campos.length; i++) {
          const campo = _campos[i];

          // si el nombre del campo modificado empieza con "_" (incluso un campo anidado)
          // o si es el campo especial "uid", entonces se ignora el campo
          if (campo.charAt(0) === "_" || campo === "uid" || campo.indexOf("._") >= 0) {
            continue;
          }

          valor = registro.get(campo); // obtener el valor del campo en el registro

          // si el valor es un objeto complejo, y el mismo tiene algún método para serializarse (empaquetar o toJSON),
          // se usará el método correspondiente en lugar del valor mismo del objeto
          if (valor) {
            if (typeof valor.empaquetar === 'function') {
              valor = valor.empaquetar();
            } else if (typeof valor.toJSON === 'function') {
              valor = valor.toJSON();
            }
          }

          campos[campo] = valor;
        }

        flags.uid = registro.uid; // se enviará el "uid" asignado al registro por kendo

        // generar paquete para envío de datos
        paquete = sigob$.Utiles.empaquetarCampos(campos, flags);

        // si no es un nuevo registro, entonces se debe incluir la clave primaria en el paquete
        if (!flags.nuevo || (registro.idField && registro.id)) {
          const id = registro.idField;

          if (id) {
            paquete.campos[id] = registro.get(id); // se incluye el código llave primaria del BO en la lista de campos
          }
        }

        if (!(paquete.editado || paquete.nuevo || paquete.eliminado)) {
          paquete.editado = true;
        }

        return paquete;
      } finally {
        // independiente del resultado al final del proceso se debe dejar el registro de cambios listo
        // para recibir modificaciones
        _soloLectura = false;
      }
    };
  }

  /**
   * Clase "heredable" que contiene la información y operaciones de un registro de información SIGOB.
   * La clase desciende de kendo.data.Model, para poder publicar eventos y enlazarse a componentes MVVM.
   * Para crear instancias de la clase, se debe usar la sintaxis siguiente:
   * var registro = new sigob$.BO(codigoRegistro);
   * @class sigob$.BO
   * @extends kendo.data.Model
   */
  sigob$.BO = kendo.data.Model.define({
    /**
     * Constructor "Create" de la clase
     * @param {Object} datos - Datos iniciales del objeto
     */
    init: function (datos) {
      if (datos) {
        datos = $.extend({}, this.defaults, datos);
        if (this._initializers) {
          for (let idx = 0; idx < this._initializers.length; idx++) {
            const name = this._initializers[idx];
            datos[name] = this.defaults[name]();
          }
        }
      }

      _inherited.init.call(this, datos); // llamar al "inherited Create"

      this._esNueva = this.isNew();
      this._registroCambios = new registroCambios(this); // registro de campos cambiados
      this._actualizando = false; // flag que indica si el objeto a monitorear está siendo modificado programáticamente
      this._validador = null; // referencia a validador Kendo que despliega visualmente los problemas en los datos del objeto
      this._changeHandler = this.onChange.bind(this); // Crear handler una vez para evitar múltiples instancias

      // se activa el monitoreo de cambios, a menos que se decida ignorar los cambios antes de que el enlace con una vista esté listo
      if (!this._ignorarCambiosEnlace) {
        this.bind(CHANGE, this._changeHandler);
      }
    },

    /**
     * Método para envolver una propiedad de la clase como ObservableObject. 
     * Equivale a hacer un "this.set('campo', kendo.observable(this[campo])", pero es más eficiente.
     * @param {string} campo - Nombre de la propiedad a marcar como ObservableObject. Debe ser un objeto, no puede ser null, y no puede ser un DateTime
     */
    observar: function (campo) {
      const _self = this;
      const parent = function () {
        return _self;
      };

      let _miembro = _self[campo];

      if (typeof _miembro === "object" && _miembro && !_miembro.getTime) {
        _self[campo] = _self.wrap(_miembro, campo, parent);
      }
    },

    /**
     * Sobrecarga del método "set" para manejar casos especiales
     * @param {string} field - Nombre del campo a modificar
     * @param {*} value - Valor a asignar
     * @returns {boolean} Resultado de la operación set
     */
    set: function (field, value) {
      // sobrecarga del método "set" para capturar cuando se pide asignar "true" a "_tieneCambios" sin haber registrado previamente algún
      // campo modificado. A veces el cliente de un objeto necesita notificar cambios para forzar que se guarde su información, para lo cual
      // hacen "objeto.set('_tieneCambios', true)". El problema es que eso no modifica el registro de cambios interno, que puede estar vacío.
      // Esta sobrecarga captura esa situación y si el registro de cambios está vacío actúa registrando la clave primaria como modificada para
      // que en el registro de cambios figure que ha habido modificaciones
      if (field === "_tieneCambios" && value) {
        if (this._registroCambios.vacio()) {
          this._registroCambios.agregar(this.idField); // se hace solamente si está vacío el registro de cambios
        }
      }
      // sobrecarga a método "set" para que al cambiar el valor de propiedades de tipo fecha, el valor de la fecha
      // tome como hora las 23:00, de forma tal de que los cálculos de duración consideren la fecha como el día completo
      // Esto resuelve que al asignar una fecha para dentro de 2 días, la librería "moment" reporte que falta sólo 1 día
      else if (value instanceof Date && value.toJSON().endsWith("00:00:00")) {
        value.setHours(23, 0, 0);
      }

      return _inherited.set.call(this, field, value);
    },

    // Propiedades internas
    _registroCambios: null,    // referencia al registro interno de cambios
    _esNueva: true,            // flag que indica si el registro BO es nuevo
    _tieneCambios: false,      // flag que indica si el registro ha sido modificado
    _ignorarCambiosEnlace: false, // flag que indica si el registro debe ignorar los cambios antes de enlace con vista
    _enlaceListo: false,       // flag que indica si el enlace con la vista está listo

    /**
     * Método "accept" heredado, para consolidar cambios en datos de una instancia de la clase.
     * Se llama después de que la instancia ha sido guardada luego de recibir modificaciones,
     * o cuando se leen sus datos desde el servidor.
     * @param {Object} datos - Datos que se tomarán como el contenido de los campos del objeto
     * @param {boolean} [no_silenciar] - Flag que indica si se debe usar o no un bloque beginUpdate/endUpdate
     */
    accept: function (datos, no_silenciar) {
      no_silenciar = !!no_silenciar;

      if (!no_silenciar) {
        this.beginUpdate();
      }

      _inherited.accept.call(this, datos); // inherited accept

      this.set("_esNueva", false);

      if (!no_silenciar) {
        this.endUpdate();
      }
    },

    /**
     * Sobrecarga del método wrap de ObservableObject para normalización de tipos, para que al empaquetar un campo cuyo valor se recibe
     * como un string o un número, pero que en la definición del campo (schema) tiene otro tipo (date, boolean, number)
     * se normalice el valor recibido para que coindica con el tipo esperado
     * @param {*} object - Objeto a envolver
     * @param {string} field - Nombre del campo
     * @param {Function} parent - Función que devuelve el objeto padre
     * @returns {*} El objeto envuelto
     */
    wrap: function (object, field, parent) {
      const _valor = _inherited.wrap.call(this, object, field, parent); // inherited wrap
      const _tipo = typeof _valor;

      if (_tipo === "string" || _tipo === "number") {
        const _campo = this.fields[field]; // obtener definición del campo empaquetado en el schema

        // si el campo tiene una definición, y su tipo definido no es string, entonces se
        // convierte el valor al tipo esperado
        if (_campo && (_campo.type !== _tipo) && _campo.parse) {
          // si el tipo declarado es JSON y el valor viene en formato string, entonces está bien codificado
          if (_campo.type === "json" && _tipo === "string") {
            return _valor;
          }

          return _campo.parse(_valor);
        }
      }

      return _valor;
    },

    /**
     * Copia valores desde un objeto fuente al registro actual.
     * El método copia los valores de todas las propiedades del objeto fuente usando el método "set", por lo que los valores se convierten en propiedades observables del registro actual.
     * @param {Object} fuente - Objeto fuente desde el que se copiarán los valores
     * @param {boolean} [no_silenciar] - Flag que indica si la copia no se debe silenciar (realizar sin notificar cambios). Normalmente la copia se realiza dentro de un bloque
     * beginUpdate/endUpdate (silencioso, sin notificar cambios). Si este flag es true, el bloque beginUpdate/endUpdate no se incluirá.
     * @private
     */
    _copiarValores: function (fuente, no_silenciar = false) {
      if (!no_silenciar) {
        this.beginUpdate();
      }

      for (const p in fuente) {
        this.set(p, fuente[p]);
      }

      if (!no_silenciar) {
        this.endUpdate();
      }
    },

    /**
     * Método a llamar cuando el enlace entre este objeto y su vista esté terminado
     */
    enlaceListo: function () {
      this._enlaceListo = true;
      this.limpiarCambios();

      if (this._ignorarCambiosEnlace) {
        this.bind(CHANGE, this._changeHandler);
      }
    },

    /**
     * Método a llamar cuando la vista a la que está enlazada este objeto se está cerrando.
     * Las clases descendientes pueden sobrecargar este método para su propia lógica de limpieza.
     */
    notificarSalida: function () {
      // Desvinculamos todos los eventos para evitar memory leaks
      this.unbind();

      // Limpiamos referencias que podrían causar memory leaks
      this._validador = null;
      this._changeHandler = null;
    },

    /**
     * Flag que indica si la instancia de este objeto se desplegará en una ventana modal.
     * Cuando esto ocurre, la pantalla de la ficha debe reaccionar para no disparar navegaciones a otras
     * rutas, y restringir las operaciones que se pueden realizar
     * @type {boolean}
     * @default false
     */
    _modal: false,

    /**
     * Flag que indica si la instancia del objeto es de sólo lectura.
     * Las clases descendientes deben implementar su propia lógica.
     * @returns {boolean} True si el objeto es de sólo lectura
     */
    _soloLectura: function () {
      return !this.get("_esNueva");
    },

    /**
     * Flag que indica si la instancia del objeto se puede eliminar.
     * Las clases descendientes deben implementar su propia lógica.
     * @returns {boolean} True si el objeto es eliminable
     */
    _puedeEliminar: function () {
      return !this.get("_esNueva");
    },

    /**
     * Lee los datos de la instancia actual desde una fuente externa
     * @returns {boolean} True si la lectura fue exitosa
     */
    leer: function () {
      // de forma predeterminada este método solamente devolverá true si el valor del campo definido
      // como clave primaria no está vacío. Es tarea de las clases descendientes programar el proceso de
      // lectura de datos
      return !!this.id;
    },

    /**
     * Inicializa operación del objeto. Punto de entrada único al funcionamiento del objeto, de forma tal que cuando este método termine de ejecutarse
     * es 100% seguro manipular el objeto (el objeto fue leído desde el servidor y está con todos sus datos cargados, o es una nueva instancia
     * y fue completamente preparado para funcionar).
     * @returns {Promise} Promesa que se resuelve cuando el objeto está listo
     */
    inicializar: function () {
      // si el objeto es una nueva instancia, entonces simplemente se devuelve una promesa resuelta
      if (this._esNueva) {
        return Promise.resolve();
      } else {
        // el objeto no es nuevo, se le pide leer sus datos y se devuelve el resultado de esa operación
        return this.leer();
      }
    },

    /**
     * Verifica estado de campos del objeto antes de guardar los cambios.
     * Método "virtual" para que las clases BO verifiquen el valor de sus campos.
     * Es importante que las clases descendientes usen el objeto de resultado "e" si la verificación falla, para poder procesar la fuente del problema.
     * @param {Object} [e] - Objeto para resultado en caso de fallo, con la siguiente estructura:
     * {
     *  valido: flag que contiene el resultado de la verificación
     *  campo: nombre del campo que no pasa la verificación
     *  mensaje: texto del mensaje personalizado que se desplegará al usuario reportando el problema
     * }
     * @returns {boolean} True si los campos son válidos
     */
    verificarCampos: function (e = {}) {
      // de forma predeterminada lo único que hace este método es invocar al validador Kendo "_validador" si
      // es que el mismo ha sido definido, o de lo contrario devolver true. Es tarea de las clases descendientes
      // programar la lógica de verificación ajustada a cada tipo de objeto

      e.valido = true;
      this.trigger(VALIDAR_CAMPOS, e);

      if (this._validador) {
        e.valido = this._validador.validate();
      }

      return e.valido;
    },

    /**
     * Guarda cambios en datos del objeto. Método "virtual" que las clases descendientes deben sobrecargar.
     * IMPORTANTE: DEBE DEVOLVER UN VALOR, Y SI USA AJAX DEBE DEVOLVER UNA PROMESA Promise o Deferred
     * @param {Event} [e] - Evento que desencadenó la acción
     * @param {boolean} [pideCierre] - Flag que indica si se cerrará la vista tras guardar los cambios
     * @returns {*} Resultado de la operación o promesa
     */
    guardarCambios: function (e, pideCierre = false) {
      if (e && e.preventDefault) {
        e.preventDefault();
      }

      // si el registro de cambios está vacío, el método cierra la vista del objeto y vuelve atrás en la pila de navegación
      if (this.get("_tieneCambios")) {
        // objeto que será usado como parámetro de salida del método verificarCampos
        const ev = {
          campo: null,
          mensaje: null
        };

        if (this.verificarCampos(ev)) {
          // se puede guardar los cambios: las clases descendientes deben implementar ese proceso cuando aquí se devuelve true
          return true;
        } else {
          // la verificación falló. Si el parámetro de salida tiene un mensaje, el mismo se despliega al usuario.
          // Asimismo, si el parámetro incluye el nombre del campo con problemas, se dispara el evento "errorCampo" con
          // esa información

          if (ev.mensaje) {
            sigob$.GUI.mostrarAviso(ev.mensaje, "warning");
          }

          if (ev.campo) {
            this.trigger(ERROR_CAMPO, ev);
          }

          return false;
        }
      } else {
        if (pideCierre) {
          // si no hay cambios, y se pide cerrar la vista, entonces se vuelve atrás en la navegación
          return this.volverAtras();
        }
        else {
          this.limpiarCambios(); // si no hay cambios, se limpia el registro de cambios
          return false; // se retorna false para indicar que no hay cambios pendientes y no se necesita
        }
      }
    },

    /**
     * Guarda cambios en datos del objeto y cierra la ficha actual.
     * @param {Event} [e] - Evento que desencadenó la acción
     * @returns {Promise} Promesa que se resuelve cuando finaliza la operación
     */
    guardarCerrar: async function (e) {
      try {
        const resultado = await this.guardarCambios(e, true); // <-- por esto es importante que guardarCambios retorne una "Promise"
        if (resultado !== false) { // result == false -> la validación de campos falló o el método guardarCambios retornó "false" manualmente
          this.volverAtras();
          return true;
        }
        return resultado;
      } catch (error) {
        return false;
      }
    },

    /**
     * Cancela cambios en datos del objeto.
     * El método pide al usuario confirmar si desea cancelar los cambios.
     * @returns {Promise|boolean} Promesa o resultado de la operación
     */
    cancelarCambios: function () {
      if (this.get("_tieneCambios")) { // si no hay cambios simplemente se vuelve atrás
        const _self = this;

        return sigob$.GUI.confirm("{{¿Desea cancelar los cambios?}}")
          .done(() => {
            _self.limpiarCambios();
            _self.volverAtras();
          });
      } else {
        return this.volverAtras();
      }
    },

    /**
     * Cierra vista del objeto y vuelve atrás en la pila de navegación
     * @returns {boolean} False, para indicar comportamiento similar a un "cancelar"
     */
    volverAtras: function () {
      // si este objeto se está desplegando en una ventana modal, entonces no debe usar a sigob$.Navegador, sino
      // simplemente notificar a quien esté suscrito que debe cerrarse la ventana del modelo
      if (this._modal) {
        this.trigger(sigob$.GUI.CIERRE_MODELO, { modelo: this });
        return false;
      }

      // se avisa al navegador que no hay cambios pendientes a confirmar
      sigob$.Navegador.confirmarCambiosPendientesVista(false);

      // volver atrás la navegación, cerrando la ficha del BO
      sigob$.Navegador.volverAtras();

      return false; // se retorna false como resultado para reflejar que esto es similar a un "cancelar"
    },

    /**
     * Limpia registro interno de cambios en los campos del objeto
     */
    limpiarCambios: function () {
      this.beginUpdate();
      this._registroCambios.limpiar();
      this.endUpdate();

      // se avisa al navegador que no hay cambios pendientes a confirmar
      sigob$.Navegador.confirmarCambiosPendientesVista(false);
    },

    /**
     * Handler evento "change", recibido cuando se ha modificado un campo en el objeto.
     * @param {Object} e - Evento disparado por kendo.data.ObservableObject
     */
    onChange: function (e) {
      // se ignoran los cambios si se está en un ciclo beginUpdate/endUpdate o si el campo cambiado
      // empieza con un "_"
      if (this._actualizando || (e.field.charAt(0) === "_") || (e.field === "uid") || (e.field.indexOf("._") >= 0)) {
        return;
      }

      this.trigger(CAMPO_MODIFICADO, e);

      // si se ha devuelto un valor positivo en el campo "noRegistrar" del objeto "e", entonces se cancela el registro
      // de este cambio
      if (!!e.noRegistrar) {
        return;
      }

      // se agrega el campo en el registro de cambios
      this._registroCambios.agregar(e.field);

      // se notifica a los suscritos que el objeto BO tiene cambios
      this.set("_tieneCambios", true);

      // se avisa al navegador que hay cambios pendientes a confirmar, para que si el usuario quiere cambiar de ruta
      // primero se le pregunte si desea cancelar los cambios
      sigob$.Navegador.confirmarCambiosPendientesVista(true);
    },

    /**
     * Devuelve valor del flag interno de actualización
     * @returns {boolean} True si el objeto está siendo actualizado programáticamente
     */
    actualizando: function () {
      return this._actualizando;
    },

    /**
     * Método para iniciar un ciclo programado de cambios en datos del objeto, que no se desea registrar como cambios
     */
    beginUpdate: function () {
      this._actualizando = true;
      this.unbind(CHANGE, this._changeHandler); // se quita el handler onChange para ignorar cambios
    },

    /**
     * Método para notificar manualmente cambios en datos del objeto
     * @param {string} [campo] - Nombre del campo donde se quiere registrar que hubo modificaciones
     */
    notificarCambios: function (campo) {
      if (this._actualizando || (this._ignorarCambiosEnlace && !this._enlaceListo)) {
        return;
      }

      this.set("_tieneCambios", true);

      if (campo) {
        // se agrega el campo en el registro de cambios
        this._registroCambios.agregar(campo);

        // se avisa al navegador que hay cambios pendientes a confirmar, para que si el usuario quiere cambiar de ruta
        // primero se le pregunte si desea cancelar los cambios
        sigob$.Navegador.confirmarCambiosPendientesVista(true);
      }
    },

    /**
     * Método para finalizar un ciclo programado de cambios en datos del objeto, que no se desea registrar como cambios
     */
    endUpdate: function () {
      this._actualizando = false;
      this.set("_tieneCambios", !this._registroCambios.vacio()); // se notifica a todos los suscritos si es que hay cambios

      // si se ha pedido ignorara los cambios antes de que el enlace con una vista esté listo
      // y el enlace aún no está listo, no se debe activar el monitoreo de cambios
      if (this._ignorarCambiosEnlace && !this._enlaceListo) {
        return;
      }

      this.bind(CHANGE, this._changeHandler); // se activa el handler onChange para monitorear cambios
    },

    /**
     * Activa validación automática de campos usando un objeto Kendo Validator
     * @param {jQuery} formulario - Referencia JQuery a elemento donde están los campos a validar
     * @param {boolean} [validarCambios] - Flag que indica si la validación se realizará al cambiar el valor de un campo inscrito.
     * Si es false, la validación se realizará solamente bajo demanda.
     */
    activarValidacion: function (formulario, validarCambios) {
      validarCambios = !!validarCambios;

      this._validador = formulario.kendoValidator({
        errorTemplate: " ",
        validateOnBlur: validarCambios,
        validate: function (e) {
          if (!e.valid) {
            let html = "{{Por favor corrija los siguientes}} <b>{{problemas:}}</b><ul>";
            const errores = [];

            formulario.find(".k-invalid").each(function () {
              const elemento = $(this);
              let mensaje = elemento.attr("validationMessage");

              if (!mensaje) {
                mensaje = elemento.find("[validationMessage]").attr("validationMessage");
              }

              if (mensaje && errores.indexOf(mensaje) === -1) {
                errores.push(mensaje);
              }
            });

            for (let i = 0, j = errores.length; i < j; i++) {
              html += "<li>" + errores[i] + "</li>";
            }

            html += "</ul>";
            sigob$.GUI.mostrarAviso(html, "warning");
            return false;
          }
          return true;
        }
      }).getKendoValidator();
    },

    /**
     * Devuelve referencia a validador interno
     * @returns {kendo.ui.Validator|null} El validador o null si no está definido
     */
    validador: function () {
      return this._validador;
    },

    /**
     * Destruye la instancia y libera recursos
     */
    destroy: function () {
      // Desvinculamos todos los eventos
      this.unbind();

      // Limpiamos referencias que podrían causar memory leaks
      this._validador = null;
      this._registroCambios = null;
      this._changeHandler = null;
    }
  });

  // Publicar objeto de registro de cambios
  sigob$.BO.registroCambios = registroCambios;

  return sigob$;
})(window.sigob$ || {}, window, window.jQuery, window.kendo);//# sourceURL=sigob.bo.js