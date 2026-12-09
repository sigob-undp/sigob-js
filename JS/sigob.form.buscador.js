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
 * @fileOverview Extensiones de sigob$ para implementar un controlador de formulario 
 * que despliega registros y permite búsquedas por múltiples criterios
 * @namespace sigob$
 * @module sigob.form.buscador
 */
var sigob$ = (function (sigob$, $, kendo) {
  'use strict';
  
  const Model = kendo.data.Model;
  
  /**
   * @class BuscadorDatos
   * @memberof sigob$
   * @description Clase que implementa un controlador de formulario que incluye opciones de búsqueda por múltiples criterios
   * @returns {Object} Modelo Kendo extendido con funcionalidades de búsqueda
   */
  sigob$.BuscadorDatos = function () {
    // Variable global que mantiene la referencia a la instancia actual
    // Es necesaria para mantener el contexto en eventos de Kendo UI donde 'this' cambia
    var _self;
    
    // Define el modelo usando closure para evitar variables globales innecesarias
    const _buscador = Model.define({
      /**
       * @function init
       * @description Inicializa una nueva instancia del buscador
       * @param {Object} datos - Datos iniciales para el modelo
       */
      init: function (datos) {
        Model.fn.init.call(this, datos);
        
        // Mantiene una referencia global a la instancia actual para uso en eventos
        _self = this;        
      },
      
      /**
       * @private
       * @function _onChangeHandler
       * @description Manejador del evento change
       * @param {Object} e - Evento change
       */
      _onChangeHandler: function(e) {
        if ((e.field.charAt(0) === '_') || (e.field.indexOf("._") >= 0))
          return;

        // Hay cambios en los criterios de búsqueda
        this.set("_tieneCambios", true);
        // Se lanza el evento "campoModificado" por si alguna clase descendiente quiere enterarse
        this.trigger("campoModificado", e);

        // Evalúa si el usuario puede realizar la búsqueda
        this._evaluarPuedeBuscar();
      },
      
      /**
       * @private
       * @function _evaluarPuedeBuscar
       * @description Evalúa si el usuario puede realizar una búsqueda basado en los criterios seleccionados
       */
      _evaluarPuedeBuscar: function() {
        for (const campo in this.dirtyFields) {
          if ((campo.charAt(0) === '_') || (this[campo] == null) || 
              (campo.indexOf("._") >= 0) || (this[campo].length !== undefined && !this[campo].length))
            continue;

          // Hay al menos un criterio de búsqueda con valor
          this.set("_puedeBuscar", true);
          return;
        }

        // No hay criterios de búsqueda seleccionados
        this.set("_puedeBuscar", false);
      },

      /**
       * @private
       * @function _limpiarCambios
       * @description Limpia el estado de cambios en los campos
       */
      _limpiarCambios: function() {
        this.set("_puedeBuscar", false);
        this.dirtyFields = {};
      },
      
      /**
       * @private 
       * @function _hayRegistros
       * @description Verifica si hay registros en el listado
       * @returns {Boolean} true si hay registros en el listado
       */
      _hayRegistros: function() {
        const registros = this.get("registrosListado");
        return registros && registros._data.length > 0;
      },

      // Propiedades del modelo
      /** @property {Boolean} _tieneCambios - Flag que indica si se ha hecho cambios en los criterios de búsqueda */
      _tieneCambios: false,
      /** @property {Object} registrosListado - DataSource kendo que tendrá los registros a desplegar */
      registrosListado: null,
      /** @property {Boolean} _busquedaVacia - Flag que indica si no se ha buscado datos, o si la última búsqueda resultó vacía */
      _busquedaVacia: true,
      /** @property {Boolean} _puedeBuscar - Flag que indica si el usuario puede realizar una búsqueda */
      _puedeBuscar: false,
      /** @property {String} _seccionCriterios - Selector de la sección del form que tiene los criterios */
      _seccionCriterios: "#formulario-busqueda", 
      /** @property {String} _seccionRegistros - Selector de la sección del form que tiene la grilla de registros */
      _seccionRegistros: "#listado-registros",
      
      /**
       * @function encabezado
       * @description Devuelve un texto de encabezado con la cantidad de registros desplegados
       * @returns {String} Texto con el resumen de la cantidad de registros
       */
      encabezado: function() {
        return sigob$.GUI.textoResumenDataSource(this.get("registrosListado"));
      },
      
      /**
       * @function leerListadoPredeterminado
       * @description Lee el listado de registros predeterminado cuando no se realiza una búsqueda
       * @returns {Promise} Promesa que representa la operación de lectura
       */
      leerListadoPredeterminado: function() {
        // Cuando se lee el listado predeterminado, la búsqueda del formulario está vacía
        this.set("_busquedaVacia", true);
        // Las clases descendientes deben implementar la lógica específica
        return Promise.resolve();
      },
      
      /**
       * @function enlaceListo
       * @description Es llamado por sigob$.Navegador cuando el enlace kendo.bind con el formulario está listo
       */
      enlaceListo: async function() {
        const vista = sigob$.Navegador.vistaActual();

        this.set("_tieneCambios", false);
        this._limpiarCambios();
       
        // Evento "change" para monitorear cambios en criterios de búsqueda
        this.bind("change", this._onChangeHandler.bind(this)); // <-- Se vincula el manejador de eventos de esta forma para prevenir memory leaks

        // Recuperar el estado de este formulario, si existe
        const estado = vista.restaurarEstado();

        if (estado && kendo.isPresent(estado.busquedaVacia)) {
          await this._restaurarEstadoFormulario(estado);
        } else {
          // Primera vez que se activa este formulario
          await this.leerListadoPredeterminado();
        }
      },
      
      /**
       * @private
       * @function _restaurarEstadoFormulario
       * @description Restaura el estado del formulario guardado previamente
       * @param {Object} estado - Estado guardado del formulario
       */
      _restaurarEstadoFormulario: async function(estado) {
        // Convertir a booleano para asegurar el tipo correcto
        estado.busquedaVacia = !!estado.busquedaVacia;

        if (!estado.busquedaVacia) {
          // Restaurar criterios de búsqueda anteriores
          for (let f in estado.campos) {
            if (this[f] && this[f].restaurarJSON) {
              this[f].restaurarJSON(estado.campos[f]);
              
              if (estado.campos[f])
                this.notificarCambios(f);
            }
            else {
              this.set(f, estado.campos[f]);
            }
          }

          // Verificar si realmente hay criterios de búsqueda válidos
          if (!this.get("_puedeBuscar"))
            estado.busquedaVacia = true;
        }

        // Actualizar estado de búsqueda
        this.set("_busquedaVacia", estado.busquedaVacia);

        // Determinar qué método llamar según el estado
        const metodo = this.get("_busquedaVacia") ? this.leerListadoPredeterminado : this.buscar;

        // Invocar el método para traer registros
        await metodo.call(this);

        this._restaurarFiltrosDataSource(estado.resultados);
      },
      
      /**
       * @private
       * @function _restaurarFiltrosDataSource
       * @description Restaura los filtros, ordenamientos y agrupamientos del DataSource
       * @param {Object} criterios - Criterios de filtrado, ordenamiento y agrupamiento
       */
      _restaurarFiltrosDataSource: function(criterios) {
        if (!criterios) return;
        
        const registros = this.get('registrosListado');
        if (!registros) return;
        
        registros.filter(criterios.filter);
        registros.group(criterios.group);
        registros.sort(criterios.sort);
      },
      
      /**
       * @function notificarSalida
       * @description Llamado por sigob$.Navegador antes de salir del formulario para guardar su estado
       * @param {Object} vista - La vista actual
       */
      notificarSalida: function(vista) {
        const registros = this.get('registrosListado');
        
        if (!registros) return;
        
        vista.guardarEstado({
          busquedaVacia: this.get('_busquedaVacia'),
          campos: this.serializarCampos(),
          resultados: {
            filter: registros.filter(),
            group: registros.group(),
            sort: registros.sort()
          }
        });
      },
      
      /**
       * @function serializarCampos
       * @description Serializa los campos modificados para guardarlos
       * @returns {Object} Objeto con los campos serializados
       */
      serializarCampos: function() {
        // Esta función debe ser implementada por las clases descendientes
        return {};
      },

      /**
       * @function notificarCambios
       * @description Notifica cambios en un campo de búsqueda de forma manual
       * @param {String} campo - Nombre del campo modificado
       */
      notificarCambios: function(campo) {
        if (!campo)
          return;

        this.dirtyFields[campo] = true; // Se marca el campo como modificado
        this.set("_tieneCambios", false);
        this.set("_puedeBuscar", true);
      },

      /**
       * @function limpiar
       * @description Limpia los criterios de búsqueda y orden
       * @param {Event} [e] - Evento que desencadenó esta acción
       */
      limpiar: function(e) {
        if (e && e.preventDefault) {
          e.preventDefault();
        }
        
        this._limpiarCriterios();
        this._limpiarFiltrosDataSource();
        
        this.set("_tieneCambios", false);
        this._limpiarCambios();
        this.leerListadoPredeterminado();
      },
      
      /**
       * @private
       * @function _limpiarCriterios
       * @description Limpia todos los criterios de búsqueda
       */
      _limpiarCriterios: function() {
        for (const campo in this.dirtyFields) {
          if ((campo.charAt(0) === '_') || (this[campo] == null) || 
              (campo.indexOf("._") >= 0) || (campo === "registrosListado"))
            continue;

          // Si el campo a quitar es un objeto, y el mismo publica un método "limpiar" entonces se llama a ese método,
          // de lo contrario se anula el valor del campo
          if (typeof this[campo] == "object" && this[campo].limpiar)
            this[campo].limpiar();
          else
            this.set(campo, null);
        }
      },
      
      /**
       * @private
       * @function _limpiarFiltrosDataSource
       * @description Quita filtros y grupos del DataSource de registros
       */
      _limpiarFiltrosDataSource: function() {
        const registros = this.get("registrosListado");
        if (registros) {
          registros.filter(null);
          registros.group(null);
        }
      },
      
      /**
       * @function buscar
       * @description Ejecuta la búsqueda según los criterios seleccionados
       * @param {Event} [e] - Evento que desencadenó esta acción
       * @returns {Boolean|Promise} true si se puede ejecutar la búsqueda, false en caso contrario, o una Promesa
       */
      buscar: function(e) {
        if (e && e.preventDefault)
          e.preventDefault();

        if (!_self.get("_puedeBuscar")) {
          sigob$.GUI.mostrarAviso("{{Debe indicar al menos un criterio de búsqueda}}");
          return false;
        }

        return true;
      },

      /**
       * @function mostrarCriterios
       * @description Muestra la sección de criterios de búsqueda
       */
      mostrarCriterios: function() {
        $(_self._seccionCriterios).collapse('show');
      },

      /**
       * @function mostrarResultados
       * @description Muestra resultados de búsqueda colapsando criterios y expandiendo resultados
       */
      mostrarResultados: function() {
        // Se acaba de ejecutar una búsqueda con resultados
        _self.set("_busquedaVacia", false);

        // Colapsar criterios y mostrar resultados con animación
        $(_self._seccionCriterios).collapse('hide');
        
        // Usa setTimeout para permitir que la animación termine
        setTimeout(() => {
          const grupo = $(_self._seccionRegistros);
          grupo.collapse('show');
          kendo.resize(grupo, true);
        }, 750);
      },

      /**
       * @function ocultarResultados
       * @description Oculta la sección de resultados
       */
      ocultarResultados: function() {
        $(_self._seccionRegistros).collapse('hide');
      },
      
      /**
       * @function empaquetar
       * @description Empaqueta criterios de búsqueda seleccionados en formato para enviar al servidor
       * @returns {Object} Objeto con los criterios empaquetados
       */
      empaquetar: function() {
        const paquete = {};

        // Empaquetar sólo los criterios con valor
        for (const campo in this.dirtyFields) {
          if ((campo.charAt(0) === '_') || (this[campo] == null) || 
              (campo.indexOf("._") >= 0) || (this[campo].length !== undefined && !this[campo].length))
            continue;

          let valor = this[campo];

          if (valor) {
            if (valor.empaquetar)
              valor = valor.empaquetar();
            else if (valor.toJSON)
              valor = valor.toJSON();
          }

          paquete[campo] = valor;
        }

        return sigob$.Utiles.empaquetarCampos(paquete);
      }
    });

    return _buscador;
  };

  return sigob$;
})(window.sigob$ || {}, window.jQuery, window.kendo);//# sourceURL=sigob.form.buscador.js