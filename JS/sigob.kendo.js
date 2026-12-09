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
 * @fileOverview Extensiones de sigob$ para implementar ajustes y sobrecargas a librería Kendo UI
 * @namespace sigob$
 * @module sigob.kendo
 */
var sigob$ = (function (sigob$, $, kendo) {
  'use strict';

  /**
   * ¡IMPORTANTE!
   * EN KENDO.ALL.JS SE HA REALIZADO UNA SERIE DE AJUSTES TODOS IDENTIFICADOS POR EL COMENTARIO "HACK"
   * ESOS AJUSTES INTERVIENEN EN EL MECANISMO DE PROCESAMIENTO DEL MARCO MVVM
   * ES IMPORTANTE CUANDO SE ACTUALICE KENDO UI QUE SE INCORPOREN ESOS AJUSTES EN LAS LINEAS CORRESPONDIENTES
   */

  // Constantes para mejorar legibilidad y rendimiento
  const FUNCTION = 'function',
    SAME = 'same',
    CHANGE = 'change',
    INIT = 'init',
    ATTACH = 'attach',
    REFRESH = 'refresh',
    SHOW = 'show',
    NAME = 'name',
    TITLE = 'title';

  // Referencias locales para mejorar el rendimiento
  const ObservableObject = kendo.data.ObservableObject,
    ObservableArray = kendo.data.ObservableArray,
    Model = kendo.data.Model,
    isArray = Array.isArray,
    DataSource = kendo.data.DataSource;

  /**
   * Destruye todos los widgets Kendo dentro de un elemento DOM
   * @param {HTMLElement|jQuery} element - Elemento DOM que contiene widgets Kendo
   */
  kendo.destroy = function (element) {
    const $elements = $(element).find('[data-' + kendo.ns + 'role]').addBack();
    $elements.each(function () {
      const data = $(this).data();
      for (let key in data) {
        // Mejorado para evitar búsquedas repetidas en el string
        if (key.startsWith('kendo') && data[key] && typeof data[key].destroy === FUNCTION) {
          try {
            data[key].destroy();
            // Liberar referencia para evitar memory leaks
            // data[key] = null;
          } catch (e) {
            console.warn("Error en kendo.destroy:", e);
          }
        }
      }
    });
    // Limpiar eventos para evitar memory leaks
    $elements.off();
  };

  /**
   * Devuelve el editor Kendo asociado a un campo específico en un formulario
   * @param {string} campo - Nombre del campo para buscar el editor asociado
   * @returns {Object|null} El editor Kendo asociado al campo o null si no existe
   */
  kendo.encontrarEditor = function (campo) {
    const $campo = $('[name="' + campo + '"]');
    return $campo.data("handler") || null;
  };

  /**
   * Sobrecarga a método privado _normalizeValues del MultiSelect de Kendo
   * Procesa valores en formato string JSON
   * @param {*} value - Valor a normalizar
   * @returns {Array} Valor normalizado como array
   */
  kendo.ui.MultiSelect.fn._normalizeValues = function (value) {
    if (value === null) {
      return [];
    }
    
    // Procesamiento de string en formato JSON
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch (e) {
        value = [value];
      }
    }

    const that = this;
    if (value && $.isPlainObject(value)) {
      return [that._value(value)];
    } 
    
    if (value && $.isPlainObject(value[0])) {
      return $.map(value, function (dataItem) {
        return that._value(dataItem);
      });
    } 
    
    if (!isArray(value) && !(value instanceof ObservableArray)) {
      return [value];
    } 
    
    if (isArray(value)) {
      return value.slice();
    }
    
    return value;
  };

  /**
   * Sobrecarga de método _navigate de kendo.History
   * Ajusta el comportamiento cuando se intenta navegar a la misma URL actual
   * @param {string} to - URL de destino
   * @param {boolean} silent - Si es silencioso, no dispara eventos
   * @param {Function} callback - Función de callback
   */
  kendo.History.prototype._navigate = function (to, silent, callback) {
    const adapter = this.adapter;
    const normalizedTo = adapter.normalize(to);
    
    if (this.current === normalizedTo || this.current === decodeURIComponent(normalizedTo)) {
      const e = {
        sender: this,
        continuar: false // opción original de Kendo.History: cancelar la operación
      };
      this.trigger(SAME, e);

      if (!e.continuar) {
        return;
      }
    }
    
    if (!silent && this.trigger(CHANGE, { url: normalizedTo, decode: false })) {
      return;
    }
    
    this.current = normalizedTo;
    callback.call(this, adapter);
    this.historyLength = adapter.length();
  };

  /**
   * Sobrecarga a método _ajaxRequest de kendo.ui.Window
   * Procesa el contenido obtenido vía AJAX con sigob$.Textos para traducción
   * @param {Object} options - Opciones para la petición AJAX
   */
  kendo.ui.Window.fn._ajaxRequest = function (options) {
    const _self = this;
    
    // Usar setTimeout con weak reference para evitar memory leaks
    _self._loadingIconTimeout = setTimeout(() => {
      if (_self && typeof _self._showLoading === FUNCTION) {
        _self._showLoading();
      }
    }, 100);

    sigob$.Navegador.cargarPlantilla(options.url)
      .done(html => {
        _self._ajaxComplete();

        if (options.template) {
          html = kendo.template(options.template)(html || {});
        }
        _self.content(html, html);
        _self.element.prop('scrollTop', 0);
        _self.trigger(REFRESH);
      })
      .fail((xhr, status) => _self._ajaxError(xhr, status));
  };

  /**
   * Serializa el modelo a un objeto JSON, excluyendo propiedades privadas
   * @param {boolean} serializeFunctions - Si se deben serializar funciones
   * @returns {Object} Objeto JSON con los datos del modelo
   */
  Model.fn.toJSON = function (serializeFunctions) {
    const result = {};
    
    for (const field in this) {
      // Excluir campos privados y otros campos internos
      if ((field.charAt(0) === "_") || 
          field === "idField" || 
          field === "fields" || 
          field === "defaults" || 
          field === "guid") {
        continue;
      }

      if (this.shouldSerialize(field, serializeFunctions)) {
        let value = this[field];
        
        if (value instanceof ObservableObject || value instanceof ObservableArray) {
          value = value.toJSON(serializeFunctions);
        } else if (value instanceof DataSource) {
          value = value.data().toJSON();
        }
        
        result[field] = value;
      }
    }
    
    return result;
  };

  /**
   * Serializa solo los campos definidos en la configuración "fields" del modelo
   * @param {boolean} serializeFunctions - Si se deben serializar funciones
   * @returns {Object} Objeto JSON con los datos de los campos definidos
   */
  Model.fn.serializarCampos = function (serializeFunctions) {
    const result = {};
    
    for (const field in this.fields) {
      // Excluir campos privados y otros campos internos
      if ((field.charAt(0) === "_") || 
          field === "idField" || 
          field === "fields" || 
          field === "defaults" || 
          field === "guid") {
        continue;
      }

      if (this.shouldSerialize(field, serializeFunctions)) {
        let value = this[field];
        
        if (value instanceof ObservableObject || value instanceof ObservableArray) {
          value = value.toJSON(serializeFunctions);
        }
        
        result[field] = value;
      }
    }
    
    return result;
  };

  /**
   * Serializa el objeto observable a JSON, con opciones para ignorar valores nulos
   * @param {boolean} serializeFunctions - Si se deben serializar funciones
   * @param {boolean} ignorarNulos - Si se deben ignorar valores nulos o undefined
   * @returns {Object} Objeto JSON con los datos serializados
   */
  ObservableObject.fn.toJSON = function (serializeFunctions, ignorarNulos) {
    const result = {};
    
    for (const field in this) {
      if ((field.charAt(0) === "_") || field === "guid") {
        continue;
      }

      if (this.shouldSerialize(field, serializeFunctions)) {
        let value = this[field];
        
        if (value instanceof ObservableObject || value instanceof ObservableArray) {
          value = value.toJSON(serializeFunctions);
        } else if (value instanceof DataSource) {
          value = value.data().toJSON();
        } else if (ignorarNulos && !kendo.isPresent(value)) {
          continue;
        }
        
        result[field] = value;
      }
    }
    
    return result;
  };

  /**
   * Genera un punto de respaldo en un objeto Model antes de modificarlo
   * @private
   */
  Model.fn._respaldar = function () {
    // Usar clonación para evitar referencias
    this._respaldo = JSON.parse(JSON.stringify(this.toJSON()));
  };

  /**
   * Cancela los cambios en un objeto Model y restaura su estado al punto de respaldo
   * @private
   */
  Model.fn._cancelarCambios = function () {
    if (!this._respaldo || !this.dirty) {
      return;
    }
    
    // Restaurar valores originales
    for (const campo in this.dirtyFields) {
      this.set(campo, this._respaldo[campo]);
    }
    
    this.dirty = false;
    this.dirtyFields = {};
    this._respaldo = null;
  };

  /**
   * Limpia el registro interno de cambios en el objeto Model
   * @private
   */
  Model.fn._limpiarCambios = function () {
    this.dirty = false;
    this.dirtyFields = {};
    this._respaldo = null;
  };

  /**
   * Empaqueta los campos modificados de un Model para enviarlos al servidor
   * @returns {Object} Objeto empaquetado con los campos modificados
   */
  Model.fn.empaquetar = function () {
    if (!this.dirty && !this.isNew()) {
      return null;
    }
    
    const _json = {};
    
    if (!this.isNew()) {
      _json[this.idField] = this.id;
      
      for (const campo in this.dirtyFields) {
        if (campo.charAt(0) === "_") {
          continue;
        }
        
        _json[campo] = this[campo];
      }
    } else {
      // Si es nuevo, incluir todos los campos serializables
      Object.assign(_json, this.toJSON());
    }
    
    return sigob$.Utiles.empaquetarCampos(_json, { 
      nuevo: this.isNew(), 
      editado: this.dirty 
    });
  };

  /**
   * Empaqueta items de un ObservableArray, procesando especialmente los Model
   * @returns {Array} Array de objetos empaquetados
   */
  ObservableArray.fn.empaquetar = function () {
    const paquete = [];
    
    for (let i = 0; i < this.length; i++) {
      const valor = this[i];
      
      if (valor instanceof Model) {
        // Para Models, solo incluir si es nuevo o tiene cambios
        if (!valor.isNew() && !valor.dirty) {
          continue;
        }
        
        if (!valor.isNew() && valor.dirty) {
          const _json = {};
          _json[valor.idField] = valor.id;
          
          for (const campo in valor.dirtyFields) {
            if (campo.charAt(0) === "_") {
              continue;
            }
            
            _json[campo] = valor[campo];
          }
          
          paquete.push(sigob$.Utiles.empaquetarCampos(_json, { 
            nuevo: false, 
            editado: true 
          }));
        } else {
          paquete.push(sigob$.Utiles.empaquetarCampos(valor.toJSON(), { 
            nuevo: true, 
            editado: true 
          }));
        }
      } else if (valor instanceof ObservableObject) {
        paquete.push(sigob$.Utiles.empaquetarCampos(valor.toJSON(), { 
          nuevo: (valor.isNew && valor.isNew()), 
          editado: true 
        }));
      } else {
        paquete.push(valor);
      }
    }
    
    return paquete;
  };

  /**
   * Extrae el mensaje de validación considerando primero el título y luego el nombre
   * @param {jQuery} input - Elemento de entrada que falló la validación
   * @param {string} ruleKey - Clave de la regla de validación
   * @returns {string} Mensaje de error formateado
   * @private
   */
  kendo.ui.Validator.fn._extractMessage = function (input, ruleKey) {
    const that = this;
    const customMessage = that.options.messages[ruleKey];
    const fieldName = input.attr(NAME);
    let nonDefaultMessage;
    
    // Preferir título sobre nombre para el mensaje
    const titulo = input.attr(TITLE) || fieldName;

    if (!kendo.ui.Validator.prototype.options.messages[ruleKey]) {
      nonDefaultMessage = typeof customMessage === FUNCTION ? 
        customMessage(input) : customMessage;
    }

    const finalCustomMessage = typeof customMessage === FUNCTION ? 
      customMessage(input) : customMessage;

    return kendo.format(
      input.attr(kendo.attr(ruleKey + '-msg')) || 
      input.attr('validationMessage') || 
      nonDefaultMessage || 
      finalCustomMessage || 
      input.attr('title') || '',
      titulo,
      input.attr(ruleKey) || input.attr(kendo.attr(ruleKey))
    );
  };

  /**
   * Binder personalizado "required" para establecer atributo required en elementos HTML
   */
  kendo.data.binders.required = kendo.data.Binder.extend({
    refresh: function () {
      const required = this.bindings.required.get();
      
      if (required) {
        this.element.setAttribute("required", "required");
      } else {
        this.element.removeAttribute("required");
      }
    }
  });

  /**
   * Binder personalizado "windowOpen" para controlar apertura/cierre de ventanas Kendo
   */
  kendo.data.binders.widget.windowOpen = kendo.data.Binder.extend({
    init: function (widget, bindings, options) {
      kendo.data.Binder.fn.init.call(this, widget.element[0], bindings, options);
    },
    
    refresh: function () {
      const value = this.bindings["windowOpen"].get();
      const dialog = $(this.element).data("kendoWindow");
      
      if (value && dialog) {
        dialog.open();
      } else if (dialog) {
        dialog.close();
      }
    }
  });

  /**
   * Configura la consolidación de parámetros de rutas en kendo.Router
   * Cuando es true, los parámetros se entregan en un solo objeto con nombres
   * @type {boolean}
   */
  kendo.Router.fn.consolidar_parametros = true;

  /**
   * Agrega método obtenerSeleccion a kendo.ui.TreeList similar al de kendo.ui.Grid
   * @returns {Object|null} Primer item seleccionado o null si no hay selección
   */
  kendo.ui.TreeList.fn.obtenerSeleccion = function () {
    const registros = this.select();
    
    if (registros && registros.length) {
      return this.dataItem(registros[0]);
    }
    
    return null;
  };

  /**
   * Regla de validación maxLength para Kendo Validator
   * @param {jQuery} input - Elemento de entrada para validar
   * @returns {boolean} Verdadero si pasa la validación
   */
  kendo.ui.Validator.fn.options.rules.maxLength = function (input) {
    const checkbox = input.filter('[type=checkbox],[type=radio]').length;
    
    if (checkbox) {
      return true;
    }
    
    const value = input.val();
    const max = input.attr("maxlength");
    
    // Solo validar si tiene atributo maxlength
    return !max || (value.length <= parseInt(max, 10));
  };

  /**
   * Mensaje de validación para regla maxLength
   * @type {string}
   */
  kendo.ui.Validator.fn.options.messages.maxLength = "{{{0} debe tener un largo máximo de {1} caracteres}}";

  /**
   * Establecer fecha mínima para los controles de fecha de Kendo
   * @type {Date}
   */
  const _fechaMinima = new Date("0100/01/01");
  kendo.ui.DatePicker.fn.options.min = _fechaMinima;
  kendo.ui.DateTimePicker.fn.options.min = _fechaMinima;
  kendo.ui.DateInput.fn.options.min = _fechaMinima;

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo);